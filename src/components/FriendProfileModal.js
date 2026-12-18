import { colors as C } from '../theme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../services/api';
import { selectCourseToRace } from '../services/raceCourse';
import { formatDuration } from '../utils/time';

/**
 * A friend's page, opened from the Amis tab: stats, the courses they created
 * (race them = race their ghost) and their latest runs.
 *
 * Props: friend ({id, username, since}) or null when closed, onClose.
 */
export default function FriendProfileModal({ friend, onClose }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!friend) return undefined;
    let cancelled = false;
    setProfile(null);
    setError(null);
    api
      .getFriend(friend.id)
      .then((data) => !cancelled && setProfile(data))
      .catch((e) => !cancelled && setError(e.status ? e.message : 'Serveur injoignable, réessaie plus tard.'));
    return () => {
      cancelled = true;
    };
  }, [friend]);

  const raceCourse = (course) => {
    if (!selectCourseToRace(course)) return;
    onClose();
    navigation.navigate('Run');
  };

  return (
    <Modal visible={!!friend} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Always visible: the page can be long (20 runs) */}
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity style={styles.back} onPress={onClose} hitSlop={12}>
            <Ionicons name="chevron-back" size={26} color={C.accent} />
            <Text style={styles.backText}>Amis</Text>
          </TouchableOpacity>
        </View>
        <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
          <View style={styles.header}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{friend?.username.charAt(0).toUpperCase()}</Text>
            </View>
            <Text style={styles.name}>{friend?.username}</Text>
            {friend?.since ? (
              <Text style={styles.subtitle}>Amis depuis le {new Date(friend.since).toLocaleDateString()}</Text>
            ) : null}
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!profile && !error ? <ActivityIndicator style={styles.spinner} color={C.accent} /> : null}

          {profile ? (
            <>
              <View style={styles.statRow}>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{profile.stats.runs}</Text>
                  <Text style={styles.statLabel}>Courses</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{(profile.stats.distanceM / 1000).toFixed(2)} km</Text>
                  <Text style={styles.statLabel}>Distance totale</Text>
                </View>
              </View>

              <Text style={styles.section}>Ses parcours</Text>
              {profile.courses.length === 0 ? <Text style={styles.empty}>Aucun parcours créé.</Text> : null}
              {profile.courses.map((course) => (
                <View key={course.id} style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{course.name}</Text>
                    <Text style={styles.rowSubtitle}>
                      {(course.distanceM / 1000).toFixed(2)} km · son temps {formatDuration(course.durationMs)}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.button} onPress={() => raceCourse(course)}>
                    <Text style={styles.buttonText}>Affronter</Text>
                  </TouchableOpacity>
                </View>
              ))}

              <Text style={styles.section}>Ses dernières courses</Text>
              {profile.runs.length === 0 ? <Text style={styles.empty}>Aucune course.</Text> : null}
              {profile.runs.map((run) => (
                <View key={run.id} style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{run.courseName || 'Course libre'}</Text>
                    <Text style={styles.rowSubtitle}>
                      {new Date(run.startedAt).toLocaleDateString()} · {formatDuration(run.durationMs)} ·{' '}
                      {(run.distanceM / 1000).toFixed(2)} km
                    </Text>
                  </View>
                </View>
              ))}
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  topBar: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    backgroundColor: C.background,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: C.text,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 10,
  },
  header: {
    alignItems: 'center',
    marginBottom: 8,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: C.background,
    fontWeight: '800',
    fontSize: 32,
  },
  name: {
    fontSize: 24,
    fontWeight: '800',
    color: C.text,
    marginTop: 10,
  },
  subtitle: {
    fontSize: 13,
    color: C.secondary,
    marginTop: 4,
  },
  spinner: {
    marginVertical: 16,
  },
  error: {
    color: C.dangerText,
    textAlign: 'center',
  },
  statRow: {
    flexDirection: 'row',
    gap: 12,
  },
  stat: {
    flex: 1,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: C.accent,
  },
  statLabel: {
    fontSize: 12,
    color: C.secondary,
    marginTop: 4,
  },
  section: {
    marginTop: 16,
    fontWeight: '600',
    color: C.text,
  },
  empty: {
    color: C.muted,
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 16,
    padding: 12,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: C.text,
  },
  rowSubtitle: {
    fontSize: 12,
    color: C.secondary,
    marginTop: 2,
  },
  button: {
    backgroundColor: C.accent,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonText: {
    color: C.background,
    fontWeight: '700',
    fontSize: 13,
  },
});
