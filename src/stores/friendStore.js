import { create } from 'zustand';
import { api } from '../services/api';

const EMPTY = { friends: [], incoming: [], outgoing: [], results: [] };

/**
 * Friends of the logged-in user, the requests they received (incoming) and
 * sent (outgoing), and the last player search. Online only: nothing is cached.
 */
export const useFriendStore = create((set, get) => ({
  ...EMPTY,
  loading: false,
  searching: false,

  async loadFriends() {
    set({ loading: true });
    try {
      const { friends, incoming, outgoing } = await api.getFriends();
      set({ friends, incoming, outgoing, loading: false });
    } catch (error) {
      // Offline: keep the lists we already have
      console.warn('[GeoRace] amis indisponibles:', error.message);
      set({ loading: false });
    }
  },

  /** Player search by username prefix (2 characters minimum). */
  async search(q) {
    q = q.trim();
    if (q.length < 2) {
      set({ results: [], searching: false });
      return;
    }
    set({ searching: true });
    try {
      const { users } = await api.searchUsers(q);
      set({ results: users, searching: false });
    } catch (error) {
      console.warn('[GeoRace] recherche impossible:', error.message);
      set({ results: [], searching: false });
    }
  },

  /** Throws when the backend refuses (unknown player, already friends...) or is unreachable. */
  async sendRequest(username) {
    const { relation, user } = await api.sendFriendRequest(username);
    setRelation(set, get, user.id, relation);
    await get().loadFriends();
    return relation;
  },

  async accept(userId) {
    await api.acceptFriendRequest(userId);
    setRelation(set, get, userId, 'friend');
    await get().loadFriends();
  },

  /** Removes a friend, declines a received request or cancels a sent one. */
  async remove(userId) {
    await api.removeFriend(userId);
    setRelation(set, get, userId, 'none');
    set({
      friends: get().friends.filter((f) => f.id !== userId),
      incoming: get().incoming.filter((f) => f.id !== userId),
      outgoing: get().outgoing.filter((f) => f.id !== userId),
    });
  },

  /** Forget everything (logout / account switch). */
  reset() {
    set({ ...EMPTY, loading: false, searching: false });
  },
}));

// Keeps the search results in sync after an action on one of them.
function setRelation(set, get, userId, relation) {
  set({ results: get().results.map((u) => (u.id === userId ? { ...u, relation } : u)) });
}
