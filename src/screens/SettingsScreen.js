import { presetTitle } from '../components/CoursePicker';
import { colors as C } from '../theme';
import React, { useEffect, useState } from 'react';
import Onboarding from './Onboarding';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAuthStore } from '../stores/authStore';
import { useRunStore } from '../stores/runStore';
import { useCourseStore } from '../stores/courseStore';
import { PREFAB_GHOSTS } from '../data/prefab-ghosts';

export default function SettingsScreen() {
  const [intro, setIntro] = useState(false);
  const ghostMode = useRunStore((s) => s.ghostMode);
  const setGhostMode = useRunStore((s) => s.setGhostMode);
  const setRefreshPreview = useRunStore((s) => s.setRefreshPreview);
  const clearAllRuns = useRunStore((s) => s.clearAllRuns);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const courses = useCourseStore((s) => s.courses);
  const loadCourses = useCourseStore((s) => s.loadCourses);
  const deleteCourse = useCourseStore((s) => s.deleteCourse);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  const selectGhost = (mode) => {
    setGhostMode(mode);
    setRefreshPreview(true);
  };

  const handleDeleteCourse = (course) => {
    Alert.alert('Supprimer le parcours', `Supprimer « ${course.name} » ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteCourse(course.id);
            if (ghostMode === `course:${course.id}`) selectGhost(`prefab:${PREFAB_GHOSTS[0].id}`);
          } catch {
            Alert.alert('Parcours', 'Suppression impossible (backend injoignable ?).');
          }
        },
      },
    ]);
  };

  const handleClear = () => {
    Alert.alert('Supprimer les runs', 'Effacer tout l\'historique local ?', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => clearAllRuns() },
    ]);
  };

  const handleLogout = () => {
    Alert.alert('Déconnexion', 'Voulez-vous vous déconnecter ?', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Déconnecter', style: 'destructive', onPress: logout },
    ]);
  };

  if (intro) return <Onboarding onClose={() => setIntro(false)}/>;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <TouchableOpacity accessibilityRole="button" style={styles.choiceFull} onPress={() => setIntro(true)}>
        <Text style={{color:C.accent,fontWeight:'700'}}>Revoir la présentation de GeoRace</Text>
      </TouchableOpacity>

      {user && (
        <>
          <Text style={styles.section}>Compte</Text>
          <Text style={styles.accountText}>{user.username} ({user.email})</Text>
          <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
            <Text style={styles.logoutText}>Se déconnecter</Text>
          </TouchableOpacity>
        </>
      )}

      <Text style={styles.section}>Mes parcours</Text>
      <View style={styles.column}>
        {courses.length === 0 ? (
          <Text style={styles.empty}>
            Aucun parcours. Crée-en un avec « Créer un parcours » sur l'écran Course, ou depuis un run de l'historique (Profil).
          </Text>
        ) : null}
        {courses.map((course) => {
          const key = `course:${course.id}`;
          return (
            <TouchableOpacity
              key={course.id}
              style={[styles.choiceFull, ghostMode === key && styles.choiceActive]}
              onPress={() => selectGhost(key)}
              onLongPress={() => handleDeleteCourse(course)}
            >
              <Text style={styles.choiceText}>
                {course.name} ({(course.distanceM / 1000).toFixed(2)} km, {course.checkpoints.length} checkpoints)
              </Text>
            </TouchableOpacity>
          );
        })}
        {courses.length > 0 ? <Text style={styles.empty}>Appui long sur un parcours pour le supprimer.</Text> : null}
      </View>

      <Text style={styles.section}>Nancy · parcours prédéfinis</Text>
      <View style={styles.column}>
        {PREFAB_GHOSTS.map((ghost) => {
          const key = `prefab:${ghost.id}`;
          return (
            <TouchableOpacity
              key={ghost.id}
              style={[styles.choiceFull, ghostMode === key && styles.choiceActive]}
              onPress={() => {
                setGhostMode(key);
                setRefreshPreview(true);
              }}
            >
              <Text style={styles.choiceText}>{presetTitle(ghost)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {__DEV__ && (
        <>
          <Text style={styles.section}>Simulation GPS</Text>
          <TouchableOpacity
            style={[styles.choiceFull, ghostMode === 'dummy' && styles.choiceActive]}
            onPress={() => {
              setGhostMode('dummy');
              setRefreshPreview(true);
            }}
          >
            <Text style={styles.choiceText}>Parcours de test (départ ici)</Text>
          </TouchableOpacity>
        </>
      )}

      <Text style={styles.section}>Données locales</Text>
      <TouchableOpacity style={styles.clearButton} onPress={handleClear}>
        <Text style={styles.clearText}>Supprimer l'historique</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.background,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  empty: {
    color: C.secondary,
    fontSize: 12,
  },
  section: {
    marginTop: 16,
    marginBottom: 8,
    fontWeight: '600',
    color: C.text,
  },
  column: {
    gap: 10,
  },
  accountText: {
    fontSize: 15,
    color: C.text,
    marginBottom: 10,
    marginTop: 4,
  },
  logoutButton: {
    marginTop: 12,
    padding: 12,
    backgroundColor: C.dangerSurface,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.dangerText,
  },
  logoutText: {
    color: C.dangerText,
    fontWeight: '700',
  },
  choiceFull: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    padding: 12,
    borderRadius: 16,
    alignItems: 'center',
  },
  choiceActive: {
    borderColor: C.accent,
    backgroundColor: C.selected,
  },
  choiceText: {
    color: C.text,
    fontWeight: '600',
  },
  clearButton: {
    marginTop: 12,
    padding: 12,
    backgroundColor: C.dangerSurface,
    borderRadius: 16,
    alignItems: 'center',
  },
  clearText: {
    color: C.dangerText,
    fontWeight: '700',
  },
});
