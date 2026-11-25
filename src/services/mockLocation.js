import { offsetLatLng } from '../utils/distance';

/**
 * Simulated GPS for testing in dev (driven by DevJoystick).
 *
 * While enabled, services/location.js returns this position instead of the
 * real one, so the whole app (run store, previews, start check) follows it.
 * Emits an expo-location-like object every TICK_MS, like a real watch.
 */
const TICK_MS = 500;
const BASE_SPEED_MPS = 3; // ~10.8 km/h at full stick, x speed multiplier

let enabled = false;
let position = null; // { lat, lng }
let stick = { x: 0, y: 0 }; // -1..1, y > 0 = north
let speedMultiplier = 1;
let timer = null;
const listeners = new Set();

function currentSpeedMps() {
  const magnitude = Math.min(1, Math.hypot(stick.x, stick.y));
  return magnitude * BASE_SPEED_MPS * speedMultiplier;
}

function toLocation() {
  return {
    coords: {
      latitude: position.lat,
      longitude: position.lng,
      accuracy: 5,
      altitude: 0,
      heading: 0,
      speed: currentSpeedMps(),
    },
    timestamp: Date.now(),
    mocked: true,
  };
}

function tick() {
  if (!position) return;
  const dist = BASE_SPEED_MPS * speedMultiplier * (TICK_MS / 1000);
  if (stick.x || stick.y) {
    position = offsetLatLng(position, stick.x * dist, stick.y * dist);
  }
  const location = toLocation();
  listeners.forEach((cb) => cb(location));
}

export function enableMockLocation(start) {
  position = { lat: start.lat, lng: start.lng };
  enabled = true;
  if (!timer) timer = setInterval(tick, TICK_MS);
  tick();
}

export function disableMockLocation() {
  enabled = false;
  stick = { x: 0, y: 0 };
  if (timer) clearInterval(timer);
  timer = null;
  listeners.forEach((cb) => cb(null));
}

export function isMockLocationEnabled() {
  return enabled;
}

export function getMockLocation() {
  return enabled && position ? toLocation() : null;
}

/** Teleports the simulated position (e.g. to the start of a race). */
export function setMockPosition(coord) {
  if (!enabled) return;
  position = { lat: coord.lat, lng: coord.lng };
  tick();
}

/** x/y in -1..1 (stick deflection), y > 0 moves north. */
export function setMockStick(x, y) {
  stick = { x, y };
}

export function setMockSpeedMultiplier(multiplier) {
  speedMultiplier = multiplier;
}

/** Subscribes to simulated positions; receives null when the mock is turned off. */
export function subscribeMockLocation(cb) {
  listeners.add(cb);
  return { remove: () => listeners.delete(cb) };
}
