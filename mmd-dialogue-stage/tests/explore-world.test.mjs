import assert from 'node:assert/strict';
import test from 'node:test';
import { createFreeSandboxState, normalizeFreeSandboxState } from '../sandbox/sandbox-free-core.js';
import { readExploreWorld, resolveRealL1 } from '../sandbox/explore/world.js';

test('picked start projects a read-only companion in the producer classroom', () => {
  const state = createFreeSandboxState({ startMode: 'picked', initialIdolId: 'hmsz' });
  const world = readExploreWorld(state);
  assert.equal(world.day, 1);
  assert.equal(world.clockMinutes, 480);
  assert.equal(world.energy, 100);
  assert.equal(world.locationId, 'home_classroom');
  assert.deepEqual(world.companions, ['hmsz']);
  const actor = world.present.find(person => person.idolId === 'hmsz');
  assert.deepEqual(actor, {
    idolId: 'hmsz', name: '秦谷美铃', source: 'companion',
    activity: state.companions[0].purpose, met: true, isProduced: true,
  });
  assert.throws(() => { world.energy = 0; }, TypeError);
  assert.throws(() => { actor.met = false; }, TypeError);
  assert.throws(() => world.present.pop(), TypeError);
  assert.throws(() => world.companions.push('fktn'), TypeError);
  state.roster.hmsz.met = false;
  state.companions.length = 0;
  assert.equal(actor.met, true);
  assert.deepEqual(world.companions, ['hmsz']);
});

test('encounter start uses the real timetable and never marks nearby strangers as met', () => {
  const state = createFreeSandboxState({ startMode: 'encounter' });
  const gate = readExploreWorld(state);
  assert.equal(gate.locationId, 'toschool');
  assert.deepEqual(gate.companions, []);
  const lesson = resolveRealL1(state).fktn;
  assert.equal(lesson.locationId, 'idol_classroom');
  state.currentLocationId = lesson.locationId;
  const before = structuredClone(state);
  const world = readExploreWorld(state);
  assert.deepEqual(world.present.find(person => person.idolId === 'fktn'), {
    idolId: 'fktn', name: '藤田琴音', source: 'l1', activity: lesson.activity,
    met: false, isProduced: false,
  });
  assert.deepEqual(readExploreWorld(state), world);
  assert.deepEqual(state, before);
});

test('an appointment expires on time, companions take precedence and each idol appears once', () => {
  const state = createFreeSandboxState({ startMode: 'picked', initialIdolId: 'hmsz' });
  state.companions.push({ ...state.companions[0] });
  state.worldOverrides.schedules = [
    { idolId: 'fktn', locationId: 'home_classroom', activity: '还谱子', fromMinutes: 480, untilMinutes: 525 },
    { idolId: 'hmsz', locationId: 'vocal_room', activity: '练习', fromMinutes: 480, untilMinutes: 525 },
  ];
  const normalized = normalizeFreeSandboxState(state);
  const before = structuredClone(normalized);
  const world = readExploreWorld(normalized);
  const ids = world.present.map(person => person.idolId);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(world.companions, ['hmsz']);
  assert.equal(world.present.find(person => person.idolId === 'hmsz').source, 'companion');
  assert.deepEqual(world.present.find(person => person.idolId === 'fktn'), {
    idolId: 'fktn', name: '藤田琴音', source: 'l2_schedule', activity: '还谱子',
    met: false, isProduced: false,
  });
  const after = readExploreWorld({ ...normalized, clockMinutes: 525 });
  assert.ok(!after.present.some(person => person.idolId === 'fktn'));
  assert.deepEqual(normalized, before);
});
