import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatDuration, paceFrom } from '../utils/time';

export default function RunControls({
  isRunning,
  isPaused = false,
  distanceM,
  elapsedMs,
  onStart,
  onStop,
  onPause,
  onResume,
  onRecordCourse,
  onDropCheckpoint,
  recordingCourse = false,
  courseCheckpointCount = 0,
  starting = false,
  startCountdown = 0,
  bottomInset = 0,
}) {
  const countdownActive = starting || startCountdown > 0;

  return (
    <View style={[styles.container, { paddingBottom: 16 + bottomInset }]}>
      <View style={styles.stats}>
        <View style={styles.statBlock}>
          <Text style={styles.label}>Distance</Text>
          <Text style={styles.value}>{(distanceM / 1000).toFixed(2)} km</Text>
        </View>
        <View style={styles.statBlock}>
          <Text style={styles.label}>Temps</Text>
          <Text style={styles.value}>{formatDuration(elapsedMs)}</Text>
        </View>
        <View style={styles.statBlock}>
          <Text style={styles.label}>Allure</Text>
          <Text style={styles.value}>{paceFrom(distanceM, elapsedMs)} /km</Text>
        </View>
      </View>

      {recordingCourse && (isRunning || countdownActive) ? (
        <Text style={styles.recordingBanner}>
          {`● Création de parcours · ${courseCheckpointCount} checkpoint${courseCheckpointCount > 1 ? 's posés' : ' posé'}`}
        </Text>
      ) : null}

      {!isRunning ? (
        <>
          <TouchableOpacity
            style={[styles.button, styles.start, countdownActive && styles.disabled]}
            onPress={onStart}
            disabled={countdownActive}
          >
            <Text style={styles.buttonText}>{startCountdown > 0 ? `${startCountdown}` : 'Start'}</Text>
          </TouchableOpacity>
          {onRecordCourse && !countdownActive ? (
            <TouchableOpacity style={[styles.button, styles.secondary]} onPress={onRecordCourse}>
              <Text style={styles.secondaryText}>Créer un parcours</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : (
        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, isPaused ? styles.start : styles.pause]}
            onPress={isPaused ? onResume : onPause}
          >
            <Text style={styles.buttonText}>{isPaused ? 'Reprendre' : 'Pause'}</Text>
          </TouchableOpacity>
          {recordingCourse ? (
            <TouchableOpacity
              style={[styles.button, styles.rowButton, styles.checkpoint, isPaused && styles.disabled]}
              onPress={onDropCheckpoint}
              disabled={isPaused}
            >
              <Text style={styles.buttonText}>Checkpoint</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.button, styles.rowButton, styles.stop]} onPress={onStop}>
            <Text style={styles.buttonText}>{recordingCourse ? 'Terminer' : 'Stop'}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E6E6E6',
    backgroundColor: '#FFFFFF',
  },
  stats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statBlock: {
    alignItems: 'center',
    flex: 1,
  },
  label: {
    fontSize: 12,
    color: '#666',
  },
  value: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  button: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  rowButton: {
    flex: 1,
  },
  start: {
    backgroundColor: '#1DB954',
  },
  pause: {
    backgroundColor: '#F39C12',
  },
  checkpoint: {
    backgroundColor: '#8E44AD',
  },
  secondary: {
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#111',
  },
  secondaryText: {
    color: '#111',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  recordingBanner: {
    color: '#C0392B',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  stop: {
    backgroundColor: '#E74C3C',
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
});
