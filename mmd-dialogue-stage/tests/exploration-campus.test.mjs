import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Matrix4, Mesh, PlaneGeometry } from '../vendor/three/build/three.module.js';
import { assembleCampus, placements } from '../exploration-campus-space.js';
import { trimSheet } from '../exploration-campus-parts.js';
import { eyeHeight, moveView, standingHeight } from '../exploration-scene-space.js';
import { campusLocation } from '../exploration-campus-map.js';

// Exercise the combined sampler in a checkout without the optional GLB
// mirror. Supply just the two pieces needed for a deck and a roof.
function campus() {
    const parts = {};
    for (const [key,{x,y,z,yaw}] of Object.entries(placements)) {
        const parent = new Group();
        parent.position.set(x,y,z);
        parent.rotation.y = yaw;
        const part = parts[key] = new Group();
        parent.add(part);
    }
    const bridge = new Mesh(new PlaneGeometry(6.48,65.095).rotateX(-Math.PI/2));
    bridge.name = 'Geo_bridge0';
    parts.courtyard.add(bridge);
    const roof = new Mesh(new PlaneGeometry(24,40).rotateX(-Math.PI/2));
    parts.rooftop.add(roof);
    return assembleCampus(parts,{});
}

// Follow the paving around the flower beds, in both directions.
function arc(degrees) {
    return Array.from({length:Math.abs(degrees)/5+1},(_,i) => {
        const t = i*Math.sign(degrees)*Math.PI/36;
        return [1+40*Math.sin(t),-108+40*Math.cos(t)];
    });
}
const routes = {
    courtyard:[...arc(-45),[-8,-99]],
    ground:[...arc(-90),[-68,-102],[-72,-102],[-175,-49]],
    hallexterior:[...arc(-135),[-34.41658,-137.15616],[-87.08694,-185.41747]],
    schoolgarden:[...arc(90),[70,-102],[94,-94],[97,-109],[112.9,-109]],
    rooftop:[...arc(90),[63.4,-102],[63.4,-57.4]],
};

function follow(space,from,points,to) {
    const pose = {...from};
    for (const [x,z] of [...points,[to.x,to.z]]) {
        pose.yaw = Math.atan2(x-pose.x,pose.z-z);
        moveView(space,pose,Math.hypot(x-pose.x,z-pose.z),0);
        assert.ok(Math.hypot(pose.x-x,pose.z-z)<1e-5,'Blocked near '+[pose.x,pose.z]+' approaching '+[x,z]);
    }
    assert.ok(Math.abs(pose.y-to.y)<1e-5);
}

test('all six travel points match the floor and are connected by walking', t => {
    const {space,dispose} = campus();
    t.after(dispose);
    const names = {toschool:'正门',courtyard:'中庭',ground:'操场',schoolgarden:'花园',rooftop:'天台',hallexterior:'礼堂'};
    for (const [key,spawn] of Object.entries(space.spawns)) {
        assert.equal(campusLocation(spawn),names[key]);
        assert.ok(Math.abs(standingHeight(space,spawn.x,spawn.z)-spawn.y)<1e-6);
        if (key==='toschool') continue;
        follow(space,space.spawn,routes[key],spawn);
        follow(space,spawn,[...routes[key]].reverse(),space.spawn);
    }
    const west = {x:-103,z:2,y:eyeHeight};
    const east = {x:63,z:2,y:eyeHeight};
    follow(space,west,[],east);
});

test('walls, closed buildings, river and level changes stop a walking camera', t => {
    const {space,dispose} = campus();
    t.after(dispose);
    for (const [x,z] of [[1,-84],[-56,-72],[-80,-158],[-150,-242],[84,-120],[1,-401]]) {
        assert.equal(space.sample(x,z),null,'Expected solid or water at '+[x,z]);
    }
    assert.equal(space.sample(69.4,-57.4,3),null);
    assert.equal(space.sample(1,-68,12.8),null);
    assert.equal(space.sample(1,-68,3),3);
    const pose = {...space.spawn,yaw:0};
    moveView(space,pose,115,0);
    assert.ok(pose.z < -70 && pose.z >= -74);
    assert.equal(pose.y,eyeHeight+3);
});

test('trimming the original sheets preserves UVs and never mutates shared geometry', () => {
    const original = new PlaneGeometry(10,10).rotateX(-Math.PI/2);
    original.setAttribute('uv1',original.attributes.uv.clone());
    const mesh = new Mesh(original);
    trimSheet(mesh,new Matrix4().makeTranslation(8,0,0),[5,10,-2,3]);
    assert.notEqual(original,mesh.geometry);
    const {position,uv,uv1} = mesh.geometry.attributes;
    assert.equal(original.attributes.position.count,4);
    assert.ok(position.count>=6);
    for (let i=0;i<position.count;i++) {
        const x = position.getX(i);
        assert.ok(x>=-3 && x<=2 && position.getZ(i)>=-2 && position.getZ(i)<=3);
        assert.ok(Math.abs(uv.getX(i)-(.5+x/10))<1e-6);
        assert.equal(uv1.getX(i),uv.getX(i));
    }
});
