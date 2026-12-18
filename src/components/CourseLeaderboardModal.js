import { colors as C } from '../theme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { selectCourseToRace } from '../services/raceCourse';
import { useCourseStore } from '../stores/courseStore';
import { formatDuration } from '../utils/time';

const MEDALS = ['🥇', '🥈', '🥉'];

/**
 * Ranking of a course (best valid race per player), everyone or friends only,
 * with a button to race it.
 *
 * Props: course ({id, name, creatorName, distanceM}) or null when closed, onClose.
 */
export default function CourseLeaderboardModal({ course, onClose }) {
  const navigation = useNavigation();
  const [scope, setScope] = useState('all');
  const [board, setBoard] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!course) return undefined;
    let cancelled = false;
    setBoard(null);
    setError(null);
    api
      .getCourseLeaderboard(course.id, scope)
      .then((data) => !cancelled && setBoard(data))
      .catch((e) => !cancelled && setError(e.status ? e.message : 'Serveur injoignable, réessaie plus tard.'));
    return () => {
      cancelled = true;
    };
  }, [course, scope]);

  const close = () => {
    setScope('all');
    onClose();
  };

  // The ranking has no track: take the course from "Mes parcours", or fetch it
  const raceIt = async () => {
    setStarting(true);
    try {
      const full = useCourseStore.getState().getCourse(course.id) || (await api.getCourse(course.id)).course;
      if (!selectCourseToRace(full)) return;
      close();
      navigation.navigate('Run');
    } catch (e) {
      Alert.alert('Classement', e.status ? e.message : 'Serveur injoignable, réessaie plus tard.');
    } finally {
      setStarting(false);
    }
  };

  const leaderMs = board?.entries[0]?.durationMs;
  const meOutsideTop = board?.me && !board.entries.some((e) => e.isMe);

  const renderEntry = (entry) => (
    <View key={entry.userId} style={[styles.row, entry.isMe && styles.rowMe]}>
      <Text style={styles.rank}>{MEDALS[entry.rank - 1] || entry.rank}</Text>
      <Text style={[styles.name, entry.isMe && styles.nameMe]} numberOfLines={1}>
        {entry.username}
        {entry.isMe ? ' (toi)' : ''}
      </Text>
      <View style={styles.times}>
        <Text style={styles.time}>{formatDuration(entry.durationMs)}</Text>
        {entry.rank > 1 ? <Text style={styles.gap}>+{formatDuration(entry.durationMs - leaderMs)}</Text> : null}
      </View>
    </View>
  );

  return (
    <Modal visible={!!course} animationType="slide" onRequestClose={close}>
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>🏆 {course?.name}</Text>
          <Text style={styles.subtitle}>
            Créé par {course?.creatorName} · {((course?.distanceM ?? 0) / 1000).toFixed(2)} km
          </Text>

          <View style={styles.tabs}>
            {[
              ['all', 'Tous'],
              ['friends', 'Amis'],
            ].map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.tab, scope === key && styles.tabActive]}
                onPress={() => setScope(key)}
              >
                <Text style={[styles.tabText, scope === key && styles.tabTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!board && !error ? <ActivityIndicator style={styles.spinner} color={C.accent} /> : null}
          {board && board.entries.length === 0 ? (
            <Text style={styles.empty}>
              {scope === 'friends'
                ? 'Ni toi ni tes amis n’avez encore fini ce parcours.'
                : 'Personne n’a encore fini ce parcours. Sois le premier !'}
            </Text>
          ) : null}
          {board?.entries.map(renderEntry)}
          {meOutsideTop ? (
            <>
              <Text style={styles.dots}>…</Text>
              {renderEntry(board.me)}
            </>
          ) : null}
          {board && board.entries.length > 0 ? (
            <Text style={styles.note}>
              Meilleur temps de chaque joueur. Les courses perdues ou non validées ne comptent pas.
            </Text>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.raceButton} onPress={raceIt} disabled={starting}>
            <Text style={styles.raceButtonText}>{starting ? '…' : 'Courir ce parcours'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.close} onPress={close}>
            <Text style={styles.closeText}>Fermer</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 48,
    paddingBottom: 16,
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: C.text,
  },
  subtitle: {
    fontSize: 13,
    color: C.secondary,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 3,
    marginVertical: 8,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: C.accent,
  },
  tabText: {
    fontWeight: '600',
    color: C.secondary,
  },
  tabTextActive: {
    color: C.background,
  },
  spinner: {
    marginVertical: 16,
  },
  error: {
    color: C.dangerText,
    textAlign: 'center',
  },
  empty: {
    color: C.muted,
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
  },
  rowMe: {
    backgroundColor: C.selected,
    borderWidth: 1,
    borderColor: C.accent,
  },
  rank: {
    width: 32,
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
    textAlign: 'center',
  },
  name: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: C.text,
  },
  nameMe: {
    color: C.accent,
  },
  times: {
    alignItems: 'flex-end',
  },
  time: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
  },
  gap: {
    fontSize: 12,
    color: C.dangerText,
  },
  dots: {
    textAlign: 'center',
    color: C.muted,
  },
  note: {
    fontSize: 12,
    color: C.muted,
    marginTop: 8,
  },
  footer: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 10,
  },
  raceButton: {
    height: 50,
    backgroundColor: C.accent,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  raceButtonText: {
    color: C.background,
    fontSize: 17,
    fontWeight: '700',
  },
  close: {
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '600',
    color: C.text,
  },
});
