import { colors as C } from '../theme';
import React, { useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getLastKnownLocation } from '../services/location';
import {
  disableMockLocation,
  enableMockLocation,
  setMockPosition,
  setMockSpeedKmh,
  setMockStick,
} from '../services/mockLocation';
import { EPITECH_NANCY_ANCHOR } from '../data/prefab-ghosts';

const RADIUS = 50;
const KNOB = 44;
// Speed at full stick. 60 km/h is for racing only: above 43 km/h, points are
// dropped as GPS jumps when a recording becomes a course (services/course.js)
const SPEEDS_KMH = [6, 12, 20, 40, 60];
const DEFAULT_SPEED_IDX = 1;

/**
 * Dev-only joystick that drives a simulated GPS position (see mockLocation).
 * Can't be toggled during a run: the run's location watch is bound to the
 * source (real or simulated) that was active when it started.
 */
export default function DevJoystick({ enabled, isRunning, raceStart }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED_IDX);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_e, g) => {
        const dist = Math.hypot(g.dx, g.dy);
        const scale = dist > RADIUS ? RADIUS / dist : 1;
        const x = g.dx * scale;
        const y = g.dy * scale;
        setKnob({ x, y });
        // Screen y grows downwards, north is up
        setMockStick(x / RADIUS, -y / RADIUS);
      },
      onPanResponderRelease: () => {
        setKnob({ x: 0, y: 0 });
        setMockStick(0, 0);
      },
      onPanResponderTerminate: () => {
        setKnob({ x: 0, y: 0 });
        setMockStick(0, 0);
      },
    })
  ).current;

  const toggle = async () => {
    if (enabled) {
      disableMockLocation();
      return;
    }
    let start = null;
    try {
      const real = await getLastKnownLocation();
      if (real?.coords) start = { lat: real.coords.latitude, lng: real.coords.longitude };
    } catch {
      // no real position available: fall back below
    }
    enableMockLocation(start || raceStart || EPITECH_NANCY_ANCHOR);
  };

  const cycleSpeed = () => {
    const next = (speedIdx + 1) % SPEEDS_KMH.length;
    setSpeedIdx(next);
    setMockSpeedKmh(SPEEDS_KMH[next]);
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      {enabled ? (
        <>
          {raceStart && !isRunning ? (
            <TouchableOpacity style={styles.chip} onPress={() => setMockPosition(raceStart)}>
              <Text style={styles.chipText}>Aller au départ</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.chip} onPress={cycleSpeed}>
            <Text style={styles.chipText}>Vitesse {SPEEDS_KMH[speedIdx]} km/h</Text>
          </TouchableOpacity>
          <View style={styles.base} {...responder.panHandlers}>
            <View style={[styles.knob, { transform: [{ translateX: knob.x }, { translateY: knob.y }] }]} />
          </View>
        </>
      ) : null}
      <TouchableOpacity
        style={[styles.chip, enabled && styles.chipActive, isRunning && styles.chipDisabled]}
        onPress={toggle}
        disabled={isRunning}
      >
        <Text style={[styles.chipText, enabled && styles.chipTextActive]}>
          {enabled ? 'GPS simulé ON' : 'GPS simulé OFF'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 12,
    bottom: 16,
    alignItems: 'center',
    gap: 8,
  },
  base: {
    width: RADIUS * 2,
    height: RADIUS * 2,
    borderRadius: RADIUS,
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: C.accent,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 4,
  },
  chip: {
    backgroundColor: C.surface,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  chipActive: {
    backgroundColor: C.accent,
  },
  chipDisabled: {
    opacity: 0.5,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.text,
  },
  chipTextActive: {
    color: C.background,
  },
});
