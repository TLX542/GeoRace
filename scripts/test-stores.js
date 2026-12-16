// Harness: loads the real stores (run, auth, course), storage, ghost, course
// creation and the dev simulated GPS, with mocked RN/Expo deps, API and fetch.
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
// Courses API (in-memory backend)
const serverCourses = [];
api.postCourse = async (body) => {
  if (!server.up) throw netErr();
  const course = { ...body, id: `course-${serverCourses.length + 1}`, creatorId: user.id, creatorName: 'a', createdAt: new Date().toISOString() };
  serverCourses.unshift(course);
  return { course };
};
api.getCourses = async () => { if (!server.up) throw netErr(); return { courses: [...serverCourses] }; };
api.deleteCourse = async (id) => { const i = serverCourses.findIndex((c) => c.id === id); serverCourses.splice(i, 1); };
// OSRM (routing / map matching): offline by default, tests can plug a handler
let fetchHandler = null;
global.fetch = async (url) => (fetchHandler ? fetchHandler(url) : { ok: false });
let user = { id: 'user-A' };
const alerts = [];
const mocks = {
  'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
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
global.__DEV__ = false;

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
  require(path.join(SRC, 'services/mockLocation.js')).enableMockLocation({ lat: 1, lng: 1 });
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
  require(path.join(SRC, 'services/mockLocation.js')).disableMockLocation();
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

test('gps simulé: joystick north at 12 km/h moves ~1.7 m per tick, watch receives it', async () => {
  const seen = [];
  const sub = await realLocation.startLocationWatch((l) => seen.push(l.coords));
  const before = (await realLocation.getCurrentLocation()).coords;
  mockGps.setMockStick(0, 1);
  await sleep(1100); // 2 ticks of 500 ms
  mockGps.setMockStick(0, 0);
  const after = (await realLocation.getCurrentLocation()).coords;
  sub.remove();
  const moved = distanceMeters({ lat: before.latitude, lng: before.longitude }, { lat: after.latitude, lng: after.longitude });
  assert(moved > 2.8 && moved < 3.9, `moved ${moved.toFixed(2)} m, expected ~3.3 m (2 ticks at 12 km/h)`);
  assert(after.latitude > before.latitude, 'went north');
  assert(Math.abs(after.longitude - before.longitude) < 1e-9, 'no east/west drift');
  assert(seen.length >= 2, 'watch got the positions');
});

test('gps simulé: 40 km/h and teleport', async () => {
  mockGps.setMockSpeedKmh(40);
  const before = (await realLocation.getCurrentLocation()).coords;
  mockGps.setMockStick(1, 0);
  await sleep(1100);
  mockGps.setMockStick(0, 0);
  const after = (await realLocation.getCurrentLocation()).coords;
  const moved = distanceMeters({ lat: before.latitude, lng: before.longitude }, { lat: after.latitude, lng: after.longitude });
  assert(moved > 9.5 && moved < 12.5, `moved ${moved.toFixed(1)} m in 2 ticks at 40 km/h (~11.1 m)`);
  assert(after.longitude > before.longitude, 'went east');
  mockGps.setMockPosition({ lat: 1, lng: 2 });
  assert.equal((await realLocation.getCurrentLocation()).coords.latitude, 1);
  mockGps.setMockSpeedKmh(12);
});

test('gps simulé: off again -> back to real GPS, listeners told', async () => {
  let gotNull = false;
  const sub = mockGps.subscribeMockLocation((l) => { if (l === null) gotNull = true; });
  mockGps.disableMockLocation();
  sub.remove();
  assert(gotNull);
  assert.equal((await realLocation.getLastKnownLocation()).real, true);
});

// ---- course creation (real course.js / routing.js / courseStore / runStore) ----
const courseLib = require(path.join(SRC, 'services/course.js'));
const { useCourseStore } = require(path.join(SRC, 'stores/courseStore.js'));
const { offsetLatLng } = require(path.join(SRC, 'utils/distance.js'));
const ORIGIN = { lat: 48.69, lng: 6.18 };

/** Track following legs [[dxMeters, dyMeters], ...] from ORIGIN, a point every `step` m at `speed` m/s. */
function track(legs, { step = 5, speed = 2.5 } = {}) {
  const pts = [{ ...ORIGIN, t: 0, acc: 5 }];
  let pos = { x: 0, y: 0 };
  for (const [dx, dy] of legs) {
    const len = Math.hypot(dx, dy);
    const n = Math.round(len / step);
    for (let i = 1; i <= n; i++) {
      const p = offsetLatLng(ORIGIN, pos.x + (dx * i) / n, pos.y + (dy * i) / n);
      const prev = pts[pts.length - 1];
      pts.push({ ...p, t: prev.t + Math.round((distanceMeters(prev, p) / speed) * 1000), acc: 5 });
    }
    pos = { x: pos.x + dx, y: pos.y + dy };
  }
  return pts;
}
const along = (pts, cp) => Math.min(...pts.map((p) => distanceMeters(p, cp)));

test('parcours: cleanTrace drops imprecise points and GPS jumps, keeps real relocations', async () => {
  const pts = track([[100, 0]]);
  const noisy = pts.slice();
  noisy.splice(5, 0, { ...offsetLatLng(ORIGIN, 25, 400), t: pts[4].t + 100, acc: 5 }); // jump
  noisy.splice(10, 0, { ...pts[9], acc: 80 }); // imprecise
  const clean = courseLib.cleanTrace(noisy);
  assert.equal(clean.length, pts.length);
  assert(clean.every((p) => along(pts, p) < 0.01));
  // after a pause the walker is 500 m away: the new position is accepted after a few points
  const moved = [...pts.slice(0, 5), ...track([[100, 0]]).map((p) => ({ ...offsetLatLng(p, 0, 500), t: p.t + 60000, acc: 5 }))];
  assert(courseLib.cleanTrace(moved).length > moved.length - 5);
});

test('parcours: start = 1st point, finish = last point, ~1 checkpoint / 250 m', async () => {
  const pts = courseLib.resampleTrace(track([[1000, 0]]));
  const cps = courseLib.buildCourseCheckpoints(pts);
  assert.equal(cps[0].kind, 'start');
  assert.equal(cps[cps.length - 1].kind, 'finish');
  assert.equal(distanceMeters(cps[0], pts[0]), 0);
  assert.equal(distanceMeters(cps[cps.length - 1], pts[pts.length - 1]), 0);
  assert.equal(cps.length, 5);
  for (let i = 1; i < cps.length; i++) {
    assert(cps[i].t > cps[i - 1].t, 'ordered along the track');
    assert(distanceMeters(cps[i], cps[i - 1]) >= courseLib.MIN_CHECKPOINT_GAP_M);
  }
});

test('parcours: automatic checkpoints go on the turns', async () => {
  const pts = courseLib.resampleTrace(track([[300, 0], [0, 300], [300, 0]])); // 2 right angles
  const cps = courseLib.buildCourseCheckpoints(pts);
  const corner1 = offsetLatLng(ORIGIN, 300, 0);
  const corner2 = offsetLatLng(ORIGIN, 300, 300);
  assert(cps.some((c) => c.kind === 'auto' && distanceMeters(c, corner1) < 15), 'checkpoint on corner 1');
  assert(cps.some((c) => c.kind === 'auto' && distanceMeters(c, corner2) < 15), 'checkpoint on corner 2');
});

test('parcours: manual checkpoints are kept, autos stay away from them', async () => {
  const pts = courseLib.resampleTrace(track([[1000, 0]]));
  const target = offsetLatLng(ORIGIN, 400, 0);
  const manualAt = pts.reduce((best, p) => (distanceMeters(p, target) < distanceMeters(best, target) ? p : best));
  const cps = courseLib.buildCourseCheckpoints(pts, [{ t: manualAt.t }]);
  const manual = cps.filter((c) => c.kind === 'manual');
  assert.equal(manual.length, 1);
  assert(distanceMeters(manual[0], manualAt) < 3);
  assert(cps.every((c) => c === manual[0] || distanceMeters(c, manual[0]) >= courseLib.MIN_CHECKPOINT_GAP_M));
});

test('parcours: too short (< 100 m) is refused', async () => {
  const draft = await courseLib.buildCourseDraft({ points: track([[60, 0]]) }, [], { snap: false });
  assert.equal(draft.error, 'too_short');
});

test('parcours: map matching = 10 points max per request, sequential, retry on 429, street geometry', async () => {
  const pts = track([[1200, 0]]); // 1.2 km -> ~1 point / 20-25 m sent -> 6+ requests of <= 10 points
  let calls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  fetchHandler = async (url) => {
    calls++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await sleep(1);
    inFlight--;
    const coords = url.split('/foot/')[1].split('?')[0].split(';');
    assert(coords.length <= 10, `${coords.length} coordinates sent (server limit: 10)`);
    if (calls === 1) return { ok: false, status: 429 }; // rate limited once
    const lowConfidence = calls === 4;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        code: 'Ok',
        matchings: [{
          confidence: lowConfidence ? 0.1 : 0.95,
          // "street" = the sent points, 11 m further north
          geometry: { coordinates: coords.map((c) => { const [lng, lat] = c.split(',').map(Number); return [lng, lat + 0.0001]; }) },
        }],
      }),
    };
  };
  const res = await require(path.join(SRC, 'services/routing.js')).matchTrace(pts);
  fetchHandler = null;
  assert.equal(maxInFlight, 1, 'one request at a time');
  const chunks = calls - 1; // 1 retry after the 429
  assert(chunks >= 6, `${chunks} chunks`);
  assert.equal(res.snappedCount, chunks - 1, 'low-confidence chunk not snapped');
  assert(Math.abs(res.points[0].lat - pts[0].lat - 0.0001) < 1e-9, 'street geometry used');
  assert.equal(res.points[0].t, 0);
  assert.equal(res.points[res.points.length - 1].t, pts[pts.length - 1].t, 'times kept up to the finish');
  assert(res.points.every((p, i) => i === 0 || p.t >= res.points[i - 1].t), 'times increasing');
  assert(res.points.some((p) => Math.abs(p.lat - ORIGIN.lat) < 1e-9), 'low-confidence chunk keeps the recorded points');
  // offline -> buildCourseDraft keeps the cleaned track
  const draft = await courseLib.buildCourseDraft({ points: track([[300, 0]]) });
  assert.equal(draft.snapped, false);
  assert(draft.checkpoints.length >= 2);
});

