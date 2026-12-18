import { colors as C } from '../theme';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import MapRun from '../components/MapRun';
import RunControls from '../components/RunControls';
import GhostHUD from '../components/GhostHUD';
import CoursePicker, { presetTitle } from '../components/CoursePicker';
import CheckpointToast from '../components/CheckpointToast';
import ResultsModal from '../components/ResultsModal';
import DevJoystick from '../components/DevJoystick';
import OffRouteBanner from '../components/OffRouteBanner';
import { subscribeMockLocation } from '../services/mockLocation';
import { useRunStore, buildCheckpoints } from '../stores/runStore';
import { useCourseStore } from '../stores/courseStore';
import { ghostPositionAtTime, ghostTimeAtDistance, buildGhostFromDummy, buildGhostFromPrefab, buildGhostFromPrefabAsync, buildGhostFromRun } from '../services/ghost';
import { PREFAB_GHOSTS } from '../data/prefab-ghosts';
import {
  ensureLocationPermissions,
  getCurrentLocation,
  getLastKnownLocation,
  startLocationWatch,
} from '../services/location';
import { formatDuration } from '../utils/time';

export default function RunScreen() {
  const [choosing, setChoosing] = useState(false);
  const setGhostMode = useRunStore(s => s.setGhostMode);
  const pace = useRunStore(s => s.ghostPaceMsPerKm);
  const startRun = useRunStore((s) => s.startRun);
  const stopRun = useRunStore((s) => s.stopRun);
  const pauseRun = useRunStore((s) => s.pauseRun);
  const resumeRun = useRunStore((s) => s.resumeRun);
  const dismissResults = useRunStore((s) => s.dismissResults);
  const isRunning = useRunStore((s) => s.isRunning);
  const isPaused = useRunStore((s) => s.isPaused);
  const starting = useRunStore((s) => s.starting);
  const startCountdown = useRunStore((s) => s.startCountdown);
  const distanceM = useRunStore((s) => s.distanceM);
  const elapsedMs = useRunStore((s) => s.elapsedMs);
  const points = useRunStore((s) => s.points);
  const startCoord = useRunStore((s) => s.startCoord);
  const ghostRun = useRunStore((s) => s.ghostRun);
  const checkpoints = useRunStore((s) => s.checkpoints);
  const lastLocation = useRunStore((s) => s.lastLocation);
  const ghostMode = useRunStore((s) => s.ghostMode);
  const setRefreshPreview = useRunStore((s) => s.setRefreshPreview);
  const lastRun = useRunStore((s) => s.lastRun);
  const raceFinished = useRunStore((s) => s.raceFinished);
  const raceResults = useRunStore((s) => s.raceResults);
  const lastCrossedCheckpoint = useRunStore((s) => s.lastCrossedCheckpoint);
  const recordingCourse = useRunStore((s) => s.recordingCourse);
  const offRoute = useRunStore((s) => s.offRoute);
  const courseCheckpoints = useRunStore((s) => s.courseCheckpoints);
  const dropCourseCheckpoint = useRunStore((s) => s.dropCourseCheckpoint);
  const courses = useCourseStore((s) => s.courses);
  const friendCourses = useCourseStore((s) => s.friendCourses);
  const loadCourses = useCourseStore((s) => s.loadCourses);
  const recoverableRun = useRunStore((s) => s.recoverableRun);
  const resumeRecoveredRun = useRunStore((s) => s.resumeRecoveredRun);
  const saveRecoveredRun = useRunStore((s) => s.saveRecoveredRun);
  const discardRecoveredRun = useRunStore((s) => s.discardRecoveredRun);

  const [previewGhost, setPreviewGhost] = useState(null);
  const [previewCoord, setPreviewCoord] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  // Dev joystick position (null when the simulated GPS is off)
  const [simulatedPosition, setSimulatedPosition] = useState(null);
  const mockEnabled = !!simulatedPosition;
  // Map follows the user (⊙ toggles it, on by default and at each race start)
  const [following, setFollowing] = useState(true);
  const racing = isRunning || starting;

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  // A run was interrupted (app crash / kill): offer to resume, save or discard it
  useEffect(() => {
    if (!recoverableRun) return;
    const km = ((recoverableRun.distanceM || 0) / 1000).toFixed(2);
    Alert.alert(
      'Course interrompue',
      `Une course non terminée a été trouvée (${km} km, ${formatDuration(recoverableRun.elapsedMs || 0)}).`,
      [
        { text: 'Supprimer', style: 'destructive', onPress: () => discardRecoveredRun() },
        { text: 'Enregistrer', onPress: () => saveRecoveredRun() },
        {
          text: 'Reprendre',
          onPress: async () => {
            const result = await resumeRecoveredRun();
            if (!result.ok) {
              Alert.alert('GPS', 'GPS indisponible. La course est en pause, appuie sur Reprendre une fois le GPS actif.');
            }
          },
        },
      ],
      { cancelable: false }
    );
  }, [recoverableRun, resumeRecoveredRun, saveRecoveredRun, discardRecoveredRun]);

  // Outside a run, keep the user's position up to date while the map follows it
  // (lighter GPS watch; during a run the store has its own precise one)
  useEffect(() => {
    if (racing || !following || mockEnabled) return undefined;
    let cancelled = false;
    let subscription = null;
    (async () => {
      if (!(await ensureLocationPermissions())) return;
      const sub = await startLocationWatch(
        (loc) => setUserLocation({ lat: loc.coords.latitude, lng: loc.coords.longitude }),
        { precise: false }
      );
      if (cancelled) sub.remove();
      else subscription = sub;
    })().catch(() => {});
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [racing, following, mockEnabled]);

  // Fetch an initial device location so the recenter button works even before
  // a run starts (the store's lastLocation is only populated during a run).
  useEffect(() => {
    let cancelled = false;
    getLastKnownLocation()
      .then((loc) => {
        if (cancelled || !loc?.coords) return;
        setUserLocation({ lat: loc.coords.latitude, lng: loc.coords.longitude });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadPreview = async () => {
      if (isRunning) return;
      // Read the refresh flag without subscribing, so toggling it doesn't
      // re-trigger this effect. It's set by SettingsScreen when a race is
      // swapped, and cleared here once the new preview has been built.
      const wasRefreshing = useRunStore.getState().refreshPreview;
      // Clear the old path immediately so the map doesn't show a stale race
      // while the new preview is being built.
      if (!cancelled) setPreviewGhost(null);
      if (!cancelled) setPreviewCoord(null);
      if (ghostMode.startsWith('course:')) {
        const course = [...courses, ...friendCourses].find((c) => `course:${c.id}` === ghostMode);
        if (!cancelled) setPreviewGhost(course ? buildGhostFromRun(course) : null);
        if (wasRefreshing) setRefreshPreview(false);
        return;
      }

      if (ghostMode === 'last' && lastRun) {
        const preview = buildGhostFromRun(lastRun);
        if (!cancelled) setPreviewGhost(preview);
        if (wasRefreshing) setRefreshPreview(false);
        return;
      }

      if (ghostMode.startsWith('prefab:')) {
        const id = ghostMode.replace('prefab:', '');
        const prefab = PREFAB_GHOSTS.find((g) => g.id === id);
        if (!prefab) {
          if (!cancelled) setPreviewGhost(null);
          if (wasRefreshing) setRefreshPreview(false);
          return;
        }
        let preview;
        try {
          preview = await Promise.race([
            buildGhostFromPrefabAsync({ ...prefab, paceMsPerKm: pace }),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('preview build timeout')), 10000)
            ),
          ]);
        } catch {
          // Fall back to straight-line preview if the async (OSRM) build fails or times out
          preview = buildGhostFromPrefab({ ...prefab, paceMsPerKm: pace });
        }
        if (!cancelled) setPreviewGhost(preview);
        if (wasRefreshing) setRefreshPreview(false);
        return;
      }

      if (ghostMode === 'dummy') {
        const ok = await ensureLocationPermissions();
        if (!ok) return;
        try {
          const loc = await getCurrentLocation();
          const coord = { lat: loc.coords.latitude, lng: loc.coords.longitude };
          const preview = buildGhostFromDummy(coord);
          if (!cancelled) {
            setPreviewCoord(coord);
            setPreviewGhost(preview);
            if (wasRefreshing) setRefreshPreview(false);
          }
        } catch (e) {
          // ignore preview errors
        }
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
    };
    // mockEnabled: rebuild the preview (e.g. test route "départ ici") from the
    // simulated position when the dev joystick is toggled
  }, [ghostMode, pace, lastRun, isRunning, mockEnabled, courses, friendCourses]);

  useEffect(() => {
    if (!__DEV__) return undefined;
    const sub = subscribeMockLocation((location) =>
      setSimulatedPosition(
        location ? { lat: location.coords.latitude, lng: location.coords.longitude } : null
      )
    );
    return () => sub.remove();
  }, []);

  const course = [...courses, ...friendCourses].find(c => 'course:' + c.id === ghostMode);
  const preset = PREFAB_GHOSTS.find(p => 'prefab:' + p.id === ghostMode);
  const courseName = course?.name || (preset && presetTitle(preset)) ||
    (ghostMode === 'dummy' ? 'Parcours de test' : ghostMode === 'last' ? 'Ma dernière course' : 'Choisir un parcours');
  const activeGhost = isRunning ? ghostRun : previewGhost;
  // Outside a run the store's lastLocation is stale (last run): use the live position
  const mapLocation = racing
    ? lastLocation || simulatedPosition || userLocation
    : simulatedPosition || userLocation;
  const previewKey = `${ghostMode}-${previewGhost?.points?.length ?? 0}`;
  const ghostPosition = useMemo(
    () => (isRunning ? ghostPositionAtTime(activeGhost, elapsedMs) : null),
    [activeGhost, elapsedMs, isRunning]
  );

  // Time delta: how many ms the player is behind (+) or ahead (-) of the ghost
  // at the player's current distance. ghostTimeAtDistance gives the ghost's
  // elapsed time when it covered the same distance the player has covered so far.
  const deltaMs = useMemo(() => {
    if (!isRunning || !activeGhost) return 0;
    const ghostElapsedAtPlayerDist = ghostTimeAtDistance(activeGhost, distanceM);
    return elapsedMs - ghostElapsedAtPlayerDist;
  }, [activeGhost, distanceM, elapsedMs, isRunning]);
  const showGhost = isRunning && !!activeGhost;

  // Show preview checkpoints when not in a run, active checkpoints when running/starting
  const previewCheckpoints = useMemo(
    () => (isRunning || starting ? [] : buildCheckpoints(previewGhost)),
    [previewGhost, isRunning, starting]
  );
  // While recording a course, show the checkpoints dropped so far (in green)
  const activeCheckpoints = recordingCourse
    ? courseCheckpoints.map((cp) => ({ ...cp, reached: true }))
    : isRunning || starting
      ? checkpoints
      : previewCheckpoints;

  const handleStart = async (options) => {
    const result = await startRun(options);
    if (!result.ok) {
      if (result.error === 'not_at_start') {
        Alert.alert('GPS', 'Rejoins le point de départ pour lancer la course.');
      } else if (result.error === 'course_missing') {
        Alert.alert('Parcours', 'Ce parcours est introuvable. Choisis-en un autre dans Réglages.');
      } else {
        const message =
          result.error === 'permission'
            ? "Active les permissions de localisation pour démarrer une course."
            : "GPS indisponible. Active le service de localisation et réessaie.";
        Alert.alert('GPS', message);
      }
    }
  };

  const handleRecordCourse = () => {
    Alert.alert(
      'Créer un parcours',
      "Cours le tracé que tu veux transformer en parcours. Le départ et l'arrivée sont le début et la fin de ton enregistrement. Appuie sur « Checkpoint » pour en poser un là où tu es ; d'autres seront ajoutés automatiquement dans les virages.",
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Commencer', onPress: () => handleStart({ recordCourse: true }) },
      ]
    );
  };

  const handleDropCheckpoint = () => {
    const result = dropCourseCheckpoint();
    if (result.ok) return;
    if (result.error === 'too_close') {
      Alert.alert('Checkpoint', 'Trop proche du checkpoint précédent. Avance un peu avant d\'en poser un autre.');
    } else if (result.error === 'no_position') {
      Alert.alert('Checkpoint', 'Pas encore de position GPS, réessaie dans un instant.');
    }
  };

  const handleStop = async () => {
    await stopRun();
  };

  const handlePause = async () => {
    await pauseRun();
  };

  const handleResume = async () => {
    const result = await resumeRun();
    if (!result.ok) {
      Alert.alert('GPS', 'GPS indisponible. Active le service de localisation et réessaie.');
    }
  };

  return (
    <View style={styles.container}>
      <MapRun
        key={previewKey}
        startCoord={startCoord || previewCoord}
        ghostPoints={activeGhost?.points}
        ghostPosition={ghostPosition}
        checkpoints={activeCheckpoints}
        trailPoints={recordingCourse && isRunning ? points : null}
        racing={racing}
        following={following}
        onFollowingChange={setFollowing}
        lastLocation={mapLocation}
        simulatedPosition={simulatedPosition}
      >
        {__DEV__ ? (
          <DevJoystick
            enabled={mockEnabled}
            isRunning={isRunning || starting}
            raceStart={previewGhost?.points?.[0]}
          />
        ) : null}
      </MapRun>
      {showGhost ? <GhostHUD deltaMs={deltaMs} /> : null}
      {/* Checkpoint crossing toast */}
      <CheckpointToast checkpoint={lastCrossedCheckpoint} hasGhost={!!activeGhost} />
      {isRunning ? <OffRouteBanner offRoute={offRoute} elapsedMs={elapsedMs} /> : null}
      <RunControls
        courseName={courseName}
        reference={activeGhost}
        sourceLabel={mockEnabled ? 'GPS SIMULÉ' : preset ? 'PARCOURS PRÉDÉFINI' : ghostMode === 'dummy' ? 'TEST' : 'GHOST RACE'}
        onChoose={() => setChoosing(true)}
        isRunning={isRunning}
        isPaused={isPaused}
        distanceM={distanceM}
        elapsedMs={elapsedMs}
        onStart={() => handleStart()}
        onStop={handleStop}
        onPause={handlePause}
        onResume={handleResume}
        onRecordCourse={handleRecordCourse}
        onDropCheckpoint={handleDropCheckpoint}
        recordingCourse={recordingCourse}
        courseCheckpointCount={courseCheckpoints.length}
        starting={starting}
        startCountdown={startCountdown}
        bottomInset={3}
      />
      {choosing && (
        <CoursePicker visible current={ghostMode} courses={courses} friends={friendCourses}
          onClose={() => setChoosing(false)}
          onSelect={mode => {
            setChoosing(false);
            if (mode === ghostMode) return;
            setFollowing(mode === 'dummy');
            setGhostMode(mode);
            setRefreshPreview(true);
          }}
        />
      )}
      {/* Race results modal – shown when all checkpoints are crossed */}
      <ResultsModal visible={raceFinished} results={raceResults} onDismiss={dismissResults} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
});
