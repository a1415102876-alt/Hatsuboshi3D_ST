import { Quaternion } from './vendor/three/build/three.module.js';

// MMD offsets accumulate before the world bind rotations. If D is the
// parent's accumulated offset, P and B are the parent and bone world binds,
// and Q is this key, the local rotation is (D P)^-1 (D Q B) = P^-1 Q B.
// D cancels even for sparse tracks, so each key can be converted on its own.
export function retargetGlbRotations(tracks, boneMap, restPose) {
    const bindings = new Map((restPose || []).map(entry => [entry.bone, entry.quaternion]));
    const identity = new Quaternion();
    const world = new Map();
    // A GLB container can have the same name as a bone. Only walk real
    // skeleton parents, never a same-name lookup back to the root itself.
    const parentOf = bone => bone.parent && boneMap.get(bone.parent.name) === bone.parent ? bone.parent : null;
    function worldBind(bone) {
        if (!bone) return identity;
        if (world.has(bone)) return world.get(bone);
        const rotation = worldBind(parentOf(bone)).clone().multiply(bindings.get(bone) || bone.quaternion).normalize();
        world.set(bone, rotation);
        return rotation;
    }

    const inverse = new Quaternion(), key = new Quaternion();
    for (const {name, values} of tracks) {
        const match = /^\.bones\[([^\]]+)\]\.quaternion$/.exec(name);
        const bone = match && boneMap.get(match[1]);
        if (!bone) continue;
        const bind = worldBind(bone);
        inverse.copy(worldBind(parentOf(bone))).invert();
        for (let i = 0; i + 3 < values.length; i += 4) {
            key.fromArray(values, i).normalize().premultiply(inverse).multiply(bind).normalize().toArray(values, i);
        }
    }
}
