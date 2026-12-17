import { Group } from './vendor/three/build/three.module.js';

// All coordinates are in the exported scene's metres, before the Beat layout.
// The last floor tiles have black baked edges. End the accessible hall before them.
export const endX = 36.6525 - 4.1 / Math.SQRT2;
export const endZ = -17.8625 + 4.1 / Math.SQRT2;
const halfWidth = 1.896;
const potX = 1.43;
const potZ = 0.68;

// Mount once after buildEnvironment. Borrow the existing shaders, lightmaps and
// mesh data. Only the widened end wall needs new geometry. Stage.unload owns it.
export function addHallwayEnds(gltfScene, sceneId) {
    if (!/^env_3d_adv_hallway-(00-00|00-01|01-00)-noon$/.test(sceneId)) return null;
    const name = 'exploration-hallway-ends';
    const existing = gltfScene.getObjectByName(name);
    if (existing) return existing;
    const meshes = [];
    gltfScene.traverse(child => { if (child.isMesh) meshes.push(child); });
    const wall = meshes.find(mesh => mesh.name === 'Geo_roomwall_21');
    const door = meshes.find(mesh => mesh.name === 'Geo_door');
    if (!wall || !door || wall.geometry.attributes.position.count !== 8) return null;
    const panel = wall.geometry.clone();
    const positions = panel.attributes.position;
    // Extend only the two outer jambs. Keep the original opening and door size.
    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        if (Math.abs(x) > 1.5) positions.setX(i, Math.sign(x) * (halfWidth + 0.014));
    }
    panel.computeBoundingBox();
    panel.computeBoundingSphere();
    const wallZ = panel.boundingBox.min.z + wall.position.z;
    const plant = meshes.filter(m => /^Geo_plant3_(std|vgt)/.test(m.name) && m.position.x > 0);
    const pot = plant.find(m => m.name.startsWith('Geo_plant3_std'));
    const notices = meshes.filter(m => /^Geo_(blackboard2|poster|nail)/.test(m.name)
        && Math.abs(m.position.x - 1.58) < 0.05 && Math.abs(m.position.z - 0.5) < 1.81);
    const ends = new Group();
    ends.name = name;
    for (const side of [-1, 1]) {
        const frame = new Group();
        frame.position.set(side * endX, 0, endZ);
        frame.rotation.y = -side * Math.PI / 4;
        ends.add(frame);
        const closure = wall.clone();
        closure.geometry = panel;
        const doors = door.clone();
        closure.position.z -= wallZ;
        doors.position.z -= wallZ;
        frame.add(closure, doors);

        const board = new Group();
        board.position.set(-side * (halfWidth - 1.6 - 0.005), 0, side > 0 ? 5 : 4);
        if (side > 0) board.rotation.y = Math.PI;
        for (const notice of notices) board.add(notice.clone());
        frame.add(board);
        if (pot) for (const source of plant) {
            const copy = source.clone();
            copy.position.x += side * potX - pot.position.x;
            copy.position.z += potZ - pot.position.z;
            frame.add(copy);
        }
    }
    gltfScene.add(ends);
    return ends;
}

