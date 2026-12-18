import { colors as C } from '../theme';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { lostCountdownMs } from '../services/offRoute';

/**
 * Warning shown during a race when the runner leaves the path:
 *  - more than 20 m: the race may not be validated
 *  - more than 30 m: countdown, the race is lost when it reaches 0
 */
export default function OffRouteBanner({ offRoute, elapsedMs }) {
  if (!offRoute?.current) return null;
  const countdownMs = lostCountdownMs(offRoute, elapsedMs);
  const distance = Math.round(offRoute.distanceM);

  if (countdownMs != null) {
    return (
      <View style={[styles.container, styles.danger]} pointerEvents="none">
        <Text style={styles.title}>Hors parcours · {distance} m</Text>
        <Text style={styles.countdown}>{Math.max(1, Math.ceil(countdownMs / 1000))}</Text>
        <Text style={styles.subtitle}>Reviens sur le tracé ou la course est perdue</Text>
      </View>
    );
  }

  return (
    <View style={styles.container} pointerEvents="none">
      <Text style={styles.title}>Hors parcours · {distance} m</Text>
      <Text style={styles.subtitle}>Reviens sur le tracé (20 m max) sinon la course ne sera pas validée</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 120,
    alignSelf: 'center',
    maxWidth: '90%',
    backgroundColor: C.background,
    borderWidth: 2,
    borderColor: C.warning,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 16,
    alignItems: 'center',
  },
  danger: {
    backgroundColor: C.dangerSurface,
    borderColor: C.error,
  },
  title: {
    color: C.text,
    fontWeight: '700',
    textAlign: 'center',
  },
  countdown: {
    color: C.text,
    fontSize: 40,
    fontWeight: '800',
    lineHeight: 46,
  },
  subtitle: {
    color: C.text,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
  },
});
