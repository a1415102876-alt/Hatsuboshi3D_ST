import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, PlaneGeometry } from '../vendor/three/build/three.module.js';
import { buildSceneSpace, eyeHeight, indexGround, layoutView, moveView, standingHeight } from '../exploration-scene-space.js';

function floor(root,x,y,z,width=8,depth=8) {
    const plane = new Mesh(new PlaneGeometry(width,depth));
    plane.position.set(x,y,z);
    plane.rotation.x = -Math.PI/2;
    root.add(plane);
    return plane;
}

function stage(root, actor, camera, name = 'env_3d_adv_test-00-00-noon') {
    const layout = { actors:[{position:actor}], camera:{position:camera, forward:[1,0,0]} };
    return { sidecar:{scene:name, layouts:{overview:layout}}, gltf:{scene:root}, layoutId:'overview' };
}

test('ground honors the scene-local floor, upper levels, holes and invisible decor', () => {
    const root = new Group();
    root.position.set(18,-1,-2);
    root.rotation.y = 1.1;
    root.scale.setScalar(12.5);
    floor(root,-70,2,2);
    floor(root,-70,2.6,2);
    floor(root,-60,2,2).visible = false;
    floor(root,20,2,0).name = 'Geo_water';
    const ground = indexGround(root,2);
    assert.ok(Math.abs(ground(-70,2)-2) < 1e-6);
    assert.ok(Math.abs(ground(-70,2,2.63)-2.6) < 1e-6);
    assert.equal(ground(-70,2,2.3),null);
    assert.equal(ground(-60,2),null);
    assert.equal(ground(20,2),null);
    assert.equal(ground(-80,2),null);
});

test('a blocked dialogue camera finds a walkable landing near the actor and keeps the viewing direction', () => {
    const root = new Group();
    floor(root,15,0,12);
    const prop = new Mesh(new BoxGeometry(1,1,1));
    prop.position.set(12,0.5,12);
    root.add(prop);
    const space = buildSceneSpace(stage(root,[15,0,12],[12,1,12]));
    const { x,y,z,yaw } = space.spawn;
    assert.ok(!space.flyOnly && space.clear(x,z));
    assert.ok(Math.abs(y-eyeHeight)<1e-6);
    assert.equal(yaw,Math.PI/2);
    assert.equal(standingHeight(space,12,12,eyeHeight),null);
    assert.equal(standingHeight(space,50,0,eyeHeight),null);
});

test('walking cannot cross an open gap even on a large step, flight is unconstrained', () => {
    const root = new Group();
    floor(root,0,0,0,4,4);
    floor(root,5,0,0,4,4);
    const space = buildSceneSpace(stage(root,[0,0,0],[0,1,0]));
    const p = {...space.spawn};
    moveView(space,p,5,0);
    assert.ok(p.x > 1.8 && p.x <= 2);
    p.fly = true;
    moveView(space,p,3,0,1);
    assert.ok(p.x > 4.8 && Math.abs(p.y-eyeHeight-1)<1e-6);
    assert.ok(Math.abs(standingHeight(space,p.x,p.z,eyeHeight)-eyeHeight)<1e-6);
});

test('overview scenes can start on the actual stage; a set without ground keeps its original camera', () => {
    const root = new Group();
    const scene = stage(root,[3,-32,1],[3,-31,4]);
    const backdrop = buildSceneSpace(scene);
    assert.equal(backdrop.flyOnly,true);
    assert.deepEqual(backdrop.spawn,layoutView(scene.sidecar.layouts.overview));
    floor(root,0,0,0,12,12);
    const space = buildSceneSpace(scene);
    assert.ok(!space.flyOnly && Math.abs(space.spawn.y-eyeHeight)<1e-6);
});

test('the gate opens to a walkable path but flying outside the paving cannot turn into walking', () => {
    const space = buildSceneSpace(stage(new Group(),[0,0,0],[0,1,0],'env_3d_adv_toschool-00-00-noon'));
    const pose = {...space.spawn};
    moveView(space,pose,24,0);
    assert.ok(pose.z < -18);
    moveView(space,pose,-40,0);
    assert.ok(pose.z < 5.78);
    assert.equal(standingHeight(space,pose.x,15,pose.y),null);
});