test('parcours: server down -> gives up after 3 failed requests, keeps the track', async () => {
  let calls = 0;
  fetchHandler = async () => { calls++; throw new Error('Network request failed'); };
  const res = await require(path.join(SRC, 'services/routing.js')).matchTrace(track([[1200, 0]]));
  fetchHandler = null;
  assert.equal(res, null);
  assert.equal(calls, 3);
});

test('parcours: smoothing removes GPS zigzag (distance not inflated)', async () => {
  const pts = track([[500, 0]], { step: 3 });
  const noisy = pts.map((p, i) => ({ ...offsetLatLng(p, 0, i % 2 ? 6 : -6), t: p.t, acc: 8 })); // ±6 m zigzag
  const len = (a) => a.slice(1).reduce((sum, p, i) => sum + distanceMeters(a[i], p), 0);
  assert(len(noisy) > 1000, 'raw zigzag doubles the distance');
  const smoothed = courseLib.smoothTrace(courseLib.cleanTrace(noisy));
  // worst case (zigzag alternating every point): +100 % -> ~+10 %
  assert(len(smoothed) < 500 * 1.15, `smoothed distance ${len(smoothed).toFixed(0)} m`);
});

test('parcours e2e: record a loop (GPS simulé) -> create course -> race it, finish only at the end', async () => {
  const mockGps = require(path.join(SRC, 'services/mockLocation.js'));
  const realNow = Date.now;
  let clock = realNow();
  const walk = async (pts) => {
    for (const p of pts) {
      clock += 2000; // 5 m every 2 s = 2.5 m/s
      mockGps.setMockPosition(p);
      await sleep(1);
    }
  };
  try {
    server.up = true;
    user = { id: 'user-A' };
    const loop = track([[150, 0], [0, 150], [-150, 0], [0, -150]]); // 600 m, back to start
    mockGps.enableMockLocation(ORIGIN);
    store.setState({ ghostMode: 'prefab:dummy-nancy', recordingCourse: false, isRunning: false, starting: false });

    // 1) record the track
    assert.equal((await store.getState().startRun({ recordCourse: true })).ok, true);
    assert.equal(store.getState().ghostRun, null, 'no ghost while recording');
    await sleep(5300); // countdown (real timers)
    Date.now = () => clock;
    assert.equal(store.getState().isRunning, true);
    const half = Math.floor(loop.length / 2);
    await walk(loop.slice(1, half));
    assert.equal(store.getState().dropCourseCheckpoint().ok, true, 'manual checkpoint');
    assert.equal(store.getState().dropCourseCheckpoint().error, 'too_close');
    await walk(loop.slice(half));
    await store.getState().stopRun();
    const source = store.getState().courseDraftSource;
    assert(source, 'create-course screen opened');
    assert.equal(source.manualCheckpoints.length, 1);
    assert.equal(store.getState().recordingCourse, false);

    // 2) build + save the course
    const draft = await courseLib.buildCourseDraft(source.run, source.manualCheckpoints);
    assert(!draft.error, draft.error);
    assert(Math.abs(draft.distanceM - 600) < 20, `distance ${draft.distanceM}`);
    assert.equal(draft.checkpoints[0].kind, 'start');
    assert.equal(draft.checkpoints[draft.checkpoints.length - 1].kind, 'finish');
    assert(draft.checkpoints.some((c) => c.kind === 'manual'));
    const course = await useCourseStore.getState().createCourse('Boucle test', draft);
    store.getState().closeCourseDraft();
    store.getState().setGhostMode(`course:${course.id}`);

    // 3) race it: must be at the start
    mockGps.setMockPosition(offsetLatLng(ORIGIN, -100, 0));
    assert.equal((await store.getState().startRun()).error, 'not_at_start');
    mockGps.setMockPosition(ORIGIN);
    Date.now = realNow;
    assert.equal((await store.getState().startRun()).ok, true);
    assert.equal(store.getState().checkpoints.length, draft.checkpoints.length);
    assert(store.getState().checkpoints.every((c) => Number.isFinite(c.ghostT)), 'ghost times from the course');
    await sleep(5300);
    clock = realNow();
    Date.now = () => clock;
    await walk(loop.slice(1, loop.length - 10));
    assert.equal(store.getState().raceFinished, false, 'not finished before the finish line');
    await walk(loop.slice(loop.length - 10));
    await sleep(50);
    const s = store.getState();
    assert.equal(s.raceFinished, true, 'finished at the finish line');
    assert(s.checkpoints.every((c) => c.reached));
    const saved = server.runs[server.runs.length - 1];
    assert.equal(saved.courseId, course.id, 'run linked to the course');
    assert.equal(saved.raceResults.checkpoints.length, draft.checkpoints.length);
    assert.equal(saved.raceResults.offRoute.valid, true, 'stayed on the path');
    assert.equal(saved.raceResults.offRoute.totalM, 0);
  } finally {
    Date.now = realNow;
    mockGps.disableMockLocation();
    const st = store.getState();
    if (st.timerId) clearInterval(st.timerId);
  }
});

