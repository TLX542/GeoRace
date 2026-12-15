import { create } from 'zustand';
import { distanceMeters } from '../utils/distance';
import { ensureLocationPermissions, startLocationWatch, getLastKnownLocation } from '../services/location';
import { api } from '../services/api';
import {
  addPendingRun,
  clearActiveRun,
  clearPendingRuns,
  loadActiveRun,
  loadPendingRuns,
  saveActiveRun,
  savePendingRuns,
} from '../services/storage';
import { buildGhostFromDummy, buildGhostFromPrefab, buildGhostFromPrefabAsync, buildGhostFromRun, ghostTimeAtCheckpoint } from '../services/ghost';
import { uuidv4 } from '../utils/id';
import { useAuthStore } from './authStore';
import { useCourseStore } from './courseStore';
import { MIN_CHECKPOINT_GAP_M } from '../services/course';
import { INITIAL_OFF_ROUTE, isLost, offRouteSummary, updateOffRoute } from '../services/offRoute';

function currentUserId() {
  return useAuthStore.getState().user?.id ?? null;
}

/**
 * Whether a locally stored run/snapshot belongs to the logged-in user.
 * Runs saved by older builds have no userId and are given to whoever syncs first.
 */
function isOwnedBy(run, userId) {
  return !run.userId || run.userId === userId;
}

/**
 * Uploads the logged-in user's runs queued locally while the backend was
 * unreachable. Uploads are idempotent (clientId), so a run sent twice is not
 * duplicated. Stops at the first network/auth error and keeps the rest for the
 * next sync; runs rejected as invalid (400) are dropped so they don't block the queue.
 * Other accounts' runs stay queued until that account logs in again.
 */
async function syncPendingRuns() {
  const userId = currentUserId();
  if (!userId) return;
  let pending = await loadPendingRuns();
  if (!pending.length) return;

  // Runs saved by older builds have no clientId: assign one and persist it
  // before uploading, so a retry reuses the same id.
  if (pending.some((run) => !run.clientId)) {
    pending = pending.map((run) => (run.clientId ? run : { ...run, clientId: uuidv4() }));
    await savePendingRuns(pending);
  }

  const done = new Set();
  for (const run of pending.filter((r) => isOwnedBy(r, userId))) {
    try {
      const { userId: _owner, ...body } = run;
      await api.postRun(body);
      done.add(run.clientId);
    } catch (error) {
      if (error.status === 400) {
        console.warn('[GeoRace] run invalide ignoré:', error.message);
        done.add(run.clientId);
        continue;
      }
      break;
    }
  }

  if (done.size) {
    // Re-read: a run may have been queued while we were uploading.
    const current = await loadPendingRuns();
    await savePendingRuns(current.filter((run) => !done.has(run.clientId)));
  }
}

/**
 * Returns the user's runs: the backend ones plus those still waiting to be
 * uploaded (flagged `pending`). Works offline with only the pending ones.
 */
async function loadRuns() {
  try {
    await syncPendingRuns();
  } catch (error) {
    console.warn('[GeoRace] synchronisation des runs impossible:', error.message);
  }

  const userId = currentUserId();
  const pending = (await loadPendingRuns())
    .filter((run) => isOwnedBy(run, userId))
    .map((run) => ({ ...run, id: run.clientId, pending: true }));
  try {
    const { runs } = await api.getRuns();
    return [...pending, ...runs].sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  } catch (error) {
    console.warn('[GeoRace] backend indisponible, utilisation du stockage local:', error.message);
    return pending;
  }
}

/**
 * Persists a run to the backend, or queues it locally when the backend is
 * unreachable (uploaded later by syncPendingRuns).
 */
async function persistRun(run) {
  try {
    await api.postRun(run);
  } catch (error) {
    console.warn('[GeoRace] backend indisponible, sauvegarde locale:', error.message);
    await addPendingRun({ ...run, userId: currentUserId() });
  }
}
import { PREFAB_GHOSTS } from '../data/prefab-ghosts';
import { paceFrom } from '../utils/time';

const CHECKPOINT_RADIUS_METERS = 20;
const START_PROXIMITY_METERS = 30;
const START_COUNTDOWN_SECONDS = 5;
const ACTIVE_RUN_SNAPSHOT_MS = 10000;

