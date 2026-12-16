import AsyncStorage from '@react-native-async-storage/async-storage';

// Runs not yet uploaded to the backend (offline queue). Kept on the historical
// key so runs saved locally by older builds get uploaded too.
const PENDING_RUNS_KEY = 'georace:runs';
// Snapshot of the run in progress, so it survives an app crash / kill.
const ACTIVE_RUN_KEY = 'georace:activeRun';

async function readJson(key) {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

export async function loadPendingRuns() {
  const runs = await readJson(PENDING_RUNS_KEY);
  return Array.isArray(runs) ? runs : [];
}

export async function savePendingRuns(runs) {
  await AsyncStorage.setItem(PENDING_RUNS_KEY, JSON.stringify(runs));
}

export async function addPendingRun(run) {
  const runs = await loadPendingRuns();
  runs.unshift(run);
  await savePendingRuns(runs);
  return runs;
}

export async function clearPendingRuns() {
  await AsyncStorage.removeItem(PENDING_RUNS_KEY);
}

export async function loadActiveRun() {
  return readJson(ACTIVE_RUN_KEY);
}

export async function saveActiveRun(snapshot) {
  await AsyncStorage.setItem(ACTIVE_RUN_KEY, JSON.stringify(snapshot));
}

export async function clearActiveRun() {
  await AsyncStorage.removeItem(ACTIVE_RUN_KEY);
}
