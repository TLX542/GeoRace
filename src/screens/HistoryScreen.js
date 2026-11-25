import React, { useCallback } from 'react';
import { Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useRunStore } from '../stores/runStore';
import { formatDuration } from '../utils/time';

export default function HistoryScreen() {
  const runs = useRunStore((s) => s.runs);
  const reloadRuns = useRunStore((s) => s.reloadRuns);
  const openCourseDraft = useRunStore((s) => s.openCourseDraft);

  const handlePress = (run) => {
    if (!run.points || run.points.length < 2) {
      Alert.alert('Run', "Ce run n'a pas assez de points GPS pour en faire un parcours.");
      return;
    }
    Alert.alert('Run', 'Créer un parcours à partir de ce run ?', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Créer un parcours', onPress: () => openCourseDraft(run) },
    ]);
  };

  useFocusEffect(
    useCallback(() => {
      reloadRuns();
    }, [reloadRuns])
  );

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Historique</Text>
      <FlatList
        data={runs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={styles.empty}>Aucun run enregistré.</Text>}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} activeOpacity={0.8} onPress={() => handlePress(item)}>
            <Text style={styles.cardTitle}>Run {new Date(item.startedAt).toLocaleString()}</Text>
            <Text style={styles.cardMeta}>{(item.distanceM / 1000).toFixed(2)} km</Text>
            <Text style={styles.cardMeta}>{formatDuration(item.durationMs)}</Text>
            {item.pending ? <Text style={styles.pending}>En attente d'envoi</Text> : null}
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 12,
  },
  list: {
    paddingBottom: 24,
  },
  empty: {
    color: '#666',
    marginTop: 12,
  },
  card: {
    backgroundColor: '#F6F6F6',
    padding: 14,
    borderRadius: 10,
    marginBottom: 10,
  },
  cardTitle: {
    fontWeight: '600',
    marginBottom: 4,
  },
  cardMeta: {
    color: '#444',
  },
  pending: {
    color: '#B26A00',
    marginTop: 4,
    fontSize: 12,
  },
});
