// Saves and schedules use sandbox IDs. Labels and Beat backgrounds differ
// from the connected map, especially for the two gardens and lesson rooms.
const campus = (locationId, zone) => Object.freeze({ locationId, sceneId: 'campus', zone, via: '' });
const room = (locationId, sceneId, via) => Object.freeze({ locationId, sceneId, zone: '', via });

const places = [
  campus('toschool', 'toschool'),
  campus('courtyard', 'courtyard'),
  campus('inner_garden', 'schoolgarden'),
  campus('school_ground', 'ground'),
  campus('idol_rooftop', 'rooftop'),
  campus('hall_exterior', 'hallexterior'),
  room('home_classroom', 'env_3d_adv_classroom-00-00-noon', 'special'),
  room('vocal_room', 'env_3d_lesson_vocalroom-00-00-noon', 'special'),
  room('visual_room', 'env_3d_lesson_visualroom-00-00-noon', 'special'),
  room('dance_room', 'env_3d_lesson_danceroom-00-00-noon', 'special'),
  room('idol_corridor', 'env_3d_adv_corridor-00-00-noon', 'corridor-a'),
];

export function getExplorePlace(locationId) {
  return places.find(place => place.locationId === locationId);
}

// A door selects the arrival pose. Both corridor doors reach one location.
export function exploreLocationId(view) {
  const { sceneId, zone = '' } = view ?? {};
  return places.find(place => place.sceneId === sceneId && place.zone === zone)?.locationId ?? '';
}