// ---- race rule: stay within 20 m of the path ----
const offRouteLib = require(path.join(SRC, 'services/offRoute.js'));

test('hors parcours: distance to the path (segments, not only vertices)', async () => {
  const route = [ORIGIN, offsetLatLng(ORIGIN, 200, 0)];
  const d = offRouteLib.distanceToRoute(route, offsetLatLng(ORIGIN, 100, 15));
  assert(Math.abs(d - 15) < 0.5, `${d}`);
  const end = offRouteLib.distanceToRoute(route, offsetLatLng(ORIGIN, 230, 40));
  assert(Math.abs(end - 50) < 0.5, `past the end -> distance to the end point (${end})`);
});

test('hors parcours: >20 m = off route, stretches and total, validity rules', async () => {
  const route = [ORIGIN, offsetLatLng(ORIGIN, 1000, 0)];
  let st = offRouteLib.INITIAL_OFF_ROUTE;
  st = offRouteLib.updateOffRoute(st, route, offsetLatLng(ORIGIN, 10, 18), 10);
  assert.equal(st.current, false, '18 m = still on the path (GPS margin)');
  for (let x = 20; x <= 80; x += 10) st = offRouteLib.updateOffRoute(st, route, offsetLatLng(ORIGIN, x, 40), 10);
  assert.equal(st.current, true);
  assert.equal(st.stretchM, 70);
  st = offRouteLib.updateOffRoute(st, route, offsetLatLng(ORIGIN, 90, 5), 10);
  assert.equal(st.current, false);
  assert.equal(st.stretchM, 0);
  assert.equal(st.totalM, 70);
  assert.equal(st.maxStretchM, 70);
  assert.equal(offRouteLib.offRouteSummary(st, 1000).valid, true, '70 m stretch, 7 % -> valid');
  assert.equal(offRouteLib.offRouteSummary({ ...st, maxStretchM: 120 }, 1000).valid, false, 'stretch > 100 m');
  assert.equal(offRouteLib.offRouteSummary({ ...st, totalM: 160 }, 1000).valid, false, 'total > 15 %');
});

