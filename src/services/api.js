import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Base URL of the GeoRace backend (Express, port 3000).
 *
 * In dev the mobile app talks to a backend running on the machine that serves
 * the JS bundle:
 *  - Expo Go / dev build on a phone -> that machine's LAN IP, taken from the
 *    Metro host (e.g. "192.168.1.10:8081" -> http://192.168.1.10:3000)
 *  - Android emulator              -> http://10.0.2.2:3000 (emulator's "localhost" is the host)
 *  - iOS simulator / web           -> http://localhost:3000
 *
 * Override with the EXPO_PUBLIC_API_BASE_URL env var (production, tunnels...).
 */
function devApiBaseUrl() {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && host !== 'localhost' && host !== '127.0.0.1') return `http://${host}:3000`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';
}

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || (__DEV__ ? devApiBaseUrl() : 'http://localhost:3000');

if (__DEV__) console.log('[GeoRace] API:', API_BASE_URL);

let authToken = null;

/**
 * Call the backend and return the parsed JSON body.
 * Throws an error with `.status` and `.data` on non-2xx responses.
 */
async function request(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('GeoRace ne répond pas après 10 secondes. Vérifie ta connexion et réessaie.'));
      controller.abort();
    }, 10000);
  });
  async function send() {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : { text: await res.text() };
    if (!res.ok) {
      const error = new Error(data?.error || `Request failed (${res.status})`);
      error.status = res.status;
      error.data = data;
      throw error;
    }
    return data;
  }
  try {
    return await Promise.race([send(), timeout]);
  } catch (error) {
    if (error instanceof TypeError && !error.status) {
      throw new Error('Serveur GeoRace inaccessible. Vérifie ta connexion et réessaie.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function setAuthToken(token) {
  authToken = token || null;
}

export function clearAuthToken() {
  authToken = null;
}

export const api = {
  register: (body) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  me: () => request('/me'),
  postRun: (body) =>
    request('/runs', { method: 'POST', body: JSON.stringify(body) }),
  getRuns: () => request('/runs'),
  getRun: (id) => request(`/runs/${id}`),
  deleteRun: (id) => request(`/runs/${id}`, { method: 'DELETE' }),
  postCourse: (body) =>
    request('/courses', { method: 'POST', body: JSON.stringify(body) }),
  getCourses: () => request('/courses'),
  getCourse: (id) => request(`/courses/${id}`),
  getLeaderboards: () => request('/leaderboards'),
  getCourseLeaderboard: (id, scope = 'all') => request(`/courses/${id}/leaderboard?scope=${scope}`),
  deleteCourse: (id) => request(`/courses/${id}`, { method: 'DELETE' }),
  searchUsers: (q) => request(`/users/search?q=${encodeURIComponent(q)}`),
  getFriends: () => request('/friends'),
  getFriend: (userId) => request(`/friends/${userId}`),
  sendFriendRequest: (username) =>
    request('/friends/requests', { method: 'POST', body: JSON.stringify({ username }) }),
  acceptFriendRequest: (userId) =>
    request(`/friends/requests/${userId}/accept`, { method: 'POST' }),
  removeFriend: (userId) => request(`/friends/${userId}`, { method: 'DELETE' }),
  getNotifications: () => request('/notifications'),
  markNotificationsSeen: (until) =>
    request('/notifications/seen', { method: 'POST', body: JSON.stringify({ until }) }),
};

export default { api, setAuthToken, clearAuthToken };
