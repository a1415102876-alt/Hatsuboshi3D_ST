import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group } from '../vendor/three/build/three.module.js';
import { clearSegment } from '../exploration-roam.js';
import { createWalkSpace } from '../scene-collision.js';
import { createVisitRoutine } from '../exploration-visit-routine.js';
import { seatClearance } from '../exploration-visit-approach.js';
import { buildCourtyardSpace } from '../exploration-courtyard-space.js';
import { courtyardLayout, courtyardScene, courtyardWalk } from '../exploration-courtyard.js';

const shapes=JSON.parse(readFileSync(new URL('../scene-colliders.json',import.meta.url))).scenes[courtyardScene];
const layout=courtyardLayout(shapes);
const walk=buildCourtyardSpace(new Group(),shapes);
const space=createWalkSpace(walk.bodies,.28);
const distance=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);

function fixture() {
    const player={...layout.player};
    const k={...layout.seat,mode:'phone'},m={...layout.misuzu,mode:'idle'};
    let seed=321;
    const random=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
    const routine=createVisitRoutine({walk,space,k,m,player,layout,seat:layout.seat,standDuration:1.38,lookDuration:1.1,random});
    routine.begin(true);
    return {player,k,m,routine};
}

test('the courtyard derives usable inward-facing seats from the exported benches',()=>{
    assert.equal(layout.seats.length,14);
    assert.equal(layout.spots.length,15);
    for (const p of layout.seats) {
        assert.ok(p.x*Math.sin(p.yaw)+p.z*Math.cos(p.yaw)<-18);
        const x=p.x+seatClearance*Math.sin(p.yaw), z=p.z+seatClearance*Math.cos(p.yaw);
        assert.ok(space.clear(x,z));
        assert.ok(!space.clear(p.x,p.z));
    }
    assert.ok(walk.clear(layout.player.x,layout.player.z));
    assert.ok(space.clear(layout.misuzu.x,layout.misuzu.z));
});

test('outdoor routes can cross the full plaza without cutting through the centre',()=>{
    const clear=(x,z)=>space.clear(x,z) && (Math.abs(x)>5.8 || Math.abs(z)>5.8);
    const path=courtyardWalk(clear,[0,17],[0,-17]);
    assert.ok(path.length>1);
    assert.deepEqual(path.at(-1),[0,-17]);
    let from=[0,17];
    for (const point of path) {
        assert.ok(clearSegment(clear,from,point));
        from=point;
    }
});

test('the first ambient exchange stays on the bench and can be joined or interrupted',()=>{
    const {k,m,player,routine}=fixture();
    assert.equal(routine.audience(),null);
    assert.match(routine.activity('fktn'),/中庭长椅/);
    let first;
    for (let i=0;i<65;i++) first=routine.tick(.05) || first;
    assert.equal(first.id,'fktn');
    assert.match(first.text,/中庭/);
    assert.equal(k.mode,'sit');
    assert.equal(k.yaw,layout.seat.yaw);
    assert.equal(distance(k,layout.seat),0);
    Object.assign(player,{x:14.26,z:8.52});
    assert.equal(routine.audience(),'both');
    routine.engage('both');
    assert.equal(routine.tick(.05),undefined);
    assert.equal(k.mode,'sit');
    assert.equal(m.mode,'idle');
    assert.ok(!routine.active(k) && !routine.active(m));
});

test('long courtyard visits change benches and keep the phone and movement context outdoors',()=>{
    const {routine,k,m}=fixture();
    const seats=new Set();
    let walking=false;
    for (let i=0;i<8400;i++) {
        routine.tick(.05);
        assert.ok(distance(k,m)>.69);
        if (k.mode==='walk') {
            walking=true;
            assert.doesNotMatch(routine.activity('fktn'),/教室|折椅/);
        }
        if (k.mode==='phone') {
            const seat=layout.seats.find(p=>distance(k,p)<.01);
            assert.ok(seat);
            assert.equal(seat.yaw,k.yaw);
            seats.add(seat);
        }
    }
    assert.ok(walking && seats.size>=2);
    routine.reset();
    Object.assign(k,layout.seat,{mode:'phone'});
    routine.begin(true);
    assert.equal(k.mode,'phone');
    assert.equal(routine.audience(),null);
});
