import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import CourseLeaderboardModal from '../components/CourseLeaderboardModal';
import { formatDuration } from '../utils/time';

/**
 * Classement tab: the courses the user can race (their own and their friends'),
 * with their rank on each. Tap a course to see its ranking.
 */
export default function LeaderboardScreen() {
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [openCourse, setOpenCourse] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getLeaderboards();
      setCourses(data.courses);
      setError(null);
    } catch (e) {
      // Offline: keep the list we already have
      setError(e.status ? e.message : 'Serveur injoignable, réessaie plus tard.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const renderCourse = ({ item }) => (
    <TouchableOpacity style={styles.row} onPress={() => setOpenCourse(item)}>
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
        <Text style={styles.subtitle}>
          par {item.creatorName} · {(item.distanceM / 1000).toFixed(2)} km · {item.players}{' '}
          {item.players > 1 ? 'joueurs' : 'joueur'}
        </Text>
      </View>
      {item.myRank ? (
        <View style={styles.myRank}>
          <Text style={styles.myRankValue}>#{item.myRank}</Text>
          <Text style={styles.myRankTime}>{formatDuration(item.myBestMs)}</Text>
        </View>
      ) : (
        <Text style={styles.notRaced}>Pas couru</Text>
      )}
      <Ionicons name="chevron-forward" size={20} color="#999" />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!courses && !error ? <ActivityIndicator style={styles.spinner} color="#111" /> : null}
      {courses ? (
        <FlatList
          data={courses}
          keyExtractor={(c) => c.id}
          renderItem={renderCourse}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListEmptyComponent={
            <Text style={styles.empty}>
              Aucun parcours. Crée-en un depuis l'écran Run, ou ajoute des amis pour courir les leurs.
            </Text>
          }
        />
      ) : null}

      <CourseLeaderboardModal
        course={openCourse}
        onClose={() => {
          setOpenCourse(null);
          load();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 10,
  },
  spinner: {
    marginVertical: 24,
  },
  error: {
    color: '#E74C3C',
    textAlign: 'center',
    marginTop: 16,
    paddingHorizontal: 20,
  },
  empty: {
    color: '#999',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F6F6F6',
    borderRadius: 12,
    padding: 14,
  },
  rowText: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  subtitle: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  myRank: {
    alignItems: 'flex-end',
  },
  myRankValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1DB954',
  },
  myRankTime: {
    fontSize: 12,
    color: '#666',
  },
  notRaced: {
    fontSize: 12,
    color: '#999',
  },
});
