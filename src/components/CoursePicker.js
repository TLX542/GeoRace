import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors as C } from '../theme';
import { PREFAB_GHOSTS } from '../data/prefab-ghosts';
import { formatDuration } from '../utils/time';

export function presetTitle(preset) {
  return preset.id === 'dummy-nancy' ? 'Nancy · Boucle de test' : preset.name;
}

export default function CoursePicker({ visible, onClose, onSelect, current, courses, friends }) {
  const courseOption = c => ({
    id: 'course:' + c.id,
    title: c.name,
    detail: [c.creatorName, (c.distanceM / 1000).toFixed(2) + ' km',
      c.durationMs ? formatDuration(c.durationMs) : null].filter(Boolean).join(' · '),
  });
  const groups = [
    ['Mes parcours', courses.map(courseOption)],
    ['Défis entre amis', friends.map(courseOption)],
    ['Parcours prédéfinis', PREFAB_GHOSTS.map(p => ({
      id: 'prefab:' + p.id, title: presetTitle(p), detail: 'Nancy · Ghost d’entraînement',
    }))],
    ['Simulation', __DEV__ ? [{ id: 'dummy', title: 'Départ ici', detail: 'Test depuis ta position GPS' }] : []],
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fermer" />
        <SafeAreaView style={styles.sheet} edges={['bottom']}>
          <View style={styles.heading}>
            <Text style={styles.title}>Choisir un parcours</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={10}>
              <Ionicons name="close-circle" size={30} color={C.secondary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.list}>
            {groups.map(([name, options]) => options.length > 0 && (
              <View key={name}>
                <Text style={styles.section}>{name}</Text>
                {options.map(option => {
                  const active = option.id === current;
                  return (
                    <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: active }}
                      onPress={() => onSelect(option.id)}
                      style={({ pressed }) => [styles.row, (active || pressed) && styles.active]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.name}>{option.title}</Text>
                        <Text style={styles.detail}>{option.detail}</Text>
                      </View>
                      <Ionicons name={active ? 'checkmark-circle' : 'chevron-forward'} size={22}
                        color={active ? C.accent : C.secondary} />
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.64)' },
  sheet: { maxHeight: '85%', backgroundColor: C.background, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, borderColor: C.border, borderWidth: 1 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 20 },
  title: { flex: 1, fontSize: 23, letterSpacing: -0.6, fontWeight: '800', color: C.text },
  section: { fontWeight: '700', fontSize: 13, marginBottom: 10, color: C.accent },
  list: { gap: 16, paddingBottom: 24 },
  row: { padding: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.surface, borderRadius: 16, borderColor: C.border, borderWidth: 1 },
  active: { backgroundColor: C.selected, borderColor: C.accent },
  name: { color: C.text, fontSize: 16, fontWeight: '700' },
  detail: { marginTop: 4, color: C.secondary, fontSize: 13 },
});