/**
 * Races a straight 600 m course (east) with the simulated GPS. `path(x)` gives
 * the runner's offset north of the course (m) at x m along it; 5 m every 2 s.
 * Returns the store state at the end (race finished or lost).
 */
async function raceStraightCourse(name, path, { onStep, friend } = {}) {
  const mockGps = require(path_.join(SRC, 'services/mockLocation.js'));
  const realNow = Date.now;
  let clock;
  try {
    const draft = await courseLib.buildCourseDraft({ points: track([[600, 0]]) }, [], { snap: false });
    let course;
    if (friend) {
      // A friend's course, opened from their page: their ghost is raced
      const { points, checkpoints, distanceM, durationMs } = draft;
      course = { id: `friend-${name}`, name, points, checkpoints, distanceM, durationMs, creatorId: friend.id, creatorName: friend.username };
      useCourseStore.getState().addFriendCourses([course]);
    } else {
      course = await useCourseStore.getState().createCourse(name, draft);
    }
    store.setState({ ghostMode: `course:${course.id}`, isRunning: false, starting: false, raceFinished: false, raceResults: null });
    mockGps.enableMockLocation(ORIGIN);
    assert.equal((await store.getState().startRun()).ok, true);
    await sleep(5300);
    clock = realNow();
    Date.now = () => clock;
    for (let x = 5; x <= 600 && store.getState().isRunning; x += 5) {
      clock += 2000;
      mockGps.setMockPosition(offsetLatLng(ORIGIN, x, path(x)));
      await sleep(1);
      if (onStep) onStep(store.getState(), x);
    }
    await sleep(50);
    return store.getState();
  } finally {
    Date.now = realNow;
    mockGps.disableMockLocation();
    const st = store.getState();
    if (st.timerId) clearInterval(st.timerId);
  }
}
const path_ = path;

