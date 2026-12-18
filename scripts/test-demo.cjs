// Run with node scripts/test-demo.cjs. No Expo server or database required.
const assert = require('node:assert/strict');
const babel = require('@babel/core');
const { code } = babel.transformFileSync(require.resolve('../src/demo.js'), {
  configFile: false, babelrc: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
});
const model = {};
new Function('exports', code)(model);
const { initialDemo, finishDemo, ranking, weekly, routes } = model;
const demo = initialDemo();
assert.equal(demo.runs.length, 15);
assert.equal(demo.runs.reduce((sum,r) => sum + r.distanceM,0),87400);
assert.equal(ranking(demo).length,9);
assert.equal(ranking(demo)[2].name,'Younes');
for (const [route, fixture] of routes.entries()) {
  const state = {...demo, route};
  const win = finishDemo(state, fixture.seconds - 5);
  assert.equal(win.runs.length,16);
  assert.equal(win.elo,1436);
  assert.equal(ranking(win)[0].name,'Younes');
  const loss = finishDemo(win, fixture.seconds + 2);
  assert.equal(loss.elo,1420);
  assert.equal(ranking(loss)[0].seconds,fixture.seconds - 5);
  assert.equal(finishDemo(loss,fixture.seconds).elo,1420);
  assert.equal(finishDemo(state,fixture.seconds+5,fixture.seconds+20).runs[0].raceResults.totalDeltaMs,-15000);
}
assert.equal(initialDemo().runs.length,15);
assert.equal(demo.runs.length,15);
const monday = new Date(2026,11,14,15);
const week = weekly([13,14,14].map(day => ({ startedAt:new Date(2026,11,day,10),distanceM:2000 })),monday);
assert.equal(week.total,4);
assert.equal(week.streak,2);
assert.equal(weekly([],monday).total,0);
console.log('Demo history, leaderboard, win, loss, draw, replay, reset and week boundary OK');