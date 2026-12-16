import { create } from 'zustand';
import { api } from '../services/api';

/**
 * Courses (races) created by the logged-in user from a recorded track, plus
 * the friends' courses opened from their page (to race them).
 * Each course has creatorId / creatorName: the creator is the ghost.
 */
export const useCourseStore = create((set, get) => ({
  courses: [],
  friendCourses: [],
  loading: false,

  async loadCourses() {
    set({ loading: true });
    try {
      const { courses } = await api.getCourses();
      set({ courses, loading: false });
    } catch (error) {
      // Offline: keep the list we already have
      console.warn('[GeoRace] parcours indisponibles:', error.message);
      set({ loading: false });
    }
  },

  /** Saves a draft built by buildCourseDraft. Throws when the backend is unreachable. */
  async createCourse(name, draft) {
    const { course } = await api.postCourse({
      name,
      points: draft.points,
      checkpoints: draft.checkpoints.map(({ lat, lng, t }) => ({ lat, lng, t })),
      distanceM: draft.distanceM,
      durationMs: draft.durationMs,
    });
    set({ courses: [course, ...get().courses] });
    return course;
  },

  async deleteCourse(id) {
    await api.deleteCourse(id);
    set({ courses: get().courses.filter((c) => c.id !== id) });
  },

  /** Makes a friend's courses raceable (ghostMode 'course:<id>'). */
  addFriendCourses(courses) {
    const ids = new Set(courses.map((c) => c.id));
    set({ friendCourses: [...courses, ...get().friendCourses.filter((c) => !ids.has(c.id))] });
  },

  getCourse(id) {
    return get().courses.find((c) => c.id === id) || get().friendCourses.find((c) => c.id === id) || null;
  },
}));
