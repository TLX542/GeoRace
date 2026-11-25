import { toRad } from '../utils/distance';

/**
 * Race rule: stay on the race path.
 *
 * During a race the runner must stay within OFF_ROUTE_DISTANCE_M of the
 * ghost's path (the whole path, not only the checkpoints). Beyond that a
 * warning is shown; the race is not validated when a single off-route stretch
 * is longer than MAX_OFF_ROUTE_STRETCH_M (shortcut) or when the total
 * off-route distance exceeds MAX_OFF_ROUTE_RATIO of the race. The thresholds
 * leave room for urban GPS drift (15-20 m).
 *
 * Client-side only for now: the server-side check belongs to the future anticheat.
 */
export const OFF_ROUTE_DISTANCE_M = 20;
export const MAX_OFF_ROUTE_STRETCH_M = 100;
export const MAX_OFF_ROUTE_RATIO = 0.15;

const EARTH_RADIUS_M = 6378137;

/** Distance (m) from p to segment [a, b], local flat projection (fine at this scale). */
function pointSegmentDistance(p, a, b) {
  const cosLat = Math.cos(toRad(p.lat));
  const ax = toRad(a.lng - p.lng) * cosLat * EARTH_RADIUS_M;
  const ay = toRad(a.lat - p.lat) * EARTH_RADIUS_M;
  const bx = toRad(b.lng - p.lng) * cosLat * EARTH_RADIUS_M;
  const by = toRad(b.lat - p.lat) * EARTH_RADIUS_M;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + k * dx, ay + k * dy);
}

/** Shortest distance (m) from p to the polyline `route`. */
export function distanceToRoute(route, p) {
  if (!route?.length || !p) return 0;
  if (route.length === 1) return pointSegmentDistance(p, route[0], route[0]);
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const d = pointSegmentDistance(p, route[i - 1], route[i]);
    if (d < best) best = d;
  }
  return best;
}

export const INITIAL_OFF_ROUTE = {
  current: false, // currently off route
  distanceM: 0, // current distance to the route
  stretchM: 0, // distance run in the current off-route stretch
  totalM: 0, // total distance run off route
  maxStretchM: 0, // longest off-route stretch
};

/**
 * Updates the off-route state with a new GPS point.
 *
 * @param {object} prev - previous state (INITIAL_OFF_ROUTE at race start)
 * @param {Array<{lat, lng}>} route - race path
 * @param {{lat, lng}} point - new position
 * @param {number} deltaM - distance run since the previous point
 */
export function updateOffRoute(prev, route, point, deltaM) {
  const distanceM = distanceToRoute(route, point);
  if (distanceM <= OFF_ROUTE_DISTANCE_M) {
    return { ...prev, current: false, distanceM, stretchM: 0 };
  }
  const stretchM = (prev.current ? prev.stretchM : 0) + deltaM;
  return {
    current: true,
    distanceM,
    stretchM,
    totalM: prev.totalM + deltaM,
    maxStretchM: Math.max(prev.maxStretchM, stretchM),
  };
}

/** Summary stored in raceResults.offRoute. */
export function offRouteSummary(state, raceDistanceM) {
  const totalM = Math.round(state.totalM);
  const maxStretchM = Math.round(state.maxStretchM);
  const valid = maxStretchM <= MAX_OFF_ROUTE_STRETCH_M && totalM <= MAX_OFF_ROUTE_RATIO * raceDistanceM;
  return { totalM, maxStretchM, valid };
}