test('hors parcours e2e: 25 m off for 150 m -> warning, finished but not validated', async () => {
  let sawWarning = false;
  // after the middle checkpoint (~300 m), which must be crossed within 20 m
  const s = await raceStraightCourse('Ligne 1', (x) => (x > 320 && x <= 470 ? 25 : 0), {
    onStep: (st) => { if (st.offRoute.current) sawWarning = true; },
  });
  assert(sawWarning, '"Hors parcours" shown');
  assert.equal(s.raceFinished, true);
  assert(!s.raceResults.lost, 'never > 30 m: not lost');
  assert.equal(s.raceResults.offRoute.valid, false, 'stretch > 100 m: not validated');
});

test('perdu e2e: > 30 m for more than 5 s -> countdown, race stopped, "Perdu" saved', async () => {
  const countdowns = new Set();
  const runsBefore = server.runs.length;
  const s = await raceStraightCourse('Ligne 2', (x) => (x > 200 ? 40 : 0), {
    onStep: (st) => {
      const ms = offRouteLib.lostCountdownMs(st.offRoute, st.elapsedMs);
      if (ms != null && st.isRunning) countdowns.add(Math.ceil(ms / 1000));
    },
  });
  assert([5, 3, 1].every((n) => countdowns.has(n)), `countdown seen: ${[...countdowns]}`);
  assert.equal(s.isRunning, false, 'race stopped');
  assert.equal(s.raceFinished, true, 'results screen shown');
  assert.equal(s.raceResults.lost, true);
  assert.equal(s.raceResults.lostReason, 'off_route');
  assert(s.raceResults.checkpointsReached < s.raceResults.checkpointsTotal);
  assert.equal(server.runs.length, runsBefore + 1, 'run saved');
  assert.equal(server.runs[server.runs.length - 1].raceResults.lost, true);
});

