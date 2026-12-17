import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Mesh, BoxGeometry, BufferGeometry, Float32BufferAttribute } from '../vendor/three/build/three.module.js';
import { projectCollider, createWalkSpace, buildWalkSpace, WALK_RADIUS } from '../scene-collision.js';

const data = JSON.parse(readFileSync(new URL('../scene-colliders.json', import.meta.url)));
const room = 'env_3d_adv_classroom-00-00-noon';

test('covers the player library and excludes postprocessing volumes', () => {
    const library = JSON.parse(readFileSync(new URL('../library.json', import.meta.url)));
    assert.equal(data.space, 'gltf-metres-y-up');
    for (const entry of library.scenes) assert.ok(Array.isArray(data.scenes[entry.sourceScene]), entry.sourceScene);
    for (const shape of Object.values(data.scenes).flat()) {
        assert.doesNotMatch(shape.path, /Lighting&PostEffects|PostEffect_Scene/);
        if (shape.type === 'mesh') {
            assert.ok(shape.indices.length > 0 && shape.indices.length % 3 === 0);
            assert.ok(shape.indices.every(i => i >= 0 && i < shape.vertices.length));
        }
        const body = projectCollider(shape);
        if (body) assert.ok([body.x0,body.x1,body.z0,body.z1,body.radius].every(Number.isFinite));
    }
    assert.equal(data.scenes[room].length, 5);
});

test('long movement stops at thin walls and slides along them', () => {
    const shape = projectCollider({ type:'box', center:[0,1,0], halfAxes:[[0.005,0,0],[0,1,0],[0,0,8]] });
    const walk = createWalkSpace([shape]);
    const [x,z] = walk.move(-3,0,20,4);
    assert.ok(Math.abs(x + WALK_RADIUS + 0.005) < 1e-5);
    assert.ok(Math.abs(z - 4) < 1e-5);
    assert.ok(walk.clear(x,z));
});

test('diagonal boxes preserve open corners and capsules keep round ends', () => {
    const wall = projectCollider({type:'box', center:[0,1,0], halfAxes:[[1,0,1],[0,1,0],[-0.1,0,0.1]]});
    const walk = createWalkSpace([wall]);
    assert.ok(walk.clear(-0.9,0.9));
    assert.ok(!walk.clear(0.5,0.5));
    const capsule = projectCollider({type:'capsule', start:[0,0.3,0], end:[1,0.3,0], radius:0.3});
    const caps = createWalkSpace([capsule]);
    assert.ok(!caps.clear(1.4,0.2));
    assert.ok(caps.clear(1.5,0.5));
    assert.equal(projectCollider({type:'sphere', center:[0,3,0], radius:0.5}), null);
});

test('classroom uses the actual purifier mesh and ignores the offset source box', () => {
    const root = new Group();
    root.scale.setScalar(12.5);
    root.rotation.y = 1.2;
    root.position.set(1,2,3);
    const purifier = new Mesh(new BoxGeometry(0.4,0.65,0.35));
    purifier.name = 'Geo_aircleaner0';
    purifier.position.set(-0.52,0.32,-4.26);
    root.add(purifier);
    const space = buildWalkSpace(root,room,data.scenes[room]);
    assert.ok(space.clear(0.37,0));
    assert.ok(!space.clear(-0.52,-4.26));
    assert.ok(!space.bodies.some(body => body.label.includes('_aircleaner0 Variant')));
    assert.ok(!space.clear(-0.15,3.8));
    assert.ok(space.move(0,0,0,-20)[1] >= -5.04 + WALK_RADIUS - 1e-6);
});

test('mesh fallback blocks a bare wall and leaves the opening and overhead beam clear', () => {
    const root = new Group();
    for (const x of [-2, 2]) {
        const panel = new Mesh(new BoxGeometry(2.8, 3, 0.03));
        panel.position.set(x,1.5,0);
        root.add(panel);
    }
    const beam = new Mesh(new BoxGeometry(7,0.5,0.2));
    beam.position.set(0,2.75,0);
    root.add(beam);
    const space = buildWalkSpace(root, 'unconfigured', []);
    assert.ok(space.move(2,-3,0,7)[1] < -0.25);
    assert.ok(space.move(0,-3,0,7)[1] > 3.99);
});

test('compact preview keeps the rotated fence outline and skips foliage on an elevated floor', () => {
    const root = new Group();
    root.scale.setScalar(12.5);
    root.rotation.y = 0.9;
    const fence = new Mesh(new BoxGeometry(1.8,1.1,0.08,24,10,3));
    fence.name = 'Geo_fence0_LOD0';
    fence.position.y = 3.55;
    fence.rotation.y = Math.PI / 4;
    const plant = new Mesh(new BoxGeometry(0.6,0.75,0.6));
    plant.name = 'Geo_plant0_LOD0';
    plant.position.set(3,3.4,0);
    root.add(fence,plant);
    const full = buildWalkSpace(root,'preview',[],true,3);
    const compact = buildWalkSpace(root,'preview',[],true,3,true);
    assert.ok(full.bodies.length > 500);
    assert.equal(compact.bodies.length,1);
    assert.ok(!compact.clear(0.5,-0.5));
    assert.ok(compact.clear(0.5,0.5));
    assert.ok(!full.clear(2.7,0));
    assert.ok(compact.clear(2.7,0));
    assert.equal(buildWalkSpace(root,'preview',[],true,0,true).bodies.length,0);
});

test('compact preview keeps a passage between detailed posts of the same mesh', () => {
    const root = new Group();
    const vertices = [];
    for (const x of [-0.85,0.85]) {
        const post = new BoxGeometry(0.5,2,0.2,10,20,4).toNonIndexed();
        post.translate(x,1,0);
        vertices.push(...post.attributes.position.array);
    }
    const beam = new BoxGeometry(2.2,0.3,0.2).toNonIndexed();
    beam.translate(0,2.15,0);
    vertices.push(...beam.attributes.position.array);
    const gate = new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(vertices,3)));
    gate.name = 'Geo_wall0';
    root.add(gate);
    const compact = buildWalkSpace(root,'preview',[],true,0,true);
    assert.ok(compact.bodies.length < 50);
    assert.ok(compact.move(0,-2,0,4)[1] > 1.99);
    for (const x of [-0.85,0.85]) assert.ok(compact.move(x,-2,0,4)[1] < -0.3);
});

test('a cached bounding box rejects overhead geometry before reading any vertices', () => {
    const root = new Group();
    const geometry = new BoxGeometry(20,1,5);
    geometry.computeBoundingBox();
    geometry.attributes.position.getX = () => assert.fail('unexpected vertex read');
    const beam = new Mesh(geometry);
    beam.position.y = 4;
    root.add(beam);
    assert.deepEqual(buildWalkSpace(root,'preview',[],true,0,true).bodies,[]);
});

test('clip sloped sides to walking height before grouping coincident outlines', () => {
    const root = new Group();
    const vertices = [
        -3,0,0,  -3,10,0,  3,10,0,
         3,0,0,   3,10,0, -3,10,0,
    ];
    const sides = new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(vertices,3)));
    root.add(sides);
    const space = buildWalkSpace(root,'preview',[],true,0,true);
    assert.ok(!space.clear(-2.5,0) && !space.clear(2.5,0));
    assert.ok(space.clear(0,0));
});
