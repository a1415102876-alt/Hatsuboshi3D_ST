import test from 'node:test';
import assert from 'node:assert/strict';
import { SANDBOX_LOCATIONS } from '../sandbox/sandbox-world.js';
import { travelMinutesBetween } from '../sandbox/sandbox-free-core.js';
import { getExplorePlace } from '../sandbox/explore/places.js';
import { planTransit, transitAt } from '../sandbox/explore/transit.js';

const ids = SANDBOX_LOCATIONS.map(({id}) => id).filter(getExplorePlace);
const route = (a,b) => planTransit(a,b).stops.map(stop => stop.locationId);

test('all 121 journeys use the sandbox fare in minutes and have reversible, increasing stops', () => {
  assert.equal(ids.length,11);
  for (const a of ids) for (const b of ids) {
    const {minutes,stops} = planTransit(a,b);
    assert.equal(minutes,travelMinutesBetween(a,b));
    assert.deepEqual(stops[0],{locationId:a,offset:0});
    assert.deepEqual(stops.at(-1),{locationId:b,offset:minutes});
    assert.equal(new Set(stops.map(s => s.locationId)).size,stops.length);
    const back = planTransit(b,a);
    assert.deepEqual(back.stops,stops.map(({locationId,offset}) => ({locationId,offset:minutes-offset})).reverse());
    for (const [index,{locationId,offset}] of stops.entries()) {
      assert.ok(ids.includes(locationId));
      assert.ok(Number.isInteger(offset));
      if (index) assert.ok(offset > stops[index-1].offset);
      assert.equal(transitAt({minutes,stops},offset).arrived,index === stops.length-1);
    }
  }
});

test('rooms share one exterior approach, while the old classroom area still sets the travel time', () => {
  const rooms = ids.filter(id => getExplorePlace(id).via === 'special');
  assert.equal(rooms.length,4);
  for (const a of rooms) for (const b of rooms) {
    if (a !== b) assert.deepEqual(route(a,b),[a,'inner_garden',b]);
  }
  assert.equal(planTransit('home_classroom','vocal_room').minutes,10);
  assert.equal(planTransit('dance_room','visual_room').minutes,5);
  assert.equal(planTransit('toschool','home_classroom').minutes,5);
});

test('the bridge, outdoor stairs and corridor can be traversed in both directions', () => {
  assert.deepEqual(route('school_ground','hall_exterior'),['school_ground','courtyard','hall_exterior']);
  assert.deepEqual(route('toschool','idol_rooftop'),['toschool','courtyard','idol_rooftop']);
  assert.deepEqual(route('idol_rooftop','dance_room'),['idol_rooftop','idol_corridor','inner_garden','dance_room']);
  assert.deepEqual(route('vocal_room','idol_rooftop'),['vocal_room','inner_garden','idol_corridor','idol_rooftop']);
});

test('passing a corridor starts the next leg without counting a visit, while a corridor destination arrives', () => {
  const plan = planTransit('idol_rooftop','vocal_room');
  const before = structuredClone(plan);
  const [,corridor,garden] = plan.stops;
  const first = {fromId:'idol_rooftop',toId:'idol_corridor',progress:0,arrived:false};
  assert.deepEqual(transitAt(plan,-1),first);
  assert.deepEqual(transitAt(plan,corridor.offset/2),{...first,progress:.5});
  assert.deepEqual(transitAt(plan,corridor.offset),{
    fromId:'idol_corridor',toId:'inner_garden',progress:0,arrived:false,
  });
  assert.equal(transitAt(plan,(corridor.offset+garden.offset)/2).progress,.5);
  assert.deepEqual(transitAt(plan,plan.minutes+2),{
    fromId:'inner_garden',toId:'vocal_room',progress:1,arrived:true,
  });
  assert.deepEqual(plan,before);
  assert.equal(transitAt(planTransit('idol_rooftop','idol_corridor'),5).arrived,true);
});

test('stationary trips finish immediately, unmapped locations do not silently become a destination', () => {
  const plan = planTransit('toschool','toschool');
  assert.deepEqual(plan,{minutes:0,stops:[{locationId:'toschool',offset:0}]});
  assert.deepEqual(transitAt(plan,0),{fromId:'toschool',toId:'toschool',progress:1,arrived:true});
  for (const id of ['outing_producer_home','schoolgarden','special',undefined]) {
    assert.equal(planTransit('toschool',id),null);
    assert.equal(planTransit(id,'toschool'),null);
    assert.equal(planTransit(id,id),null);
  }
  assert.equal(transitAt(null,1),null);
});