test('perdu e2e: > 30 m for 4 s then back on the path -> not lost', async () => {
  // 40 m off for 10 m = 2 points = 4 s, then back
  const s = await raceStraightCourse('Ligne 3', (x) => (x > 200 && x <= 210 ? 40 : 0));
  assert.equal(s.raceFinished, true);
  assert(!s.raceResults.lost);
});

test('affronter un ami: race his course -> his name in the results, run linked to the course', async () => {
  const s = await raceStraightCourse('Ligne ami', () => 0, { friend: { id: 'u-bob', username: 'bob' } });
  assert.equal(s.raceFinished, true);
  assert.deepEqual(s.raceResults.opponent, { userId: 'u-bob', username: 'bob', courseName: 'Ligne ami', self: false });
  assert.equal(s.opponent, null);
  assert.equal(s.lastRun.courseId, 'friend-Ligne ami');
  assert.equal(useCourseStore.getState().getCourse('friend-Ligne ami').creatorName, 'bob');
});

test('affronter: own course -> own ghost (self); a friend course is not added twice', async () => {
  const s = await raceStraightCourse('Ligne perso', () => 0);
  assert.equal(s.raceResults.opponent.self, true);
  assert.equal(s.raceResults.opponent.courseName, 'Ligne perso');
  useCourseStore.getState().addFriendCourses([{ id: 'friend-Ligne ami', name: 'renamed' }]);
  assert.equal(useCourseStore.getState().friendCourses.filter((c) => c.id === 'friend-Ligne ami').length, 1);
});

test('classement: "Courir ce parcours" selects a friend course once, refused during a race', async () => {
  const { selectCourseToRace } = require(path.join(SRC, 'services/raceCourse.js'));
  const friendCourse = { id: 'friend-lb', name: 'Boucle de bob', creatorId: 'u-bob', creatorName: 'bob', points: [], checkpoints: [] };
  store.setState({ isRunning: false, starting: false, refreshPreview: false });
  assert.equal(selectCourseToRace(friendCourse), true);
  assert.equal(selectCourseToRace(friendCourse), true);
  assert.equal(store.getState().ghostMode, 'course:friend-lb');
  assert.equal(store.getState().refreshPreview, true);
  assert.equal(useCourseStore.getState().friendCourses.filter((c) => c.id === 'friend-lb').length, 1);
  // own course: stays in "Mes parcours", not copied to the friends' list
  const own = useCourseStore.getState().courses[0];
  selectCourseToRace(own);
  assert(!useCourseStore.getState().friendCourses.some((c) => c.id === own.id));
  store.setState({ isRunning: true });
  assert.equal(selectCourseToRace(friendCourse), false);
  assert.equal(store.getState().ghostMode, `course:${own.id}`);
  assert.equal(alerts.pop()[0], 'Course en cours');
  store.setState({ isRunning: false });
});

