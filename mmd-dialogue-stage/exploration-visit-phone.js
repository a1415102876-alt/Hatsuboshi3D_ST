import { MathUtils, Matrix4, Quaternion, Vector3 } from './vendor/three/build/three.module.js';

// Surface samples from the fktn-casl hand mesh, in each phalanx's local mm.
// The index pad taps the glass, the curled little finger can catch the rim.
const contacts = {
    LeftHandIndex3: [[16.55, 2.37, 0.32], [15.92, 2.02, -1.34], [15.91, 0.31, 0.32]],
    LeftHandPinky2: [[4.33, 0.62, -3.24], [10.11, 0.65, -3.27], [1.67, 2.18, 0.32]],
};

// Bend the two supporting fingers onto the back of the case. Only edit
// the cloned seated tracks so the mixer also handles releasing the grip.
export function curlGripFingers(clip) {
    const curl = new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), 0.56);
    const pose = new Quaternion();
    for (const { name, values } of clip.tracks) {
        if (!/^RightHand(Index|Middle)2\.quaternion$/.test(name)) continue;
        for (let i = 0; i < values.length; i += 4) {
            pose.fromArray(values, i).premultiply(curl).normalize().toArray(values, i);
        }
    }
}

export function createKotonePhoneGrip(model, phone) {
    // RightHand1_I is missing from the VMD. Fit the case between the thumb
    // and the curled fingers of phonetalk-001 in RightHand space (+Z = glass).
    phone.position.set(-0.145403, 0.018589, -0.037886);
    phone.quaternion.set(-0.476581, 0.520652, 0.422341, 0.568701).normalize();

    const hand = model.getObjectByName('LeftHand');
    const forearm = hand?.parent, arm = forearm?.parent;
    if (forearm?.name !== 'LeftForeArm' || arm?.name !== 'LeftArm') return null;
    const probes = Object.entries(contacts).map(([name, points]) => ({
        bone: model.getObjectByName(name),
        points: points.map(p => new Vector3(...p).multiplyScalar(0.001)),
    }));
    if (probes.some(probe => !probe.bone)) return null;

    const inverse = new Matrix4(), local = new Matrix4(), sample = new Vector3();
    const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();
    const axis = new Vector3(), bend = new Vector3(), offset = new Vector3();
    const parent = new Quaternion(), turn = new Quaternion(), orientation = new Quaternion();
    const upperPose = new Quaternion(), lowerPose = new Quaternion(), handPose = new Quaternion();
    let adjusted = false;

    function clearance() {
        phone.updateWorldMatrix(true, false);
        inverse.copy(phone.matrixWorld).invert();
        let push = 0;
        for (const { bone, points } of probes) {
            bone.updateWorldMatrix(true, false);
            local.multiplyMatrices(inverse, bone.matrixWorld);
            for (const point of points) {
                const { x, y, z } = sample.copy(point).applyMatrix4(local);
                // The case is 71.6 x 141.9 mm. Ease out beside its edges.
                const edge = Math.max(Math.abs(x) - 0.036, Math.abs(y) - 0.071);
                const weight = 1 - MathUtils.smoothstep(edge, 0.007, 0.019);
                push = Math.max(push, (0.00545 - z) * weight);
            }
        }
        return Math.min(push, 0.03);
    }

    function rotateToward(joint, from, to) {
        joint.parent.getWorldQuaternion(parent).invert();
        from.normalize().applyQuaternion(parent);
        to.normalize().applyQuaternion(parent);
        joint.quaternion.premultiply(turn.setFromUnitVectors(from, to));
    }

    function apply() {
        const push = clearance();
        if (!push) return;
        arm.getWorldPosition(shoulder);
        forearm.getWorldPosition(elbow);
        hand.getWorldPosition(wrist);
        const upper = shoulder.distanceTo(elbow), lower = elbow.distanceTo(wrist);
        offset.setFromMatrixColumn(phone.matrixWorld, 2).multiplyScalar(push);
        axis.subVectors(wrist, shoulder).add(offset);
        const distance = MathUtils.clamp(axis.length(), Math.abs(upper - lower) + 1e-6, upper + lower - 1e-6);
        axis.normalize();
        // Solve the two links in the original elbow plane, keeping the
        // authored hand orientation and the motion parallel to the screen.
        bend.subVectors(elbow, shoulder);
        bend.addScaledVector(axis, -bend.dot(axis));
        if (bend.lengthSq() < 1e-10) return;
        const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
        bend.setLength(Math.sqrt(Math.max(0, upper * upper - along * along))).addScaledVector(axis, along);
        upperPose.copy(arm.quaternion);
        lowerPose.copy(forearm.quaternion);
        handPose.copy(hand.quaternion);
        hand.getWorldQuaternion(orientation);
        rotateToward(arm, elbow.sub(shoulder), bend);
        forearm.getWorldPosition(elbow);
        hand.getWorldPosition(wrist);
        rotateToward(forearm, wrist.sub(elbow), axis.multiplyScalar(distance).add(shoulder).sub(elbow));
        hand.quaternion.copy(forearm.getWorldQuaternion(parent).invert()).multiply(orientation);
        adjusted = true;
    }

    function restore() {
        // The mixer can skip writing constant channels on the next frame.
        if (!adjusted) return;
        arm.quaternion.copy(upperPose);
        forearm.quaternion.copy(lowerPose);
        hand.quaternion.copy(handPose);
        adjusted = false;
    }
    return { apply, restore };
}
