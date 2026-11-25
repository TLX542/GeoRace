import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** Warning shown during a race when the runner is more than 20 m from the path. */
export default function OffRouteBanner({ offRoute }) {
  if (!offRoute?.current) return null;
  return (
    <View style={styles.container} pointerEvents="none">
      <Text style={styles.title}>Hors parcours · {Math.round(offRoute.distanceM)} m</Text>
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
    backgroundColor: 'rgba(192,57,43,0.95)',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  title: {
    color: '#FFFFFF',
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#FFFFFF',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
  },
});