// ---- friends (in-memory backend: relations of user-A with other players) ----
const players = { 'u-bob': 'bob', 'u-carl': 'carl', 'u-dan': 'dan' };
const codes = { 'u-bob': 'BOB23456', 'u-carl': 'CARL7890', 'u-dan': 'DANXYZ23' };
const rel = {}; // playerId -> 'outgoing' | 'incoming' | 'friend'
const apiErr = (status, message) => Object.assign(new Error(message), { status });
const asFriend = (id) => ({ id, username: players[id], since: '2026-12-15T10:00:00Z' });
Object.assign(api, {
  getFriends: async () => {
    if (!server.up) throw netErr();
    const pick = (r) => Object.keys(rel).filter((id) => rel[id] === r).map(asFriend);
    return { friends: pick('friend'), incoming: pick('incoming'), outgoing: pick('outgoing') };
  },
  searchUsers: async (q) => {
    if (!server.up) throw netErr();
    const code = q.toUpperCase().replace(/[\s#-]/g, '');
    return { users: Object.keys(players).filter((id) => players[id].startsWith(q.toLowerCase()) || codes[id] === code)
      .map((id) => ({ id, username: players[id], relation: rel[id] || 'none' })) };
  },
  sendFriendRequest: async (username) => {
    const id = Object.keys(players).find((k) => players[k] === username.toLowerCase());
    if (!id) throw apiErr(404, 'User not found');
    if (rel[id] === 'friend') throw apiErr(409, 'Already friends');
    rel[id] = rel[id] === 'incoming' ? 'friend' : 'outgoing';
    return { relation: rel[id], user: asFriend(id) };
  },
  acceptFriendRequest: async (id) => {
    if (rel[id] !== 'incoming') throw apiErr(404, 'Friend request not found');
    rel[id] = 'friend';
    return { relation: 'friend', user: asFriend(id) };
  },
  removeFriend: async (id) => {
    if (!rel[id]) throw apiErr(404, 'Friend not found');
    delete rel[id];
  },
});
const { useFriendStore } = require(path.join(SRC, 'stores/friendStore.js'));
const friends = useFriendStore;

test('amis: search needs 2 characters, shows the relation', async () => {
  server.up = true;
  await friends.getState().search('b');
  assert.equal(friends.getState().results.length, 0);
  await friends.getState().search(' Bo ');
  assert.deepEqual(friends.getState().results.map((u) => [u.username, u.relation]), [['bob', 'none']]);
});

test('amis: search by friend code (as shown: K7PQ-2MXA), formatted for display', async () => {
  await friends.getState().search('carl-7890');
  assert.deepEqual(friends.getState().results.map((u) => u.username), ['carl']);
  const { formatFriendCode } = require(path.join(SRC, 'utils/friendCode.js'));
  assert.equal(formatFriendCode('CARL7890'), 'CARL-7890');
  assert.equal(formatFriendCode(undefined), '');
  await friends.getState().search('bo');
});

test('amis: request from the search -> outgoing, result updated', async () => {
  const relation = await friends.getState().sendRequest('bob');
  assert.equal(relation, 'outgoing');
  assert.equal(friends.getState().results[0].relation, 'outgoing');
  assert.deepEqual(friends.getState().outgoing.map((f) => f.id), ['u-bob']);
});

test('amis: accept a received request -> friend', async () => {
  rel['u-carl'] = 'incoming';
  await friends.getState().loadFriends();
  assert.equal(friends.getState().incoming.length, 1);
  await friends.getState().accept('u-carl');
  assert.equal(friends.getState().incoming.length, 0);
  assert.deepEqual(friends.getState().friends.map((f) => f.username), ['carl']);
});

test('amis: asking someone who already asked us -> friends right away', async () => {
  rel['u-dan'] = 'incoming';
  assert.equal(await friends.getState().sendRequest('dan'), 'friend');
  assert.equal(friends.getState().friends.length, 2);
});

test('amis: remove = cancel / decline / unfriend, lists updated', async () => {
  await friends.getState().remove('u-bob'); // cancel sent request
  await friends.getState().remove('u-dan'); // unfriend
  assert.equal(friends.getState().outgoing.length, 0);
  assert.deepEqual(friends.getState().friends.map((f) => f.id), ['u-carl']);
});

test('amis: server errors are thrown to the screen', async () => {
  await assert.rejects(friends.getState().sendRequest('nobody'), { status: 404, message: 'User not found' });
  await assert.rejects(friends.getState().sendRequest('carl'), { status: 409, message: 'Already friends' });
});

test('amis: offline keeps the lists, logout resets them', async () => {
  server.up = false;
  await friends.getState().loadFriends();
  assert.equal(friends.getState().friends.length, 1);
  assert.equal(friends.getState().loading, false);
  server.up = true;
  friends.getState().reset();
  assert.equal(friends.getState().friends.length, 0);
  assert.equal(friends.getState().results.length, 0);
});

// ---- notifications (a friend beat your ghost) ----
const notifs = []; // newest first, like the server
let seenUntil = null;
Object.assign(api, {
  getNotifications: async () => {
    if (!server.up) throw netErr();
    const list = notifs.map((n) => ({ ...n, unread: !seenUntil || n.createdAt > seenUntil }));
    return { notifications: list, unread: list.filter((n) => n.unread).length };
  },
  markNotificationsSeen: async (until) => {
    if (!server.up) throw netErr();
    seenUntil = until;
  },
});
const beaten = (id, createdAt) => ({
  id, type: 'ghost_beaten', createdAt, user: { id: 'u-carl', username: 'carl' },
  course: { id: 'c-1', name: 'Boucle' }, durationMs: 92000, ghostMs: 105000,
});

test('notifications: loaded with the unread count, read up to the newest shown', async () => {
  notifs.push(beaten('r-1', '2026-12-16T10:00:00.000Z'));
  await friends.getState().loadNotifications();
  assert.equal(friends.getState().unreadNotifications, 1);
  await friends.getState().markNotificationsSeen();
  assert.equal(seenUntil, '2026-12-16T10:00:00.000Z');
  assert.equal(friends.getState().unreadNotifications, 0);
  assert.equal(friends.getState().notifications[0].unread, true); // still highlighted on screen
  // a new one arrives: only it is unread
  notifs.unshift(beaten('r-2', '2026-12-16T11:00:00.000Z'));
  await friends.getState().loadNotifications();
  assert.deepEqual(friends.getState().notifications.map((n) => n.unread), [true, false]);
  assert.equal(friends.getState().unreadNotifications, 1);
});

test('notifications: offline keeps them unread, nothing to mark when all read', async () => {
  server.up = false;
  await friends.getState().loadNotifications();
  await friends.getState().markNotificationsSeen();
  assert.equal(friends.getState().unreadNotifications, 1);
  assert.equal(seenUntil, '2026-12-16T10:00:00.000Z');
  server.up = true;
  await friends.getState().markNotificationsSeen();
  assert.equal(seenUntil, '2026-12-16T11:00:00.000Z');
  seenUntil = 'unchanged';
  await friends.getState().markNotificationsSeen();
  assert.equal(seenUntil, 'unchanged');
  friends.getState().reset();
  assert.equal(friends.getState().notifications.length, 0);
  assert.equal(friends.getState().unreadNotifications, 0);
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
