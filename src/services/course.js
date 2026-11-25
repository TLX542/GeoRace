import { distanceMeters } from '../utils/distance';
import { matchTrace } from './routing';

/**
 * Turns a recorded run into a course (race) draft:
 *   clean the GPS track -> smooth -> resample -> snap onto pedestrian paths ->
 *   place checkpoints (start, manual ones, automatic ones on turns, finish).
 *
 * The finish is always the last point of the track and is mandatory:
 * checkpoints are crossed in order, so the race only ends at the finish.
 */

export const MIN_COURSE_DISTANCE_M = 100;
// Points less precise than this (m) are dropped
const MAX_ACCURACY_M = 30;
// Faster than this (m/s, ~43 km/h) between two points = GPS jump
const MAX_SPEED_MPS = 12;
// A "jump" followed by this many consistent points is a real move (e.g. after a pause)
const MAX_CONSECUTIVE_REJECTS = 3;
// Track resampling before map matching / storage
const RESAMPLE_SPACING_M = 5;
// GPS noise smoothing: each point is averaged with the points ±SMOOTH_WINDOW_MS around it
const SMOOTH_WINDOW_MS = 5000;
// One checkpoint every ~250 m on average (start and finish included)
const AUTO_CHECKPOINT_SPACING_M = 250;
// Two checkpoints are never closer than this along the track
export const MIN_CHECKPOINT_GAP_M = 60;
// Distance on each side of a point used to measure the turn angle
const TURN_WINDOW_M = 20;
// Turns sharper than this (~35°) are preferred for automatic checkpoints
const MIN_TURN_RAD = 0.6;
const MAX_CHECKPOINTS = 50;

/** Drops imprecise points and GPS jumps; keeps {lat, lng, t}. */
export function cleanTrace(points) {
  const out = [];
  let rejected = 0;
  for (const p of points || []) {
    if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lng)) continue;
    if (p.acc != null && p.acc > MAX_ACCURACY_M) continue;
    const prev = out[out.length - 1];
    if (prev) {
      const dt = (p.t - prev.t) / 1000;
      const d = distanceMeters(prev, p);
      if (dt <= 0 && d > 0) continue;
      if (dt > 0 && d / dt > MAX_SPEED_MPS && rejected < MAX_CONSECUTIVE_REJECTS) {
        rejected += 1;
        continue;
      }
    }
    rejected = 0;
    out.push({ lat: p.lat, lng: p.lng, t: p.t ?? 0 });
  }
  return out;
}

/**
 * Moving average over ±SMOOTH_WINDOW_MS: removes the GPS zigzag that would
 * otherwise inflate the distance and make the map matching go back and forth.
 * First and last points are kept as is (start / finish).
 */
export function smoothTrace(points, windowMs = SMOOTH_WINDOW_MS) {
  if (points.length <= 2) return points.slice();
  let lo = 0;
  let hi = 0;
  let sumLat = 0;
  let sumLng = 0;
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    while (hi < points.length && points[hi].t <= p.t + windowMs) {
      sumLat += points[hi].lat;
      sumLng += points[hi].lng;
      hi++;
    }
    while (points[lo].t < p.t - windowMs) {
      sumLat -= points[lo].lat;
      sumLng -= points[lo].lng;
      lo++;
    }
    const n = hi - lo;
    return { ...p, lat: sumLat / n, lng: sumLng / n };
  });
}

/** Keeps a point every `spacing` meters (first and last always kept). */
export function resampleTrace(points, spacing = RESAMPLE_SPACING_M) {
  if (points.length <= 2) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (distanceMeters(out[out.length - 1], points[i]) >= spacing) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

function cumulativeDistances(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + distanceMeters(points[i - 1], points[i]));
  return cum;
}

/** Turn angle (rad, 0..π) at each point, measured TURN_WINDOW_M before/after it. */
function turnScores(points, cum) {
  const scores = new Array(points.length).fill(0);
  let back = 0;
  let fwd = 0;
  for (let i = 0; i < points.length; i++) {
    while (back < i && cum[i] - cum[back + 1] >= TURN_WINDOW_M) back++;
    if (fwd < i) fwd = i;
    while (fwd < points.length - 1 && cum[fwd] - cum[i] < TURN_WINDOW_M) fwd++;
    if (back === i || fwd === i || cum[i] - cum[back] < TURN_WINDOW_M / 2 || cum[fwd] - cum[i] < TURN_WINDOW_M / 2) {
      continue;
    }
    const a = points[back];
    const b = points[i];
    const c = points[fwd];
    const h1 = Math.atan2(b.lng - a.lng, b.lat - a.lat);
    const h2 = Math.atan2(c.lng - b.lng, c.lat - b.lat);
    let diff = Math.abs(h2 - h1);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    scores[i] = diff;
  }
  return scores;
}