function makePoint(location, startTime, pausedMs) {
  return {
    lat: location.coords.latitude,
    lng: location.coords.longitude,
    t: Math.max(0, Date.now() - startTime - (pausedMs || 0)),
    // GPS accuracy (m), used to clean the track when it becomes a course
    acc: location.coords.accuracy ?? null,
  };
}

export function buildCheckpoints(ghostRun, count = 4) {
  // If the ghost run was built from explicit checkpoints, use them directly
  if (ghostRun?.checkpoints?.length) {
    // ghostT: ghost time at this checkpoint when known (courses), robust to loops
    return ghostRun.checkpoints.map((cp) => ({ lat: cp.lat, lng: cp.lng, ghostT: cp.t, reached: false }));
  }

  const points = ghostRun?.points;
  if (!points?.length) return [];

  // Not enough interior points - fall back to evenly spaced
  if (points.length <= count + 2) {
    const step = Math.max(1, Math.floor(points.length / (count + 1)));
    const result = [];
    for (let i = 1; i <= count && i * step < points.length; i++) {
      const p = points[i * step];
      result.push({ lat: p.lat, lng: p.lng, reached: false });
    }
    return result;
  }

  // Smoothing window: ~1/15 of the route length, minimum 2 points.
  // The divisor 15 was chosen so ~5-7 points are averaged on a typical
  // 80-100 point GPS trace, smoothing out per-sample jitter.
  const k = Math.max(2, Math.floor(points.length / 15));

  // Compute a heading-change score at every interior point using the
  // direction (prev→curr) vs (curr→next) over the smoothing window.
  const scores = [];
  for (let i = k; i < points.length - k; i++) {
    const prev = points[i - k];
    const curr = points[i];
    const next = points[i + k];

    const h1 = Math.atan2(curr.lng - prev.lng, curr.lat - prev.lat);
    const h2 = Math.atan2(next.lng - curr.lng, next.lat - curr.lat);

    let diff = Math.abs(h2 - h1);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;

    scores.push({ idx: i, score: diff });
  }

  // Sort by turn angle descending so we consider the sharpest turns first
  scores.sort((a, b) => b.score - a.score);

  // Enforce minimum index separation so checkpoints are spread along the route
  const minSep = Math.floor(points.length / (count + 1));
  const selected = [];
  for (const s of scores) {
    if (selected.length >= count) break;
    const tooClose = selected.some((sel) => Math.abs(sel.idx - s.idx) < minSep);
    if (!tooClose) selected.push(s);
  }

  // Fill any remaining slots with evenly spaced points (edge case: flat route).
  // Use half of minSep so fill points don't cluster with already-selected turns.
  if (selected.length < count) {
    const step = Math.floor(points.length / (count + 1));
    // fillMinSep: at least 3 indices apart so fills don't collapse on a
    // single spot; capped to half of minSep so they don't crowd detected turns.
    const fillMinSep = Math.max(3, Math.floor(minSep / 2));
    for (let i = 1; i <= count && selected.length < count; i++) {
      const idx = i * step;
      const tooClose = selected.some((sel) => Math.abs(sel.idx - idx) < fillMinSep);
      if (!tooClose) selected.push({ idx, score: 0 });
    }
  }

  // Return in route order (ascending index)
  selected.sort((a, b) => a.idx - b.idx);
  return selected.map(({ idx }) => ({
    lat: points[idx].lat,
    lng: points[idx].lng,
    reached: false,
  }));
}

