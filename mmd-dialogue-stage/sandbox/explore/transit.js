import { travelMinutesBetween } from '../sandbox-free-core.js?v=20261213-debut-v2';
import { SANDBOX_LOCATIONS } from '../sandbox-world.js?v=20261213-debut-v2';
import { getExplorePlace } from './places.js';

// Relative walking distances only. The sandbox charges once for the two
// endpoints, even when the shortest path passes through a different area.
const roads = new Map();
function connect(a,b,weight) {
  if (!roads.has(a)) roads.set(a,[]);
  if (!roads.has(b)) roads.set(b,[]);
  roads.get(a).push([b,weight]);
  roads.get(b).push([a,weight]);
}
connect('toschool','school_ground',5);
connect('toschool','courtyard',3);
connect('school_ground','courtyard',5);
connect('courtyard','hall_exterior',4); // bridge
connect('courtyard','inner_garden',3);
connect('courtyard','idol_rooftop',4); // outdoor stairs
connect('courtyard','idol_corridor',3);
connect('idol_corridor','inner_garden',1);
connect('idol_corridor','idol_rooftop',2);

// The four rooms share the same exterior door on the garden side.
// Both exits of the idol corridor represent the same sandbox location.
for (const {id} of SANDBOX_LOCATIONS) {
  if (getExplorePlace(id)?.via === 'special') connect(id,'inner_garden',1);
}

function shortestPath(fromId,toId) {
  const pending = [[{ locationId:fromId, distance:0 }]];
  const visited = new Set();
  while (pending.length) {
    pending.sort((a,b) => b.at(-1).distance-a.at(-1).distance);
    const path = pending.pop();
    const {locationId,distance} = path.at(-1);
    if (locationId === toId) return path;
    if (visited.has(locationId)) continue;
    visited.add(locationId);
    for (const [next,weight] of roads.get(locationId) ?? []) {
      if (!visited.has(next)) pending.push([...path,{locationId:next,distance:distance+weight}]);
    }
  }
  return null;
}

export function planTransit(fromId,toId) {
  if (!getExplorePlace(fromId) || !getExplorePlace(toId)) return null;
  if (fromId === toId) return {minutes:0,stops:[{locationId:fromId,offset:0}]};
  // Resolve ties and round in one fixed direction so a return trip
  // retraces the same legs, including the odd minute on a five-minute trip.
  const reverse = fromId > toId;
  const path = reverse ? shortestPath(toId,fromId) : shortestPath(fromId,toId);
  if (!path) return null;
  const minutes = travelMinutesBetween(fromId,toId);
  const total = path.at(-1).distance;
  const stops = path.map(({locationId,distance}) => {
    const offset = Math.round(minutes*distance/total);
    return {locationId,offset:reverse ? minutes-offset : offset};
  });
  return {minutes,stops:reverse ? stops.reverse() : stops};
}

// Intervals are half-open. Crossing a waypoint starts the following leg,
// without announcing an arrival or writing anything to the sandbox.
export function transitAt(plan,elapsed) {
  if (!plan?.stops?.length) return null;
  const {minutes,stops} = plan;
  const time = Math.max(0,Math.min(minutes,Number(elapsed) || 0));
  const index = stops.findIndex(stop => stop.offset > time);
  if (index < 0) {
    const toId = stops.at(-1).locationId;
    return {fromId:stops.at(-2)?.locationId ?? toId,toId,progress:1,arrived:true};
  }
  const from = stops[index-1], to = stops[index];
  const progress = (time-from.offset)/(to.offset-from.offset);
  return {fromId:from.locationId,toId:to.locationId,progress,arrived:false};
}
