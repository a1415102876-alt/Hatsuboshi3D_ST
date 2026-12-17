import { Vector3 } from './vendor/three/build/three.module.js';

// Contact rays only travel a few centimetres. Use the local mixed sun for
// each set, and blend directions on the paths between rotated campus sets.
export function createEnvironmentAO(active) {
    const lights = [];
    for (const [key, stage] of Object.entries(active.zones || {single:active})) {
        const light = stage.sceneLightEntries.find(entry => entry.position[3] === 0);
        if (!light) continue;
        const direction = new Vector3().fromArray(light.direction).negate().transformDirection(stage.root.matrixWorld);
        lights.push({direction,anchor:active.space?.spawns?.[key]});
    }
    const toLight = new Vector3();
    return {
        scale:active.root.scale.x, radius:0.6, strength:2.15, toLight,
        update({x,y,z}) {
            toLight.set(0,0,0);
            for (const {direction,anchor} of lights) {
                if (!anchor) return toLight.copy(direction);
                const d2 = (x-anchor.x)**2 + (y-anchor.y)**2 + (z-anchor.z)**2;
                toLight.addScaledVector(direction,1/(100+d2)**2);
            }
            toLight.normalize();
        },
    };
}
