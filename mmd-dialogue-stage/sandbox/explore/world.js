import { resolveSandboxCampusPresence } from '../sandbox-presence.js?v=20261213-all-present-v1';
import {
  canonicalFreeIdolId,
  canonicalFreeLocationId,
  defaultL1Locations,
  peopleAtFreeLocation,
} from '../sandbox-free-core.js?v=20261213-debut-v2';

/** Combine real campus-behavior.js L1 timetable with deterministic fallback. */
export function resolveRealL1(currentState) {
  const fallback = defaultL1Locations(currentState);
  try {
    const campus = resolveSandboxCampusPresence({
      day: currentState.day,
      time: { clockMinutes: currentState.clockMinutes },
      idolId: '',
    });
    for (const v of campus?.visitors || []) {
      const id = canonicalFreeIdolId(v.name);
      const loc = canonicalFreeLocationId(v.locationId);
      if (id && loc) {
        fallback[id] = { locationId: loc, activity: v.activity || '在校园内活动' };
      }
    }
  } catch {
    // Fallback already covers all idols cleanly.
  }
  return fallback;
}

// Project the host's normalized free sandbox state. Seeing someone in a
// snapshot must not pin them, register an introduction or expose their save.
export function readExploreWorld(state) {
  const { day, clockMinutes, energy, currentLocationId: locationId } = state;
  const companions = [...new Set(state.companions.map(c => c.idolId))];
  const present = peopleAtFreeLocation(state, locationId, { l1Resolver: resolveRealL1 })
    .map(({ idolId, name, source, activity, entry }) => Object.freeze({
      idolId, name, source, activity, met: entry.met, isProduced: entry.isProduced,
    }));
  return Object.freeze({
    day, clockMinutes, energy, locationId,
    companions: Object.freeze(companions),
    present: Object.freeze(present),
  });
}
