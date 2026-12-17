import assert from 'node:assert/strict';
import test from 'node:test';
import { placements } from '../exploration-campus-space.js';
import { entrances, entryFor } from '../exploration-doors.js';
import { SANDBOX_LOCATIONS } from '../sandbox/sandbox-world.js';
import { exploreLocationId, getExplorePlace } from '../sandbox/explore/places.js';

test('the six connected zones retain sandbox identities regardless of display labels', () => {
  const zones = {
    toschool: 'toschool', courtyard: 'courtyard', schoolgarden: 'inner_garden',
    ground: 'school_ground', rooftop: 'idol_rooftop', hallexterior: 'hall_exterior',
  };
  assert.deepEqual(Object.keys(zones).sort(), Object.keys(placements).sort());
  for (const [zone, locationId] of Object.entries(zones)) {
    const place = getExplorePlace(locationId);
    assert.deepEqual(place, { locationId, sceneId: 'campus', zone, via: '' });
    assert.equal(exploreLocationId(place), locationId);
  }
});

test('all indoor destinations resolve through real door entries and share the two corridor exits', () => {
  const rooms = {
    home_classroom: 'env_3d_adv_classroom-00-00-noon',
    idol_corridor: 'env_3d_adv_corridor-00-00-noon',
    vocal_room: 'env_3d_lesson_vocalroom-00-00-noon',
    visual_room: 'env_3d_lesson_visualroom-00-00-noon',
    dance_room: 'env_3d_lesson_danceroom-00-00-noon',
  };
  for (const [locationId, sceneId] of Object.entries(rooms)) {
    const place = getExplorePlace(locationId);
    const via = locationId === 'idol_corridor' ? 'corridor-a' : 'special';
    assert.deepEqual(place, { locationId, sceneId, zone: '', via });
    assert.ok(entryFor(sceneId, via));
    assert.equal(exploreLocationId({ sceneId }), locationId);
  }
  for (const door of entrances) for (const room of door.rooms) {
    const locationId = exploreLocationId({ sceneId: room.id, via: door.key });
    assert.equal(rooms[locationId], room.id);
  }
  assert.equal(SANDBOX_LOCATIONS.filter(({ id }) => getExplorePlace(id)).length, 11);
});

test('unmapped locations, transit views and catalog variants never imply an arrival', () => {
  for (const id of ['outing_producer_home', 'hall_offstage', 'campus', 'schoolgarden', undefined]) {
    assert.equal(getExplorePlace(id), undefined);
  }
  for (const view of [
    null, {}, { sceneId: 'campus' }, { sceneId: 'campus', zone: 'inner_garden' },
    { sceneId: 'env_3d_adv_vocalroom-00-00-noon' },
    { sceneId: 'env_3d_adv_classroom-00-00-noon', zone: 'toschool' },
  ]) assert.equal(exploreLocationId(view), '');
});
