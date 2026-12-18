// Ephemeral fixtures. No network, storage or location imports.
export const routes = [
  { title: 'Parc de la Ciutadella', km: 5, seconds: 1458 },
  { title: 'Front de mer', km: 3, seconds: 888 },
  { title: 'Montjuïc', km: 7, seconds: 2240 },
];
export const runners = ['Lina', 'Hugo', 'Nora', 'Adam', 'Jade', 'Sami', 'Emma', 'Noé'];

export function initialDemo() {
  const distances = [5, 6.4, 3, 7, 5, 8, 4, 6, 5, 10, 4, 6, 5, 7, 6];
  const runs = distances.map((km, i) => {
    const date = new Date();
    date.setDate(date.getDate() - Math.floor(i * 1.6));
    const durationMs = i === 0 ? 1484000 : Math.round(km * (290 + i * 3) * 1000);
    return { id: String(i), distanceM: Math.round(km * 1000), durationMs,
      startedAt: date.toISOString(), title: i === 0 ? routes[0].title : 'Sortie libre',
      raceResults: i === 0 ? { totalDeltaMs: 26000 } : null };
  });
  return { runs, route: 0, opponent: runners[0], unread: true, elo: 1420 };
}

export function finishDemo(state, seconds, target = routes[state.route].seconds) {
  const route = routes[state.route];
  const delta = seconds - target;
  const run = { id: String(state.runs.length), title: route.title, startedAt: new Date().toISOString(),
    durationMs: seconds * 1000, distanceM: route.km * 1000,
    raceResults: { totalDeltaMs: delta * 1000 } };
  return { ...state, runs: [run, ...state.runs], elo: state.elo - Math.sign(delta) * 16 };
}

export function ranking(state) {
  const route = routes[state.route];
  const best = Math.min(...state.runs.filter(r => r.title === route.title).map(r => r.durationMs / 1000));
  const rows = runners.map((name,i) => ({ name, seconds: route.seconds + i * 20 }));
  if (Number.isFinite(best)) rows.push({ name: 'Younes', seconds: best, me: true });
  return rows.sort((a,b) => a.seconds - b.seconds);
}

export function weekly(runs, today = new Date()) {
  const start = new Date(today);
  start.setHours(0,0,0,0);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const days = Array(7).fill(0);
  const dates = new Set();
  for (const run of runs) {
    const date = new Date(run.startedAt);
    dates.add(date.toDateString());
    if (date >= start && date <= today) days[(date.getDay()+6)%7] += run.distanceM / 1000;
  }
  const cursor = new Date(today);
  if (!dates.has(cursor.toDateString())) cursor.setDate(cursor.getDate()-1);
  let streak = 0;
  while (dates.has(cursor.toDateString())) {
    streak++;
    cursor.setDate(cursor.getDate()-1);
  }
  return { days, streak, total: days.reduce((sum,d) => sum+d,0) };
}