import { colors as C } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { formatDuration, paceFrom } from '../utils/time';

export default function RunControls({
  courseName,
  reference,
  sourceLabel,
  onChoose,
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

  const preview = !isRunning && !countdownActive;
  const distance = preview ? reference?.distanceM : distanceM;
  const duration = preview ? reference?.durationMs : elapsedMs;
  const metrics = [
    ['Distance', distance != null ? (distance / 1000).toFixed(2).replace('.', ',') : '—', 'km'],
    [preview ? 'Temps cible' : 'Temps', duration != null ? formatDuration(duration) : '—', ''],
    ['Allure', paceFrom(distance, duration), '/km'],
  ];

  return (
    <View style={[styles.container, { paddingBottom: 4 + bottomInset }]}>
      {preview && (
        <TouchableOpacity style={styles.route} onPress={onChoose} accessibilityRole="button"
          accessibilityLabel={'Changer de parcours. ' + courseName}>
          <View style={styles.routeIcon}>
            <Ionicons name="flag" size={20} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>{sourceLabel}</Text>
            <Text style={styles.routeName} numberOfLines={1}>{courseName}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={C.secondary} />
        </TouchableOpacity>
      )}
      <View style={styles.stats}>
        {metrics.map(([label, value, unit], index) => (
          <View key={label} style={[styles.statBlock, index > 0 && styles.separator]}>
            <Text style={styles.label}>{label}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.value}>
              {value}<Text style={styles.unit}>{unit ? ' ' + unit : ''}</Text>
            </Text>
          </View>
        ))}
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
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>{startCountdown > 0 ? `${startCountdown}` : starting ? 'Préparation…' : 'Lancer la course'}</Text>
          </TouchableOpacity>
          {onRecordCourse && !countdownActive ? (
            <TouchableOpacity style={[styles.button, styles.secondary]} onPress={onRecordCourse}>
              <Text style={styles.secondaryText}>＋  Créer un parcours</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : (
        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.button, styles.rowButton, isPaused ? styles.start : styles.pause]}
            onPress={isPaused ? onResume : onPause}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>{isPaused ? 'Reprendre' : 'Pause'}</Text>
          </TouchableOpacity>
          {recordingCourse ? (
            <TouchableOpacity
              style={[styles.button, styles.rowButton, styles.checkpoint, isPaused && styles.disabled]}
              onPress={onDropCheckpoint}
              disabled={isPaused}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>Checkpoint</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.button, styles.rowButton, styles.stop]} onPress={onStop}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.buttonText}>{recordingCourse ? 'Terminer' : 'Stop'}</Text>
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
    borderTopColor: C.border,
    backgroundColor: C.background,
  },
  route: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  routeIcon: { width: 42, height: 42, backgroundColor: C.selected, borderRadius: 14,
    justifyContent: 'center', alignItems: 'center' },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4, color: C.accent },
  routeName: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, color: C.text, marginTop: 2 },
  unit: { fontSize: 12, fontWeight: '500', color: C.secondary },
  separator: { borderLeftWidth: 1, borderLeftColor: C.border },
  stats: {
    backgroundColor: C.surface,
    paddingVertical: 12,
    borderRadius: 18,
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
    color: C.secondary,
  },
  value: {
    fontSize: 21,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    color: C.text,
  },
  button: {
    borderRadius: 26,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  rowButton: {
    flex: 1,
  },
  start: {
    backgroundColor: C.accent,
  },
  pause: {
    backgroundColor: C.warning,
  },
  checkpoint: {
    backgroundColor: C.accent,
  },
  secondary: {
    marginTop: 4,
    minHeight: 44,
    paddingVertical: 8,
    backgroundColor: C.background,
  },
  secondaryText: {
    color: C.accent,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  recordingBanner: {
    color: C.accent,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  stop: {
    backgroundColor: C.error,
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: C.background,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
});
