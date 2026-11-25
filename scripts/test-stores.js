// Harness: loads the real runStore.js, storage.js, authStore.js and the dev
// simulated GPS (mockLocation.js + location.js) with mocked RN/Expo deps.
// Usage: npm run test:stores   (no app, phone or backend needed)
const path = require('path');
const Module = require('module');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const babel = require(path.join(ROOT, 'node_modules/@babel/core'));
const SRC = path.join(ROOT, 'src');

// ---- mocks ----
const mem = new Map();
const AsyncStorage = {
  getItem: async (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: async (k, v) => void mem.set(k, v),
  removeItem: async (k) => void mem.delete(k),
};
const server = { up: true, runs: [], posts: 0 };
function netErr() { const e = new Error('Network request failed'); return e; }
const api = {
  postRun: async (body) => {
    if (!server.up) throw netErr();
    server.posts++;
    assert(!('userId' in body), 'userId must not be sent to the server');
    if (!server.runs.some((r) => r.clientId === body.clientId)) server.runs.push({ ...body, id: 'srv-' + body.clientId });
    return { run: body };
  },
  getRuns: async () => { if (!server.up) throw netErr(); return { runs: [...server.runs] }; },
  login: async () => { if (!server.up) throw netErr(); return { user: { id: 'user-A', username: 'a' }, token: 'tok-A' }; },
  register: async () => { if (!server.up) throw netErr(); return { user: { id: 'user-A', username: 'a' }, token: 'tok-A' }; },
  me: async () => {
    if (!server.up) throw netErr();
    if (server.rejectToken) { const e = new Error('Invalid authentication token'); e.status = 401; throw e; }
    return { user: { id: 'user-A', username: 'a-renamed' } };
  },
};
let apiToken = null;
let user = { id: 'user-A' };
const mocks = {
  '@react-native-async-storage/async-storage': { __esModule: true, default: AsyncStorage },
  'expo-location': {
    requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
    hasServicesEnabledAsync: async () => false,
    watchPositionAsync: async () => { throw new Error('real GPS must not be used while mocked'); },
    getCurrentPositionAsync: async () => ({ coords: { latitude: 0, longitude: 0 }, real: true }),
    getLastKnownPositionAsync: async () => ({ coords: { latitude: 0, longitude: 0 }, real: true }),
    Accuracy: { BestForNavigation: 6 },
  },
  [path.join(SRC, 'services/api')]: {
    api,
    setAuthToken: (t) => { apiToken = t || null; },
    clearAuthToken: () => { apiToken = null; },
  },
  [path.join(SRC, 'stores/authStore')]: { useAuthStore: { getState: () => ({ user }) } },
  [path.join(SRC, 'services/location')]: {
    ensureLocationPermissions: async () => true,
    startLocationWatch: async () => ({ remove() {} }),
    getLastKnownLocation: async () => null,
  },
  [path.join(SRC, 'services/ghost')]: {},
  [path.join(SRC, 'data/prefab-ghosts')]: { PREFAB_GHOSTS: [] },
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...rest) {
  if (mocks[req]) return req;
  if (req.startsWith('.') && parent?.filename) {
    const abs = path.resolve(path.dirname(parent.filename), req);
    if (mocks[abs]) return abs;
  }
  return origResolve.call(this, req, parent, ...rest);
};
const origLoad = Module._load;
Module._load = function (req, parent, ...rest) {
  const resolved = Module._resolveFilename(req, parent);
  if (mocks[resolved]) return mocks[resolved];
  return origLoad.call(this, req, parent, ...rest);
};
require.extensions['.js'] = function (mod, filename) {
  const code = require('fs').readFileSync(filename, 'utf8');
  if (!filename.startsWith(SRC)) return mod._compile(code, filename);
  const out = babel.transformSync(code, {
    filename, babelrc: false, configFile: false,
    plugins: [require.resolve(path.join(ROOT, 'node_modules/@babel/plugin-transform-modules-commonjs'))],
  });
  mod._compile(out.code, filename);
};
console.warn = () => {};

const { useRunStore } = require(path.join(SRC, 'stores/runStore.js'));
const store = useRunStore;
const pendingRaw = () => JSON.parse(mem.get('georace:runs') || '[]');

// Simulates a run that was started and is in progress.
function fakeRunning(extra = {}) {
  store.setState({
    isRunning: true, isPaused: false, clientId: require(path.join(SRC, 'utils/id.js')).uuidv4(),
    startTime: Date.now() - 60000, elapsedMs: 60000, distanceM: 250, pausedMs: 0,
    points: [{ lat: 1, lng: 1, t: 0 }, { lat: 1.001, lng: 1, t: 60000 }], checkpoints: [], ...extra,
  });
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('bug 1: stopRun saves and reloads without throwing', async () => {
  fakeRunning();
  const run = await store.getState().stopRun();
  assert.equal(server.runs.length, 1);
  assert.equal(store.getState().isRunning, false);
  assert.equal(store.getState().runs.length, 1);
  assert.equal(run.clientId, server.runs[0].clientId);
});

test('offline: run is queued with userId, shown as pending', async () => {
  server.up = false;
  fakeRunning();
  await store.getState().stopRun();
  assert.equal(pendingRaw().length, 1);
  assert.equal(pendingRaw()[0].userId, 'user-A');
  const { runs } = store.getState();
  assert.equal(runs.length, 1);
  assert.equal(runs[0].pending, true);
});

test('back online: queue is uploaded once, no duplicate on retry', async () => {
  server.up = true;
  await store.getState().reloadRuns();
  assert.equal(pendingRaw().length, 0);
  assert.equal(server.runs.length, 2);
  assert(store.getState().runs.every((r) => !r.pending));
});

test('legacy local run without clientId/userId gets uploaded', async () => {
  mem.set('georace:runs', JSON.stringify([{ id: '123', startedAt: 1, durationMs: 1, distanceM: 1, points: [] }]));
  await store.getState().reloadRuns();
  assert.equal(pendingRaw().length, 0);
  assert.equal(server.runs.length, 3);
});

test('bug 3: another account never uploads or sees user A pending runs', async () => {
  server.up = false;
  fakeRunning();
  await store.getState().stopRun(); // queued for user-A
  server.up = true;
  user = { id: 'user-B' };
  await store.getState().reloadRuns();
  assert.equal(server.runs.length, 3, 'user B must not upload A run');
  assert.equal(pendingRaw().length, 1, 'A run stays queued');
  assert(!store.getState().runs.some((r) => r.pending), 'B must not see A pending run');
  await store.getState().clearAllRuns();
  assert.equal(pendingRaw().length, 1, "clearAllRuns as B keeps A's run");
  user = { id: 'user-A' };
  await store.getState().reloadRuns();
  assert.equal(pendingRaw().length, 0);
  assert.equal(server.runs.length, 4);
});

test('400 from server drops the run instead of blocking the queue', async () => {
  const orig = api.postRun;
  let calls = 0;
  api.postRun = async (b) => { calls++; if (b.clientId === 'bad') { const e = new Error('bad'); e.status = 400; throw e; } return orig(b); };
  mem.set('georace:runs', JSON.stringify([
    { clientId: 'bad', userId: 'user-A', startedAt: 2 },
    { clientId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', userId: 'user-A', startedAt: 1, durationMs: 1, distanceM: 1, points: [] },
  ]));
  await store.getState().reloadRuns();
  api.postRun = orig;
  assert.equal(calls, 2);
  assert.equal(pendingRaw().length, 0);
});

test('crash: snapshot on pause, offered on relaunch to same user only', async () => {
  fakeRunning();
  await store.getState().pauseRun();
  await new Promise((r) => setTimeout(r, 10));
  const snap = JSON.parse(mem.get('georace:activeRun'));
  assert.equal(snap.userId, 'user-A');
  assert.equal(snap.points.length, 2);
  // "relaunch": fresh state
  store.setState({ isRunning: false, isPaused: false, recoverableRun: null, timerId: null });
  user = { id: 'user-B' };
  await store.getState().init();
  assert.equal(store.getState().recoverableRun, null, 'not offered to another user');
  user = { id: 'user-A' };
  await store.getState().init();
  assert(store.getState().recoverableRun, 'offered to owner');
});

test('crash: "Enregistrer" uploads the snapshot and clears it', async () => {
  const before = server.runs.length;
  await store.getState().saveRecoveredRun();
  assert.equal(server.runs.length, before + 1);
  assert(!mem.has('georace:activeRun'));
});

test('crash: "Reprendre" restores the run and counts downtime as pause', async () => {
  fakeRunning();
  await store.getState().pauseRun();
  await new Promise((r) => setTimeout(r, 10));
  const snap = JSON.parse(mem.get('georace:activeRun'));
  store.setState({ isRunning: false, isPaused: false, points: [], distanceM: 0, recoverableRun: null });
  await store.getState().init();
  const res = await store.getState().resumeRecoveredRun();
  const s = store.getState();
  assert.equal(res.ok, true);
  assert.equal(s.isRunning, true);
  assert.equal(s.isPaused, false);
  assert.equal(s.clientId, snap.clientId);
  assert.equal(s.points.length, 2);
  assert.equal(s.distanceM, 250);
  assert(s.pausedMs >= 0 && s.skipNextDistance === true);
  clearInterval(s.timerId);
  await store.getState().stopRun();
  assert(!mem.has('georace:activeRun'), 'snapshot cleared after stop');
});

test('crash: "Supprimer" discards the snapshot', async () => {
  fakeRunning();
  await store.getState().pauseRun();
  await new Promise((r) => setTimeout(r, 10));
  store.setState({ isRunning: false, recoverableRun: null });
  await store.getState().init();
  await store.getState().discardRecoveredRun();
  assert(!mem.has('georace:activeRun'));
  assert.equal(store.getState().recoverableRun, null);
});

// ---- auth (real authStore.js; runStore above uses a mocked one) ----
const { useAuthStore } = require(path.join(SRC, 'stores/authStore.js'));
const auth = useAuthStore;
const resetAuthMemory = () => auth.setState({ user: null, token: null, loading: false, error: null });

// Simulates an app restart: fresh in-memory state, same AsyncStorage.
async function relaunch() {
  resetAuthMemory();
  apiToken = null;
  await auth.getState().initialize();
  await auth.getState().loadMe();
}

test('auth: login persists the session across restarts', async () => {
  server.up = true; server.rejectToken = false;
  mem.delete('georace:auth_token'); mem.delete('georace:auth_user');
  const res = await auth.getState().login('a@a.fr', 'password123');
  assert.equal(res.ok, true);
  assert.equal(mem.get('georace:auth_token'), 'tok-A');
  await relaunch();
  assert.equal(auth.getState().user?.id, 'user-A');
  assert.equal(auth.getState().user?.username, 'a-renamed', 'profile refreshed from /me');
  assert.equal(apiToken, 'tok-A');
});

test('auth: register persists the session too', async () => {
  mem.delete('georace:auth_token'); mem.delete('georace:auth_user');
  await auth.getState().register('a@a.fr', 'a', 'password123');
  await relaunch();
  assert.equal(auth.getState().user?.id, 'user-A');
});

test('auth: backend down at launch keeps the session (cached profile)', async () => {
  server.up = false;
  await relaunch();
  assert.equal(auth.getState().user?.id, 'user-A');
  assert.equal(auth.getState().token, 'tok-A');
  assert.equal(apiToken, 'tok-A');
  assert(mem.has('georace:auth_token'));
  server.up = true;
});

test('auth: rejected token (401) logs out and clears storage', async () => {
  server.rejectToken = true;
  await relaunch();
  server.rejectToken = false;
  assert.equal(auth.getState().user, null);
  assert.equal(auth.getState().token, null);
  assert.equal(apiToken, null);
  assert(!mem.has('georace:auth_token') && !mem.has('georace:auth_user'));
});

test('auth: logout clears the saved session', async () => {
  await auth.getState().login('a@a.fr', 'password123');
  auth.getState().logout();
  await new Promise((r) => setTimeout(r, 10));
  assert(!mem.has('georace:auth_token') && !mem.has('georace:auth_user'));
  await relaunch();
  assert.equal(auth.getState().user, null);
});

// ---- dev simulated GPS (real mockLocation.js + location.js) ----
const mockGps = require(path.join(SRC, 'services/mockLocation.js'));
const realLocation = require(path.join(SRC, 'services/location.js'));
const { distanceMeters } = require(path.join(SRC, 'utils/distance.js'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('gps simulé: off -> real expo-location is used', async () => {
  assert.equal((await realLocation.getLastKnownLocation()).real, true);
  assert.equal(await realLocation.ensureLocationPermissions(), false);
});

test('gps simulé: on -> location service returns the simulated position', async () => {
  const start = { lat: 48.692558, lng: 6.188261 };
  mockGps.enableMockLocation(start);
  assert.equal(await realLocation.ensureLocationPermissions(), true, 'no permission needed');
  const loc = await realLocation.getCurrentLocation();
  assert.equal(loc.coords.latitude, start.lat);
  assert.equal((await realLocation.getLastKnownLocation()).coords.longitude, start.lng);
});

test('gps simulé: joystick north moves ~1.5 m per tick at x1, watch receives it', async () => {
  const seen = [];
  const sub = await realLocation.startLocationWatch((l) => seen.push(l.coords));
  const before = (await realLocation.getCurrentLocation()).coords;
  mockGps.setMockStick(0, 1);
  await sleep(1100); // 2 ticks of 500 ms
  mockGps.setMockStick(0, 0);
  const after = (await realLocation.getCurrentLocation()).coords;
  sub.remove();
  const moved = distanceMeters({ lat: before.latitude, lng: before.longitude }, { lat: after.latitude, lng: after.longitude });
  assert(moved > 2.5 && moved < 3.5, `moved ${moved.toFixed(2)} m, expected ~3 m`);
  assert(after.latitude > before.latitude, 'went north');
  assert(Math.abs(after.longitude - before.longitude) < 1e-9, 'no east/west drift');
  assert(seen.length >= 2, 'watch got the positions');
});

test('gps simulé: x20 speed and teleport', async () => {
  mockGps.setMockSpeedMultiplier(20);
  const before = (await realLocation.getCurrentLocation()).coords;
  mockGps.setMockStick(1, 0);
  await sleep(600);
  mockGps.setMockStick(0, 0);
  const after = (await realLocation.getCurrentLocation()).coords;
  const moved = distanceMeters({ lat: before.latitude, lng: before.longitude }, { lat: after.latitude, lng: after.longitude });
  assert(moved > 25, `moved ${moved.toFixed(1)} m at x20`);
  assert(after.longitude > before.longitude, 'went east');
  mockGps.setMockPosition({ lat: 1, lng: 2 });
  assert.equal((await realLocation.getCurrentLocation()).coords.latitude, 1);
  mockGps.setMockSpeedMultiplier(1);
});

test('gps simulé: off again -> back to real GPS, listeners told', async () => {
  let gotNull = false;
  const sub = mockGps.subscribeMockLocation((l) => { if (l === null) gotNull = true; });
  mockGps.disableMockLocation();
  sub.remove();
  assert(gotNull);
  assert.equal((await realLocation.getLastKnownLocation()).real, true);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('✅', name); }
    catch (e) { failed++; console.log('❌', name, '\n   ', e.message); }
  }
  console.log(failed ? `${failed} échec(s)` : 'Tous les tests passent');
  process.exit(failed ? 1 : 0);
})();