export const useRunStore = create((set, get) => {
  // Holds data needed by doActualStart() after the countdown finishes
  let _pendingStart = null;

  /** Saves the run in progress to AsyncStorage so it survives an app crash. */
  function snapshotActiveRun() {
    const state = get();
    if (!state.isRunning || !state.startTime) return;
    saveActiveRun({
      userId: currentUserId(),
      clientId: state.clientId,
      startTime: state.startTime,
      pausedMs: state.pausedMs,
      pauseStartedAt: state.pauseStartedAt,
      elapsedMs: state.elapsedMs,
      distanceM: state.distanceM,
      points: state.points,
      checkpoints: state.checkpoints,
      ghostRun: state.ghostRun,
      startCoord: state.startCoord,
      recordingCourse: state.recordingCourse,
      courseCheckpoints: state.courseCheckpoints,
      activeCourseId: state.activeCourseId,
      opponent: state.opponent,
      offRoute: state.offRoute,
      savedAt: Date.now(),
    }).catch((err) => console.warn('[GeoRace] snapshot du run impossible:', err.message));
  }

  /** Ticks elapsedMs every second and snapshots the run every ACTIVE_RUN_SNAPSHOT_MS. */
  function startElapsedTimer() {
    let lastSnapshotAt = Date.now();
    return setInterval(() => {
      const state = get();
      if (!state.isRunning) return;
      if (state.isPaused) return;
      const elapsedMs = Date.now() - state.startTime - state.pausedMs;
      set({ elapsedMs });
      // Lost even when the GPS stays silent
      if (isLost(state.offRoute, elapsedMs)) {
        loseRace();
        return;
      }
      if (Date.now() - lastSnapshotAt >= ACTIVE_RUN_SNAPSHOT_MS) {
        lastSnapshotAt = Date.now();
        snapshotActiveRun();
      }
    }, 1000);
  }

  /**
   * Computes the checkpoint objects that were newly crossed in this update,
   * enriching each with playerTimeMs, ghostTimeMs, and deltaMs.
   */
  function applyCheckpointCrossings(checkpoints, nextPoint, ghostRun) {
    let lastCrossed = null;
    // Only allow crossing the next expected checkpoint (sequential order).
    // Find the first unreached checkpoint; checkpoints before it must be
    // reached before this one can be credited.
    const nextIdx = checkpoints.findIndex((cp) => !cp.reached);
    if (nextIdx === -1) return { updatedCheckpoints: checkpoints, lastCrossed };

    const updated = checkpoints.map((cp, idx) => {
      if (cp.reached) return cp;
      // Skip checkpoints that aren't the next one in sequence
      if (idx !== nextIdx) return cp;
      const d = distanceMeters({ lat: nextPoint.lat, lng: nextPoint.lng }, cp);
      if (d <= CHECKPOINT_RADIUS_METERS) {
        const playerTimeMs = nextPoint.t;
        const ghostTimeMs = cp.ghostT ?? ghostTimeAtCheckpoint(ghostRun, cp);
        const deltaMs = playerTimeMs - ghostTimeMs;
        lastCrossed = { idx, playerTimeMs, ghostTimeMs, deltaMs };
        return { ...cp, reached: true, reachedAt: Date.now(), playerTimeMs, ghostTimeMs, deltaMs };
      }
      return cp;
    });
    return { updatedCheckpoints: updated, lastCrossed };
  }

  /** Race rule "stay on the path": off-route state after a new point (races only). */
  function trackOffRoute(state, nextPoint, delta) {
    if (!state.ghostRun?.points?.length || state.recordingCourse) return state.offRoute;
    return updateOffRoute(state.offRoute, state.ghostRun.points, nextPoint, delta, nextPoint.t);
  }

  /** Race lost (too far from the path for too long): stop it and show "Perdu". */
  function loseRace() {
    const state = get();
    if (!state.isRunning) return;
    set({ isRunning: false });
    finalizeRace(state.checkpoints, { lost: true }).catch((err) => {
      console.error('[GeoRace] finalizeRace failed:', err);
    });
  }

  /**
   * Saves the run, computes race results, and marks the race as finished.
   * Called automatically when all checkpoints are crossed, or when the race is
   * lost (`lost`: results only cover the checkpoints reached).
   */
  async function finalizeRace(finalCheckpoints, { lost = false } = {}) {
    const state = get();
    // Clean up active timers / subscription
    state.watchSubscription?.remove();
    if (state.timerId) clearInterval(state.timerId);

    const totalTimeMs = state.elapsedMs;
    const totalDistanceM = state.distanceM;
    const totalGhostTimeMs = state.ghostRun?.durationMs ?? 0;
    const totalDeltaMs = totalTimeMs - totalGhostTimeMs;

    const checkpointStats = finalCheckpoints
      .map((cp, idx) => ({
        index: idx + 1,
        reached: !!cp.reached,
        playerTimeMs: cp.playerTimeMs ?? 0,
        ghostTimeMs: cp.ghostTimeMs ?? 0,
        deltaMs: cp.deltaMs ?? 0,
      }))
      .filter((cp) => !lost || cp.reached)
      .map(({ reached, ...cp }) => cp);

    const raceResults = {
      ...(lost
        ? {
            lost: true,
            lostReason: 'off_route',
            checkpointsReached: checkpointStats.length,
            checkpointsTotal: finalCheckpoints.length,
          }
        : {}),
      totalTimeMs,
      totalGhostTimeMs,
      totalDeltaMs,
      totalDistanceM,
      avgPace: paceFrom(totalDistanceM, totalTimeMs),
      checkpoints: checkpointStats,
      offRoute: offRouteSummary(state.offRoute, state.ghostRun?.distanceM ?? totalDistanceM),
      ...(state.opponent ? { opponent: state.opponent } : {}),
    };

    const run = {
      id: state.clientId,
      clientId: state.clientId,
      startedAt: state.startTime,
      durationMs: totalTimeMs,
      distanceM: totalDistanceM,
      points: state.points,
      raceResults,
      courseId: state.activeCourseId || undefined,
    };

    await persistRun(run);
    await clearActiveRun();
    await get().reloadRuns();

    set({
      isRunning: false,
      isPaused: false,
      watchSubscription: null,
      timerId: null,
      lastRun: run,
      raceFinished: true,
      raceResults,
      checkpoints: finalCheckpoints,
      pausedMs: 0,
      pauseStartedAt: null,
      skipNextDistance: false,
      offRoute: INITIAL_OFF_ROUTE,
      activeCourseId: null,
      opponent: null,
    });
  }

  // Called after the countdown reaches zero; performs the actual run initialisation
  async function doActualStart() {
    const pending = _pendingStart;
    _pendingStart = null;
    if (!pending) return;

    const { cachedCoords, ghostRun, checkpoints, startCoord } = pending;
    const startTime = Date.now();
    const hasCached = !!cachedCoords;
    const startPoint = hasCached
      ? { lat: cachedCoords.latitude, lng: cachedCoords.longitude, t: 0 }
      : null;

    set({
      isRunning: true,
      starting: false,
      clientId: uuidv4(),
      startTime,
      elapsedMs: 0,
      distanceM: 0,
      points: startPoint ? [startPoint] : [],
      startCoord,
      ghostRun,
      checkpoints,
      lastLocation: startPoint
        ? {
            lat: startPoint.lat,
            lng: startPoint.lng,
            accuracy: cachedCoords.accuracy ?? null,
            speed: cachedCoords.speed ?? null,
          }
        : null,
      lastUpdateMs: startPoint ? Date.now() : null,
      pausedMs: 0,
      pauseStartedAt: null,
      skipNextDistance: false,
      raceFinished: false,
      raceResults: null,
      lastCrossedCheckpoint: null,
    });

    const timerId = startElapsedTimer();

    let subscription;
    try {
      subscription = await startLocationWatch((location) => {
        const state = get();
        if (!state.isRunning || state.isPaused) return;
        const nextPoint = makePoint(location, state.startTime, state.pausedMs);
        const lastPoint = state.points[state.points.length - 1];

        if (!lastPoint) {
          const coord = { lat: nextPoint.lat, lng: nextPoint.lng };
          const nextGhost =
            !state.ghostRun && state.ghostMode === 'dummy' && !state.recordingCourse
              ? buildGhostFromDummy(coord)
              : state.ghostRun;
          const updatedCheckpoints =
            state.checkpoints.length === 0 ? buildCheckpoints(nextGhost) : state.checkpoints;
          set({
            points: [nextPoint],
            startCoord: state.startCoord || coord,
            ghostRun: nextGhost,
            checkpoints: updatedCheckpoints,
            lastLocation: {
              lat: nextPoint.lat,
              lng: nextPoint.lng,
              accuracy: location.coords.accuracy ?? null,
              speed: location.coords.speed ?? null,
            },
            lastUpdateMs: Date.now(),
            elapsedMs: Date.now() - state.startTime - state.pausedMs,
            skipNextDistance: false,
          });
          return;
        }

        const delta = state.skipNextDistance ? 0 : distanceMeters(lastPoint, nextPoint);
        const offRoute = trackOffRoute(state, nextPoint, delta);
        const { updatedCheckpoints, lastCrossed } = applyCheckpointCrossings(
          state.checkpoints,
          nextPoint,
          state.ghostRun
        );

        const allCrossed =
          updatedCheckpoints.length > 0 && updatedCheckpoints.every((cp) => cp.reached);

        const newLocation = {
          lat: nextPoint.lat,
          lng: nextPoint.lng,
          accuracy: location.coords.accuracy ?? null,
          speed: location.coords.speed ?? null,
        };

        if (isLost(offRoute, nextPoint.t)) {
          set({
            points: [...state.points, nextPoint],
            distanceM: state.distanceM + delta,
            elapsedMs: nextPoint.t,
            lastLocation: newLocation,
            lastUpdateMs: Date.now(),
            offRoute,
          });
          loseRace();
          return;
        }

        if (allCrossed) {
          // Stop the run timer immediately so the elapsed time is frozen
          set({
            points: [...state.points, nextPoint],
            distanceM: state.distanceM + delta,
            checkpoints: updatedCheckpoints,
            elapsedMs: nextPoint.t,
            lastLocation: newLocation,
            lastUpdateMs: Date.now(),
            lastCrossedCheckpoint: lastCrossed ?? state.lastCrossedCheckpoint,
            offRoute,
            skipNextDistance: false,
            isRunning: false,
          });
          // Async: save the run and show results
          finalizeRace(updatedCheckpoints).catch((err) => {
            console.error('[GeoRace] finalizeRace failed:', err);
          });
        } else {
          set({
            points: [...state.points, nextPoint],
            distanceM: state.distanceM + delta,
            checkpoints: updatedCheckpoints,
            lastLocation: newLocation,
            lastUpdateMs: Date.now(),
            elapsedMs: Date.now() - state.startTime - state.pausedMs,
            lastCrossedCheckpoint: lastCrossed ?? state.lastCrossedCheckpoint,
            offRoute,
            skipNextDistance: false,
          });
        }
      });
    } catch (e) {
      if (timerId) clearInterval(timerId);
      set({ isRunning: false, starting: false, watchSubscription: null, timerId: null });
      return;
    }

    set({ watchSubscription: subscription, timerId });
  }

  return {
    isRunning: false,
    isPaused: false,
    starting: false,
    startCountdown: 0,
    startCountdownTimerId: null,
    checkpoints: [],
    clientId: null,
    startTime: null,
    elapsedMs: 0,
    distanceM: 0,
    points: [],
    startCoord: null,
    watchSubscription: null,
    timerId: null,
    runs: [],
    lastRun: null,
    ghostMode: 'prefab:dummy-nancy',
    refreshPreview: false,
    ghostRun: null,
    lastLocation: null,
    lastUpdateMs: null,
    pausedMs: 0,
    pauseStartedAt: null,
    skipNextDistance: false,
    ghostPaceMsPerKm: 390000,
    // Race completion state
    raceFinished: false,
    raceResults: null,
    lastCrossedCheckpoint: null,
    // Snapshot of a run interrupted by an app crash/kill, found on launch
    recoverableRun: null,
    // Course creation: recording a track (no ghost), checkpoints dropped
    // manually during it ({lat, lng, t}), and the finished recording waiting
    // to be turned into a course ({run, manualCheckpoints}, see CourseDraftModal)
    recordingCourse: false,
    courseCheckpoints: [],
    courseDraftSource: null,
    // Course being raced (ghostMode 'course:<id>'), saved on the run
    activeCourseId: null,
    // Whose ghost is raced: the course creator {userId, username, courseName, self}
    opponent: null,
    // Race rule "stay within 20 m of the path" (see services/offRoute)
    offRoute: INITIAL_OFF_ROUTE,

    async init() {
      const state = get();
      if (!state.isRunning && !state.starting) {
        const snapshot = await loadActiveRun().catch(() => null);
        if (snapshot?.startTime && isOwnedBy(snapshot, currentUserId())) set({ recoverableRun: snapshot });
      }
      await get().reloadRuns();
    },

    /** Saves the interrupted run as it was at its last snapshot. */
    async saveRecoveredRun() {
      const snapshot = get().recoverableRun;
      if (!snapshot) return;
      set({ recoverableRun: null });
      const run = {
        id: snapshot.clientId,
        clientId: snapshot.clientId,
        startedAt: snapshot.startTime,
        durationMs: snapshot.elapsedMs,
        distanceM: snapshot.distanceM,
        points: snapshot.points,
      };
      await persistRun(run);
      await clearActiveRun();
      await get().reloadRuns();
      if (snapshot.recordingCourse) {
        set({ courseDraftSource: { run, manualCheckpoints: snapshot.courseCheckpoints || [] } });
      }
    },

    async discardRecoveredRun() {
      set({ recoverableRun: null });
      await clearActiveRun();
    },

    /**
     * Restores the interrupted run and resumes GPS tracking. The time spent
     * between the last snapshot and now counts as a pause.
     */
    async resumeRecoveredRun() {
      const snapshot = get().recoverableRun;
      if (!snapshot) return { ok: true };
      const permOk = await ensureLocationPermissions();
      if (!permOk) return { ok: false, error: 'permission' };

      const lastPoint = snapshot.points?.[snapshot.points.length - 1];
      set({
        recoverableRun: null,
        isRunning: true,
        isPaused: true,
        starting: false,
        clientId: snapshot.clientId,
        startTime: snapshot.startTime,
        pausedMs: snapshot.pausedMs || 0,
        pauseStartedAt: snapshot.pauseStartedAt ?? snapshot.savedAt,
        elapsedMs: snapshot.elapsedMs,
        distanceM: snapshot.distanceM,
        points: snapshot.points || [],
        checkpoints: snapshot.checkpoints || [],
        ghostRun: snapshot.ghostRun,
        startCoord: snapshot.startCoord,
        recordingCourse: !!snapshot.recordingCourse,
        courseCheckpoints: snapshot.courseCheckpoints || [],
        activeCourseId: snapshot.activeCourseId || null,
        opponent: snapshot.opponent || null,
        offRoute: snapshot.offRoute || INITIAL_OFF_ROUTE,
        lastLocation: lastPoint ? { lat: lastPoint.lat, lng: lastPoint.lng, accuracy: null, speed: null } : null,
        lastUpdateMs: null,
        skipNextDistance: false,
        raceFinished: false,
        raceResults: null,
        lastCrossedCheckpoint: null,
        timerId: startElapsedTimer(),
      });
      return get().resumeRun();
    },

    setGhostMode(mode) {
      set({ ghostMode: mode });
    },

    setRefreshPreview(refresh) {
      set({ refreshPreview: refresh });
    },

    setGhostPace(paceMsPerKm) {
      set({ ghostPaceMsPerKm: paceMsPerKm });
    },

    getGhostPrefabs() {
      return PREFAB_GHOSTS;
    },

    /** Dismiss the post-race results screen without resetting the whole run state. */
    dismissResults() {
      set({ raceFinished: false, raceResults: null });
    },

    /**
     * @param {{recordCourse?: boolean}} options - recordCourse: record a track
     *        to create a course (no ghost, no start point to reach)
     */
    async startRun(options = {}) {
      const recordCourse = !!options.recordCourse;
      if (get().isRunning || get().starting) return { ok: true };
      const permOk = await ensureLocationPermissions();
      if (!permOk) return { ok: false, error: 'permission' };

      let cached = null;
      try {
        cached = await getLastKnownLocation();
      } catch (e) {
        cached = null;
      }
      const hasCached = !!cached?.coords;
      const startCoord = hasCached
        ? { lat: cached.coords.latitude, lng: cached.coords.longitude }
        : null;

      let ghostRun = null;
      let activeCourseId = null;
      let opponent = null;
      const mode = get().ghostMode;
      if (recordCourse) {
        // Free recording: no ghost, no checkpoints
      } else if (mode.startsWith('course:')) {
        const course = useCourseStore.getState().getCourse(mode.replace('course:', ''));
        if (!course) return { ok: false, error: 'course_missing' };
        ghostRun = buildGhostFromRun(course);
        activeCourseId = course.id;
        opponent = {
          userId: course.creatorId,
          username: course.creatorName,
          courseName: course.name,
          self: !!course.creatorId && course.creatorId === currentUserId(),
        };
      } else if (mode === 'last' && get().lastRun) {
        ghostRun = buildGhostFromRun(get().lastRun);
      } else if (mode === 'dummy') {
        ghostRun = startCoord ? buildGhostFromDummy(startCoord) : null;
      } else if (mode.startsWith('prefab:')) {
        const id = mode.replace('prefab:', '');
        const prefab = PREFAB_GHOSTS.find((g) => g.id === id);
        const pace = get().ghostPaceMsPerKm;
        const prefabWithPace = prefab ? { ...prefab, paceMsPerKm: pace } : null;
        ghostRun = await buildGhostFromPrefabAsync(prefabWithPace, startCoord);
      }

      if (!ghostRun && startCoord && !recordCourse) {
        ghostRun = buildGhostFromDummy(startCoord);
      }

      // Prevent start if user is not near the ghost/run start point
      if (ghostRun?.points?.length && startCoord) {
        const ghostStart = ghostRun.points[0];
        const dist = distanceMeters(startCoord, ghostStart);
        if (dist > START_PROXIMITY_METERS) {
          return { ok: false, error: 'not_at_start' };
        }
      }

      const checkpoints = buildCheckpoints(ghostRun);

      _pendingStart = {
        cachedCoords: cached?.coords || null,
        ghostRun,
        checkpoints,
        startCoord,
      };

      set({
        starting: true,
        startCountdown: START_COUNTDOWN_SECONDS,
        startCoord,
        ghostRun,
        checkpoints,
        isRunning: false,
        isPaused: false,
        recordingCourse: recordCourse,
        courseCheckpoints: [],
        activeCourseId,
        opponent,
        offRoute: INITIAL_OFF_ROUTE,
        startTime: null,
        elapsedMs: 0,
        distanceM: 0,
        points: [],
        lastLocation: hasCached
          ? {
              lat: cached.coords.latitude,
              lng: cached.coords.longitude,
              accuracy: cached.coords.accuracy ?? null,
              speed: cached.coords.speed ?? null,
            }
          : null,
        lastUpdateMs: hasCached ? Date.now() : null,
        pausedMs: 0,
        pauseStartedAt: null,
        skipNextDistance: false,
      });

      const countdownTimer = setInterval(() => {
        const current = get();
        if (!current.starting) {
          clearInterval(countdownTimer);
          return;
        }
        const next = current.startCountdown - 1;
        if (next <= 0) {
          clearInterval(countdownTimer);
          set({ startCountdown: 0, startCountdownTimerId: null });
          doActualStart();
        } else {
          set({ startCountdown: next });
        }
      }, 1000);

      set({ startCountdownTimerId: countdownTimer });
      return { ok: true };
    },

    async pauseRun() {
      const state = get();
      if (!state.isRunning || state.isPaused) return { ok: true };
      state.watchSubscription?.remove();
      set({
        isPaused: true,
        watchSubscription: null,
        elapsedMs: Date.now() - state.startTime - state.pausedMs,
        pauseStartedAt: Date.now(),
        // The "lost" countdown restarts after the pause
        offRoute: { ...state.offRoute, farSinceT: null },
      });
      snapshotActiveRun();
      return { ok: true };
    },

    async resumeRun() {
      const state = get();
      if (!state.isRunning || !state.isPaused) return { ok: true };
      const now = Date.now();
      const pausedDelta = state.pauseStartedAt ? now - state.pauseStartedAt : 0;
      const nextPausedMs = state.pausedMs + pausedDelta;

      set({
        isPaused: false,
        pausedMs: nextPausedMs,
        pauseStartedAt: null,
        skipNextDistance: true,
      });

      let subscription;
      try {
        subscription = await startLocationWatch((location) => {
          const current = get();
          if (!current.isRunning || current.isPaused) return;
          const nextPoint = makePoint(location, current.startTime, current.pausedMs);
          const lastPoint = current.points[current.points.length - 1];
          const delta = current.skipNextDistance ? 0 : distanceMeters(lastPoint, nextPoint);
          const offRoute = trackOffRoute(current, nextPoint, delta);
          const { updatedCheckpoints, lastCrossed } = applyCheckpointCrossings(
            current.checkpoints,
            nextPoint,
            current.ghostRun
          );

          const allCrossed =
            updatedCheckpoints.length > 0 && updatedCheckpoints.every((cp) => cp.reached);

          const newLocation = {
            lat: nextPoint.lat,
            lng: nextPoint.lng,
            accuracy: location.coords.accuracy ?? null,
            speed: location.coords.speed ?? null,
          };

          if (isLost(offRoute, nextPoint.t)) {
            set({
              points: [...current.points, nextPoint],
              distanceM: current.distanceM + delta,
              elapsedMs: nextPoint.t,
              lastLocation: newLocation,
              lastUpdateMs: Date.now(),
              offRoute,
            });
            loseRace();
            return;
          }

          if (allCrossed) {
            set({
              points: [...current.points, nextPoint],
              distanceM: current.distanceM + delta,
              checkpoints: updatedCheckpoints,
              elapsedMs: nextPoint.t,
              lastLocation: newLocation,
              lastUpdateMs: Date.now(),
              lastCrossedCheckpoint: lastCrossed ?? current.lastCrossedCheckpoint,
              offRoute,
              skipNextDistance: false,
              isRunning: false,
            });
            finalizeRace(updatedCheckpoints).catch((err) => {
              console.error('[GeoRace] finalizeRace failed:', err);
            });
          } else {
            set({
              points: [...current.points, nextPoint],
              distanceM: current.distanceM + delta,
              checkpoints: updatedCheckpoints,
              lastLocation: newLocation,
              lastUpdateMs: Date.now(),
              elapsedMs: Date.now() - current.startTime - current.pausedMs,
              lastCrossedCheckpoint: lastCrossed ?? current.lastCrossedCheckpoint,
              offRoute,
              skipNextDistance: false,
            });
          }
        });
      } catch (e) {
        set({ isPaused: true });
        return { ok: false, error: 'gps' };
      }

      set({ watchSubscription: subscription });

      return { ok: true };
    },

    async stopRun() {
      const state = get();

      // Cancel the countdown if still in starting phase
      if (state.starting) {
        if (state.startCountdownTimerId) clearInterval(state.startCountdownTimerId);
        _pendingStart = null;
        set({
          starting: false,
          startCountdown: 0,
          startCountdownTimerId: null,
          recordingCourse: false,
          courseCheckpoints: [],
          activeCourseId: null,
          opponent: null,
        });
        return null;
      }

      if (!state.isRunning) return null;
      state.watchSubscription?.remove();
      if (state.timerId) clearInterval(state.timerId);

      const durationMs = state.elapsedMs;
      const run = {
        id: state.clientId,
        clientId: state.clientId,
        startedAt: state.startTime,
        durationMs,
        distanceM: state.distanceM,
        points: state.points,
      };

      await persistRun(run);
      await clearActiveRun();
      await get().reloadRuns();

      set({
        isRunning: false,
        isPaused: false,
        watchSubscription: null,
        timerId: null,
        lastRun: run,
        pausedMs: 0,
        pauseStartedAt: null,
        skipNextDistance: false,
        recordingCourse: false,
        courseCheckpoints: [],
        activeCourseId: null,
        opponent: null,
        // A course recording opens the "create course" screen
        courseDraftSource: state.recordingCourse
          ? { run, manualCheckpoints: state.courseCheckpoints }
          : get().courseDraftSource,
      });

      return run;
    },

    /** Drops a course checkpoint at the current position while recording a course. */
    dropCourseCheckpoint() {
      const state = get();
      if (!state.recordingCourse || !state.isRunning || state.isPaused) return { ok: false, error: 'not_recording' };
      const last = state.points[state.points.length - 1];
      if (!last) return { ok: false, error: 'no_position' };
      const previous = state.courseCheckpoints[state.courseCheckpoints.length - 1];
      if (previous && distanceMeters(previous, last) < MIN_CHECKPOINT_GAP_M) {
        return { ok: false, error: 'too_close' };
      }
      set({ courseCheckpoints: [...state.courseCheckpoints, { lat: last.lat, lng: last.lng, t: last.t }] });
      return { ok: true };
    },

    /** Opens the "create course" screen from an existing run (History). */
    openCourseDraft(run) {
      set({ courseDraftSource: { run, manualCheckpoints: [] } });
    },

    closeCourseDraft() {
      set({ courseDraftSource: null });
    },

    async reloadRuns() {
      const runs = await loadRuns();
      set({ runs, lastRun: runs[0] || null });
    },

    async clearAllRuns() {
      const userId = currentUserId();
      const others = (await loadPendingRuns()).filter((run) => run.userId && run.userId !== userId);
      if (others.length) await savePendingRuns(others);
      else await clearPendingRuns();
      set({ runs: [], lastRun: null });
    },

    clearCurrent() {
      const state = get();
      if (state.startCountdownTimerId) clearInterval(state.startCountdownTimerId);
      if (state.timerId) clearInterval(state.timerId);
      _pendingStart = null;
      set({
        isRunning: false,
        isPaused: false,
        starting: false,
        startCountdown: 0,
        startCountdownTimerId: null,
        checkpoints: [],
        startTime: null,
        elapsedMs: 0,
        distanceM: 0,
        points: [],
        startCoord: null,
        ghostRun: null,
        timerId: null,
        lastLocation: null,
        lastUpdateMs: null,
        pausedMs: 0,
        pauseStartedAt: null,
        skipNextDistance: false,
        raceFinished: false,
        raceResults: null,
        lastCrossedCheckpoint: null,
      });
    },
  };
});
