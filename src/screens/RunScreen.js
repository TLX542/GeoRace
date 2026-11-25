import React, { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapRun from '../components/MapRun';
import RunControls from '../components/RunControls';
import GhostHUD from '../components/GhostHUD';
import DebugHUD from '../components/DebugHUD';
import CheckpointToast from '../components/CheckpointToast';
import ResultsModal from '../components/ResultsModal';
import DevJoystick from '../components/DevJoystick';
import { subscribeMockLocation } from '../services/mockLocation';
import { useRunStore, buildCheckpoints } from '../stores/runStore';
import { ghostDistanceAtTime, ghostPositionAtTime, ghostTimeAtDistance, buildGhostFromDummy, buildGhostFromPrefab, buildGhostFromPrefabAsync, buildGhostFromRun } from '../services/ghost';
import { PREFAB_GHOSTS } from '../data/prefab-ghosts';
import { ensureLocationPermissions, getCurrentLocation, getLastKnownLocation } from '../services/location';
import { formatDuration } from '../utils/time';

export default function RunScreen() {
  const init = useRunStore((s) => s.init);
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
  const lastUpdateMs = useRunStore((s) => s.lastUpdateMs);
  const ghostMode = useRunStore((s) => s.ghostMode);
  const setRefreshPreview = useRunStore((s) => s.setRefreshPreview);
  const lastRun = useRunStore((s) => s.lastRun);
  const raceFinished = useRunStore((s) => s.raceFinished);
  const raceResults = useRunStore((s) => s.raceResults);
  const lastCrossedCheckpoint = useRunStore((s) => s.lastCrossedCheckpoint);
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
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(tabBarHeight, insets.bottom);

  useEffect(() => {
    init();
  }, [init]);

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
            buildGhostFromPrefabAsync(prefab),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('preview build timeout')), 10000)
            ),
          ]);
        } catch {
          // Fall back to straight-line preview if the async (OSRM) build fails or times out
          preview = buildGhostFromPrefab(prefab);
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
  }, [ghostMode, lastRun, isRunning, mockEnabled]);

  useEffect(() => {
    if (!__DEV__) return undefined;
    const sub = subscribeMockLocation((location) =>
      setSimulatedPosition(
        location ? { lat: location.coords.latitude, lng: location.coords.longitude } : null
      )
    );
    return () => sub.remove();
  }, []);

  const activeGhost = isRunning ? ghostRun : previewGhost;
  const previewKey = `${ghostMode}-${previewGhost?.points?.length ?? 0}`;
  const ghostPosition = useMemo(
    () => (isRunning ? ghostPositionAtTime(activeGhost, elapsedMs) : null),
    [activeGhost, elapsedMs, isRunning]
  );
  const ghostDistance = useMemo(
    () => (isRunning ? ghostDistanceAtTime(activeGhost, elapsedMs) : 0),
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
  const activeCheckpoints = isRunning || starting ? checkpoints : previewCheckpoints;

  const handleStart = async () => {
    const result = await startRun();
    if (!result.ok) {
      if (result.error === 'not_at_start') {
        Alert.alert('GPS', 'Move to the start point to begin the race.');
      } else {
        const message =
          result.error === 'permission'
            ? "Active les permissions de localisation pour demarrer un run."
            : "GPS indisponible. Active le service de localisation et reessaie.";
        Alert.alert('GPS', message);
      }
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
      Alert.alert('GPS', 'GPS indisponible. Active le service de localisation et reessaie.');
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
        lastLocation={lastLocation || simulatedPosition || userLocation}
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
      <RunControls
        isRunning={isRunning}
        isPaused={isPaused}
        distanceM={distanceM}
        elapsedMs={elapsedMs}
        onStart={handleStart}
        onStop={handleStop}
        onPause={handlePause}
        onResume={handleResume}
        starting={starting}
        startCountdown={startCountdown}
        bottomInset={3}
      />
      {/* Race results modal – shown when all checkpoints are crossed */}
      <ResultsModal visible={raceFinished} results={raceResults} onDismiss={dismissResults} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
});
