import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh } from '../vendor/three/build/three.module.js';
import { createWalkSpace } from '../scene-collision.js';
import { buildCourtyardSpace } from '../exploration-courtyard-space.js';

const shapes = JSON.parse(readFileSync(new URL('../scene-colliders.json', import.meta.url)))
    .scenes['env_3d_adv_courtyard-00-00-noon'];

test('courtyard rim contains large steps, including tile joins and the four stairways', () => {
    const walk = buildCourtyardSpace(new Group(), shapes);
    const space = createWalkSpace(walk.bodies, .28);
    for (let i=0; i<136; i++) {
        const a = 2*Math.PI*i/136, x = Math.cos(a), z = Math.sin(a);
        for (const r of [12,15,17.5]) assert.ok(space.clear(x*r,z*r));
        const end = walk.move(x*15,z*15,x*20,z*20);
        assert.ok(walk.clear(...end));
        assert.ok(Math.hypot(...end) < 19.01);
        assert.ok(!space.clear(x*20,z*20));
        assert.ok(!walk.clear(x*100,z*100));
    }
    assert.ok(walk.clear(0,18.85));
});

test('the fourteen exported bench footprints remain solid with space to stand in front', () => {
    const walk = buildCourtyardSpace(new Group(), shapes);
    const space = createWalkSpace(walk.bodies,.28);
    assert.equal(walk.bodies.filter(body => body.source === 'unity').length, 14);
    for (const {center:[x,,z], halfAxes} of shapes) {
        const [dx,,dz] = halfAxes[2], length = Math.hypot(dx,dz);
        const fx = dx/length, fz = dz/length;
        assert.ok(!walk.clear(x,z));
        assert.ok(space.clear(x+fx*.74,z+fz*.74));
        const [u,v] = walk.move(x+fx*.74,z+fz*.74,-fx,-fz);
        assert.ok((u-x)*fx+(v-z)*fz >= length+walk.radius-1e-6);
    }
});

test('stage panels merge in scene space, leaving a gap to the tripods and ignoring elevated props', () => {
    const root = new Group();
    root.position.set(5,2,-8);
    root.rotation.y = 1.4;
    root.scale.setScalar(12.5);
    function box(name,x,z,w,h,d,y=0) {
        const mesh = new Mesh(new BoxGeometry(w,h,d));
        mesh.name = name;
        mesh.position.set(x,y+h/2,z);
        root.add(mesh);
    }
    box('Geo_base0',-.5,1,1,.51,1);
    box('Geo_base0_1',.5,1,1,.51,1);
    box('Geo_base0_36',5.4,3.7,.6,1.6,.7);
    box('Geo_pushcar0',-2,-3.5,.9,.3,.7);
    box('Geo_street1',18.41,1.68,.45,3.9,.45);
    box('Geo_street1_1',12,0,.45,3.9,.45,4.8);
    const walk = buildCourtyardSpace(root);
    assert.equal(walk.bodies.filter(body => body.label === 'Geo_base0').length,1);
    for (const p of [[0,1],[5.4,3.7],[-2,-3.5],[18.41,1.68]]) assert.ok(!walk.clear(...p));
    assert.ok(walk.clear(3,2));
    assert.ok(walk.clear(12,0));
    assert.ok(walk.move(0,4,0,-10)[1] > 1.75);
});

test('the pool blocks the water between both banks without closing the backstage lane', () => {
    const root = new Group();
    const points = [];
    for (let i=-8; i<=8; i++) {
        const angle = i*Math.PI/18;
        for (const r of [5.25,7.89,19.3]) points.push(r*Math.sin(angle),.4,-r*Math.cos(angle));
    }
    const mesh = new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(points,3)));
    mesh.name = 'Geo_uv1';
    root.add(mesh);
    const walk = buildCourtyardSpace(root);
    for (const p of [[0,-6.7],[4.3,-4.3],[-4.3,-4.3]]) assert.ok(!walk.clear(...p));
    assert.ok(walk.clear(0,-3));
    assert.ok(walk.clear(0,-9.3));
    assert.ok(walk.move(0,-9.3,0,12)[1] < -8.1);
});
