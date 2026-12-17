import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group, Quaternion, QuaternionKeyframeTrack, Vector3 } from '../vendor/three/build/three.module.js';
import { createKotonePhoneGrip, curlGripFingers } from '../exploration-visit-phone.js';

function rig() {
    const model = new Group();
    model.position.set(-3, 0.4, 2);
    model.rotation.y = 1.7;
    const joint = (parent, name, length) => {
        const bone = new Bone();
        bone.name = name;
        bone.position.x = length;
        parent.add(bone);
        return bone;
    };
    const arm = joint(model, 'LeftArm', 0);
    const forearm = joint(arm, 'LeftForeArm', 0.206);
    forearm.rotation.z = Math.PI / 2;
    const hand = joint(forearm, 'LeftHand', 0.202);
    hand.rotation.z = -Math.PI / 2;
    const index = joint(hand, 'LeftHandIndex3', 0.09);
    joint(hand, 'LeftHandPinky2', 0.01);
    const phone = new Group();
    model.add(phone);
    const grip = createKotonePhoneGrip(model, phone);
    // Place an angled display across the index pad in this synthetic pose.
    phone.rotation.set(0.25, -0.35, -0.13);
    phone.position.set(0.312, 0.204, 0.014);
    const tip = () => phone.worldToLocal(index.localToWorld(new Vector3(0.01592, 0.00202, -0.00134)));
    return { arm, forearm, hand, phone, grip, tip };
}

test('screen contact preserves the swipe, wrist orientation and arm lengths across repeated frames', () => {
    const { arm, forearm, hand, grip, tip } = rig();
    const original = tip();
    assert.ok(original.z < -0.005);
    const orientation = hand.getWorldQuaternion(new Quaternion());
    const joints = [arm, forearm, hand];
    const poses = joints.map(bone => bone.quaternion.clone());
    for (let i = 0; i < 3; ++i) {
        grip.apply();
        const point = tip();
        assert.ok(point.z >= 0.005 && point.z < 0.008);
        assert.ok(Math.hypot(point.x - original.x, point.y - original.y) < 1e-7);
        assert.ok(hand.getWorldQuaternion(new Quaternion()).angleTo(orientation) < 1e-6);
        assert.equal(forearm.position.length(), 0.206);
        assert.equal(hand.position.length(), 0.202);
        grip.restore();
        joints.forEach((bone, i) => assert.deepEqual(bone.quaternion.toArray(), poses[i].toArray()));
    }
});

test('the hand moves freely above or beside the phone while putting it away', () => {
    const { grip, phone, tip } = rig();
    for (const delta of [[0, 0, -0.05], [0.1, 0, 0.05]]) {
        phone.position.add(new Vector3(...delta));
        const original = tip();
        grip.apply();
        assert.ok(original.distanceTo(tip()) < 1e-8);
        grip.restore();
    }
});

test('only the two supporting finger joints curl, including the last keyframe', () => {
    const names = ['RightHandIndex2', 'RightHandMiddle2', 'RightHandThumb2', 'LeftHandIndex2', 'RightHandIndex1'];
    const tracks = names.map(name => new QuaternionKeyframeTrack(
        name + '.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]));
    curlGripFingers({ tracks });
    tracks.forEach(({ values }, i) => {
        for (const offset of [0, 4]) {
            const q = new Quaternion().fromArray(values, offset);
            assert.ok(Math.abs(q.length() - 1) < 1e-6);
            assert.ok(i < 2 ? q.z < -0.25 : q.equals(new Quaternion()));
        }
    });
});
