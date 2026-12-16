import { distanceMeters } from '../utils/distance';

// routing.openstreetmap.de/routed-foot runs a pedestrian OSRM extract -
// unlike the router.project-osrm.org demo which only supports car routing.
const OSRM_FOOT_BASE = 'https://routing.openstreetmap.de/routed-foot';
const REQUEST_TIMEOUT_MS = 8000;

/**
 * Fetches a pedestrian road-following route between waypoints using the
 * OSRM foot-routing server (no API key required).
 *
 * Returns an array of {lat, lng} points snapped to actual roads,
 * or null if the network request fails or times out.
 *
 * @param {Array<{lat: number, lng: number}>} waypoints - ordered list of waypoints
 * @returns {Promise<Array<{lat: number, lng: number}>|null>}
 */
export async function fetchRoutePoints(waypoints) {
  if (!waypoints || waypoints.length < 2) return null;

  const coords = waypoints.map((wp) => `${wp.lng},${wp.lat}`).join(';');
  const url = `${OSRM_FOOT_BASE}/route/v1/foot/${coords}?overview=full&geometries=geojson`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return null;

    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.[0]?.geometry?.coordinates) return null;

    // GeoJSON coordinates are [lng, lat] - convert to {lat, lng}
    return data.routes[0].geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
  } catch {
    return null;
  }
}

// routing.openstreetmap.de accepts at most 10 coordinates per match request
// ("TooBig" above) and one request at a time (429 otherwise), so the track is
// sent as 1 point every MATCH_SPACING_M, 10 at a time, sequentially, and the
// street geometry returned by OSRM replaces it (~6 requests per km).
const MATCH_MAX_COORDS = 10;
const MATCH_SPACING_M = 20;
const MATCH_RETRIES = 3;
// Server down / unreachable: give up after this many failed chunks in a row
const MATCH_MAX_CONSECUTIVE_FAILURES = 3;
const MATCH_RETRY_DELAY_MS = 1000;
// GPS point -> path snapping radius (m)
const MATCH_RADIUS_METERS = 25;
// Below this OSRM confidence a chunk is kept as recorded (walker probably off-map)
const MIN_MATCH_CONFIDENCE = 0.3;

/** Street geometry [{lat, lng}] matching `points`, or null (failure / low confidence). */
async function matchChunk(points, attempt = 0) {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const radiuses = points.map(() => MATCH_RADIUS_METERS).join(';');
  const url = `${OSRM_FOOT_BASE}/match/v1/foot/${coords}?overview=full&geometries=geojson&gaps=ignore&radiuses=${radiuses}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (res.status === 429 && attempt < MATCH_RETRIES) {
      clearTimeout(timeoutId);
      await new Promise((resolve) => setTimeout(resolve, MATCH_RETRY_DELAY_MS * (attempt + 1)));
      return matchChunk(points, attempt + 1);
    }
    if (!res.ok) return null;
    const data = await res.json();
    if (data.code !== 'Ok' || !data.matchings?.length) return null;
    if (data.matchings.some((m) => (m.confidence ?? 0) < MIN_MATCH_CONFIDENCE)) return null;
    const geometry = data.matchings.flatMap((m) => m.geometry?.coordinates || []);
    if (geometry.length < 2) return null;
    return geometry.map(([lng, lat]) => ({ lat, lng }));
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Gives each geometry vertex a time, linearly by distance between tStart and tEnd. */
function timeAlong(geometry, tStart, tEnd) {
  const cum = [0];
  for (let i = 1; i < geometry.length; i++) cum.push(cum[i - 1] + distanceMeters(geometry[i - 1], geometry[i]));
  const total = cum[cum.length - 1] || 1;
  return geometry.map((p, i) => ({ lat: p.lat, lng: p.lng, t: Math.round(tStart + ((tEnd - tStart) * cum[i]) / total) }));
}

/**
 * Snaps a recorded GPS track onto the pedestrian paths (OSRM map matching),
 * so a course follows the streets instead of cutting through buildings
 * because of GPS drift.
 *
 * Returns a new track [{lat, lng, t}] (t interpolated along the streets) and
 * how many chunks were matched; chunks that can't be matched keep the
 * recorded points. Returns null when nothing could be matched (offline...).
 *
 * @param {Array<{lat: number, lng: number, t: number}>} points - cleaned track
 * @returns {Promise<{points: Array, snappedCount: number}|null>}
 */
export async function matchTrace(points) {
  if (!points || points.length < 2) return null;

  // Sparse track sent to the matcher (first and last points always kept)
  const sparse = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (distanceMeters(sparse[sparse.length - 1], points[i]) >= MATCH_SPACING_M) sparse.push(points[i]);
  }
  sparse.push(points[points.length - 1]);

  // Consecutive chunks share one point so the street geometry stays continuous
  const chunks = [];
  for (let start = 0; start < sparse.length - 1; start += MATCH_MAX_COORDS - 1) {
    chunks.push(sparse.slice(start, start + MATCH_MAX_COORDS));
  }

  const matched = [];
  let failures = 0;
  for (const chunk of chunks) {
    const result = failures < MATCH_MAX_CONSECUTIVE_FAILURES ? await matchChunk(chunk) : null;
    failures = result ? 0 : failures + 1;
    matched.push(result);
  }

  const snappedCount = matched.filter(Boolean).length;
  if (!snappedCount) return null;

  const out = [];
  chunks.forEach((chunk, idx) => {
    const tStart = chunk[0].t;
    const tEnd = chunk[chunk.length - 1].t;
    const part = matched[idx]
      ? timeAlong(matched[idx], tStart, tEnd)
      : points.filter((p) => p.t >= tStart && p.t <= tEnd).map(({ lat, lng, t }) => ({ lat, lng, t }));
    // Drop the point shared with the previous chunk
    out.push(...(out.length ? part.slice(1) : part));
  });
  return { points: out, snappedCount };
}
