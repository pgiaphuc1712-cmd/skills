import { buildWorld, createRun, stepRun, autopilotInput, CARS, sampleAt } from '../src/sim.js';
const world = buildWorld();
console.log('trackLength', Math.round(world.trackLength), 'samples', world.samples.length, 'buildings', world.buildings.length, 'trees', world.trees.length, 'lamps', world.lamps.length, 'gates', world.gates.length);
for (const spec of CARS) {
  const run = createRun(world, spec);
  const dt = 1/60; let steps=0; const evCounts={};
  while (!run.finished && !run.failed && steps < 60*420) {
    const evs = stepRun(run, autopilotInput(run), dt);
    for (const e of evs) evCounts[e.type]=(evCounts[e.type]||0)+1;
    steps++;
    if (steps%600===0) console.log(spec.id, 't='+run.time.toFixed(0), 'u='+run.nearestU.toFixed(3), 'gate', run.gateIdx, 'timer', run.timer.toFixed(0), 'spd', (run.speed*3.6|0), 'off', run.offroad, 'x', run.x.toFixed(0), 'z', run.z.toFixed(0));
  }
  console.log('RESULT', spec.id, 'finished', run.finished, 'failed', run.failed, 'time', run.time.toFixed(1), 'gates', run.gateIdx, 'score', Math.round(run.score), 'topKmh', Math.round(run.topSpeed*3.6), 'near', run.nearMisses, 'shards', run.shardsGot, 'coll', run.collisions, evCounts);
}
