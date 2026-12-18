import { colors as C } from '../theme';
import React, { useCallback } from 'react';
import { Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuthStore } from '../stores/authStore';
import { useRunStore } from '../stores/runStore';
import { formatFriendCode } from '../utils/friendCode';
import { formatDuration } from '../utils/time';

/**
 * Profile page: the signed-in user's account info, run stats and run history.
 * Links back to Settings (logout) via the tab bar.
 */
export default function ProfileScreen() {
  const user = useAuthStore((s) => s.user);
  const runs = useRunStore((s) => s.runs);
  const reloadRuns = useRunStore((s) => s.reloadRuns);
  const openCourseDraft = useRunStore((s) => s.openCourseDraft);

  const totalDistanceM = runs.reduce((sum, r) => sum + (r.distanceM || 0), 0);
  const totalRuns = runs.length;

  // Also sends the offline queue, like the old History tab did.
  useFocusEffect(
    useCallback(() => {
      reloadRuns();
    }, [reloadRuns])
  );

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

  const header = (
    <View style={styles.header}>
      <View style={styles.card}>
        <Text style={styles.title}>Mon compte</Text>
        {user ? (
          <>
            <Text style={styles.fieldLabel}>Nom d'utilisateur</Text>
            <Text style={styles.fieldValue}>{user.username}</Text>
            {user.friendCode ? (
              <>
                <Text style={styles.fieldLabel}>Code ami</Text>
                <Text style={styles.fieldValue} selectable>{formatFriendCode(user.friendCode)}</Text>
              </>
            ) : null}
            <Text style={styles.fieldLabel}>E-mail</Text>
            <Text style={styles.fieldValue}>{user.email}</Text>
            <Text style={styles.fieldLabel}>Membre depuis</Text>
            <Text style={styles.fieldValue}>
              {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
            </Text>
          </>
        ) : (
          <Text style={styles.fieldValue}>Non connecté</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Mes courses</Text>
        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{totalRuns}</Text>
            <Text style={styles.statLabel}>Courses</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>
              {(totalDistanceM / 1000).toFixed(2)} km
            </Text>
            <Text style={styles.statLabel}>Distance totale</Text>
          </View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Historique</Text>
    </View>
  );

  return (
    <FlatList
      style={styles.container}
      data={runs}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      ListHeaderComponent={header}
      ListEmptyComponent={<Text style={styles.empty}>Aucune course enregistrée pour l'instant.</Text>}
      renderItem={({ item }) => (
        <TouchableOpacity style={styles.runCard} activeOpacity={0.8} onPress={() => handlePress(item)}>
          <Text style={styles.runTitle}>Course du {new Date(item.startedAt).toLocaleString()}</Text>
          <Text style={styles.runMeta}>
            {(item.distanceM / 1000).toFixed(2)} km · {formatDuration(item.durationMs)}
          </Text>
          {item.pending ? <Text style={styles.pending}>En attente d'envoi</Text> : null}
        </TouchableOpacity>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  list: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 24,
  },
  header: {
    gap: 16,
    marginBottom: 10,
  },
  card: {
    backgroundColor: C.surface,
    borderRadius: 14,
    padding: 18,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: C.text,
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: C.text,
    marginTop: 4,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: C.secondary,
    marginTop: 12,
  },
  fieldValue: {
    fontSize: 17,
    color: C.text,
    marginTop: 4,
  },
  statRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
  },
  stat: {
    flex: 1,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  statValue: {
    fontVariant: ['tabular-nums'],
    fontSize: 20,
    fontWeight: '800',
    color: C.accent,
  },
  statLabel: {
    fontSize: 12,
    color: C.secondary,
    marginTop: 4,
    textAlign: 'center',
  },
  empty: {
    color: C.muted,
    fontSize: 14,
    marginTop: 10,
    textAlign: 'center',
  },
  runCard: {
    backgroundColor: C.surface,
    padding: 14,
    borderRadius: 16,
    marginBottom: 10,
  },
  runTitle: {
    color: C.text,
    fontWeight: '600',
    marginBottom: 4,
  },
  runMeta: {
    color: C.secondary,
  },
  pending: {
    color: C.warning,
    marginTop: 4,
    fontSize: 12,
  },
});
