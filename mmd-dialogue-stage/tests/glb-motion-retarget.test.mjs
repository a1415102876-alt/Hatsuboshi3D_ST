import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Euler, Group, Quaternion } from '../vendor/three/build/three.module.js';
import { retargetGlbRotations } from '../glb-motion-retarget.js';

const rotation = (x,y,z) => new Quaternion().setFromEuler(new Euler(x,y,z));
const track = (bone,keys) => ({
    name:`.bones[${bone.name}].quaternion`,
    values:Float32Array.from(keys.flatMap(key=>key.toArray())),
});

// Reference path: accumulate all the offsets and bind rotations for a
// frame, then recover local rotations from the animated world transforms.
function solveFrame(bones,binds,channels,index) {
    const delta = new Map(), rest = new Map(), animated = new Map(), local = new Map();
    for (const bone of bones) {
        const parent = bone.parent;
        const values = channels.get(bone)?.values;
        const offset = new Quaternion();
        if (values && index+3<values.length) offset.fromArray(values,index).normalize();
        delta.set(bone,(delta.get(parent)?.clone() || new Quaternion()).multiply(offset).normalize());
        rest.set(bone,(rest.get(parent)?.clone() || new Quaternion()).multiply(binds.get(bone)).normalize());
        const world = delta.get(bone).clone().multiply(rest.get(bone)).normalize();
        animated.set(bone,world);
        local.set(bone,(animated.get(parent)?.clone() || new Quaternion()).invert().multiply(world).normalize());
    }
    return local;
}

test('GLB rotations match the world-space solver for sparse tracks and unanimated parents',()=>{
    const bones = ['Root','Chest','Shoulder','Hand'].map(name=>Object.assign(new Bone(),{name}));
    const [root,chest,shoulder,hand] = bones;
    root.add(chest);
    chest.add(shoulder);
    shoulder.add(hand);
    const binds = new Map(bones.map((bone,i)=>[bone,rotation(.2+i*.1,-.45*i,.7)]));
    const restPose = bones.map(bone=>({bone,quaternion:binds.get(bone).clone()}));
    // When loading a second clip the model's current pose is already animated.
    for (const bone of bones) bone.quaternion.copy(rotation(1,.1,-.7));
    const channels = new Map([
        [hand,track(hand,[rotation(.5,0,1),rotation(-.4,1,0),rotation(.5,-.7,.31)])],
        [shoulder,track(shoulder,[rotation(-1,1,.12)])],
        [root,track(root,[rotation(.12,.87,.62),rotation(1,.1,.89)])],
    ]);
    const expected = [0,4,8].map(i=>solveFrame(bones,binds,channels,i));
    const boneMap = new Map(bones.map(bone=>[bone.name,bone]).reverse());
    retargetGlbRotations([...channels.values()],boneMap,restPose);
    for (const [bone,{values}] of channels) {
        for (let i=0;i<values.length;i+=4) {
            const q = expected[i/4].get(bone).toArray();
            for (let j=0;j<4;j++) assert.ok(Math.abs(values[i+j]-q[j])<1e-6);
        }
    }
    for (const {bone,quaternion} of restPose) assert.ok(binds.get(bone).equals(quaternion));
});

test('non-skeleton roots, unknown channels and position keys remain independent',()=>{
    const root = new Bone(), container = new Group();
    root.name = container.name = 'Root';
    root.quaternion.copy(rotation(.8,-.9,.1));
    container.add(root);
    const primary = track(root,[new Quaternion()]);
    const other = [track({name:'Missing'},[rotation(.3,.2,.1)]),
        {name:'.bones[Root].position',values:Float32Array.of(1,2,3,4,5,6)}];
    const initial = structuredClone(other);
    retargetGlbRotations([primary,...other],new Map([[root.name,root]]));
    assert.deepEqual(primary.values,Float32Array.from(root.quaternion.toArray()));
    assert.deepEqual(other,initial);
});
