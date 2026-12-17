import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Vector3 } from '../vendor/three/build/three.module.js';
import { createEnvironmentAO } from '../exploration-ambient.js';

function stage(yaw = 0) {
    const root = new Group();
    root.rotation.y = yaw;
    root.updateMatrixWorld();
    return {root,sceneLightEntries:[
        {position:[0,1,0,1],direction:[1,0,0]},
        {position:[0,0,0,0],direction:[0,-1,-1]},
    ]};
}

test('contact shadows follow the set rotation and ignore local lamps', () => {
    const scene = stage(Math.PI/2);
    scene.root.scale.setScalar(12.5);
    scene.root.updateMatrixWorld();
    const ao = createEnvironmentAO(scene);
    ao.update({x:1,y:1.55,z:2});
    assert.ok(ao.toLight.distanceTo(new Vector3(1,1,0).normalize()) < 1e-6);
    assert.equal(ao.scale,12.5);
    scene.sceneLightEntries.pop();
    const noSun = createEnvironmentAO(scene);
    noSun.update({x:0,y:0,z:0});
    assert.equal(noSun.toLight.length(),0);
});

test('sunlight blends continuously between opposing campus set rotations', () => {
    const spawns = {west:{x:-80,y:1,z:0},east:{x:80,y:1,z:0}};
    const ao = createEnvironmentAO({root:new Group(),space:{spawns},zones:{west:stage(),east:stage(Math.PI)}});
    ao.update(spawns.west);
    assert.ok(ao.toLight.z > 0.7);
    ao.update({x:0,y:1,z:0});
    assert.ok(ao.toLight.y > 0.999);
    ao.update(spawns.east);
    assert.ok(ao.toLight.z < -0.7);
});
