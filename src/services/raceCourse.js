import { Alert } from 'react-native';
import { useCourseStore } from '../stores/courseStore';
import { useRunStore } from '../stores/runStore';

/**
 * Selects a course (own or a friend's, with its track) as the next race and
 * refreshes the Run screen preview. The caller then navigates to the Run tab.
 * Returns false (and tells the user) while a race is in progress.
 */
export function selectCourseToRace(course) {
  const { isRunning, starting, setGhostMode, setRefreshPreview } = useRunStore.getState();
  if (isRunning || starting) {
    Alert.alert('Course en cours', 'Termine ta course avant d’en lancer une autre.');
    return false;
  }
  const courses = useCourseStore.getState();
  if (!courses.courses.some((c) => c.id === course.id)) courses.addFriendCourses([course]);
  setGhostMode(`course:${course.id}`);
  setRefreshPreview(true);
  return true;
}