/** Index of the point whose time is closest to t. */
function indexAtTime(points, t) {
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
  }
  return best;
}

/**
 * Places the course checkpoints on the track.
 *
 * @param {Array<{lat, lng, t}>} points - final track
 * @param {Array<{t: number}>} manual - checkpoints dropped during the recording
 *        (matched to the track by time, robust to loops)
 * @returns {Array<{lat, lng, t, kind: 'start'|'manual'|'auto'|'finish'}>}
 */
export function buildCourseCheckpoints(points, manual = []) {
  if (!points || points.length < 2) return [];
  const cum = cumulativeDistances(points);
  const total = cum[cum.length - 1];
  const lastIdx = points.length - 1;

  const chosen = [
    { idx: 0, kind: 'start' },
    { idx: lastIdx, kind: 'finish' },
  ];
  const farEnough = (idx, gap) => chosen.every((c) => Math.abs(cum[c.idx] - cum[idx]) >= gap);

  for (const m of manual) {
    if (chosen.length >= MAX_CHECKPOINTS) break;
    const idx = indexAtTime(points, m.t);
    if (farEnough(idx, MIN_CHECKPOINT_GAP_M)) chosen.push({ idx, kind: 'manual' });
  }

  // Total wanted (start + finish included), minus what's already placed
  const wanted = Math.min(MAX_CHECKPOINTS, Math.max(2, Math.round(total / AUTO_CHECKPOINT_SPACING_M) + 1));
  const autoGap = Math.max(MIN_CHECKPOINT_GAP_M, total / (wanted - 1) / 2);

  // 1) sharpest turns first
  const scores = turnScores(points, cum);
  const byScore = scores
    .map((score, idx) => ({ idx, score }))
    .filter((s) => s.score >= MIN_TURN_RAD)
    .sort((a, b) => b.score - a.score);
  for (const s of byScore) {
    if (chosen.length >= wanted) break;
    if (farEnough(s.idx, autoGap)) chosen.push({ idx: s.idx, kind: 'auto' });
  }

  // 2) not enough turns (straight course): fill the longest gaps
  while (chosen.length < wanted) {
    const sorted = chosen.map((c) => c.idx).sort((a, b) => a - b);
    let bestGap = 0;
    let target = -1;
    for (let k = 0; k < sorted.length - 1; k++) {
      const gap = cum[sorted[k + 1]] - cum[sorted[k]];
      if (gap > bestGap) {
        bestGap = gap;
        target = cum[sorted[k]] + gap / 2;
      }
    }
    if (bestGap < 2 * MIN_CHECKPOINT_GAP_M) break;
    let idx = 0;
    while (idx < lastIdx && cum[idx] < target) idx++;
    chosen.push({ idx, kind: 'auto' });
  }

  return chosen
    .sort((a, b) => a.idx - b.idx)
    .map(({ idx, kind }) => ({ lat: points[idx].lat, lng: points[idx].lng, t: points[idx].t, kind }));
}

/**
 * Builds a course from a recorded run.
 *
 * @param {{points: Array}} run
 * @param {Array<{t: number}>} manualCheckpoints
 * @param {{snap?: boolean}} options - snap: map-match onto paths (network)
 * @returns {Promise<{points, checkpoints, distanceM, durationMs, snapped: boolean, error?: string}>}
 */
export async function buildCourseDraft(run, manualCheckpoints = [], { snap = true } = {}) {
  let points = resampleTrace(smoothTrace(cleanTrace(run?.points)));
  if (points.length < 2) return { error: 'too_short' };

  // The course starts at t = 0 (start of the creator's run = ghost start)
  const t0 = points[0].t;
  points = points.map((p) => ({ ...p, t: p.t - t0 }));
  const manual = manualCheckpoints.map((m) => ({ ...m, t: m.t - t0 }));

  let snapped = false;
  if (snap) {
    const matched = await matchTrace(points);
    if (matched && matched.snappedCount > 0) {
      points = matched.points;
      snapped = true;
    }
  }

  const cum = cumulativeDistances(points);
  const distanceM = Math.round(cum[cum.length - 1]);
  if (distanceM < MIN_COURSE_DISTANCE_M) return { error: 'too_short', distanceM };

  return {
    points,
    checkpoints: buildCourseCheckpoints(points, manual),
    distanceM,
    durationMs: points[points.length - 1].t,
    snapped,
  };
}
