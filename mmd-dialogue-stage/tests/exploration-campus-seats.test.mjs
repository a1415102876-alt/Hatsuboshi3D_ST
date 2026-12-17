import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group } from '../vendor/three/build/three.module.js';
import { buildCampusSpace } from '../exploration-campus-space.js';
import { buildCourtyardSpace } from '../exploration-courtyard-space.js';
import { createCampusRoutes } from '../exploration-campus-routes.js';
import { campusSeats, seatApproach } from '../exploration-campus-seats.js';
import { courtyardScene } from '../exploration-courtyard.js';
import { seatClearance } from '../exploration-visit-approach.js';
import { clearSegment } from '../exploration-roam.js';

const shapes = JSON.parse(readFileSync(new URL('../scene-colliders.json',import.meta.url))).scenes[courtyardScene];
const space = buildCampusSpace({
    bowl:buildCourtyardSpace(new Group(),shapes),
    gate:{spawn:{}},roof:{spawn:{}},bridge:{sample(){}},trunks:[],
});
const benches = campusSeats(shapes,space);
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

test('fourteen exported benches each have two distinct inward-facing seats and walkable standing marks',()=>{
    assert.equal(benches.length,14);
    assert.equal(new Set(benches.map(b=>b.id)).size,14);
    for (const {slots} of benches) {
        assert.equal(slots.length,2);
        assert.ok(distance(...slots)>.83);
        for (const {x,y,z,yaw,front} of slots) {
            assert.equal(y,-1.83);
            assert.equal(space.sample(x,z),null);
            assert.equal(space.sample(front.x,front.z,y),front.y);
            assert.ok(Math.abs(distance({x,z},front)-seatClearance)<1e-6);
            assert.ok((x-1)*Math.sin(yaw)+(z+108)*Math.cos(yaw)<-18);
        }
    }
});

test('short benches use one centred seat and blocked standing marks are excluded',()=>{
    const box = {type:'box',path:'bench',center:[0,.5,0],halfAxes:[[.5,0,0],[0,.5,0],[0,0,.3]]};
    const [bench] = campusSeats([box,{...box,path:'lamp'}],space);
    assert.equal(bench.slots.length,1);
    assert.ok(distance(bench.slots[0],{x:.67,z:-108})<1e-6);
    assert.deepEqual(campusSeats([box],{sample:()=>null}),[]);
});

test('all courtyard residents can reach the same bench, detouring around obstacles when needed',()=>{
    const actors = createCampusRoutes(space,['fktn','shro','ssmk'].map(id=>({id})));
    assert.equal(actors.length,3);
    const slot = benches[0].slots[0];
    for (const actor of actors) assert.deepEqual(seatApproach(space,actor,slot),[slot.front]);
    const actor = actors[0];
    const blocked = {sample:(x,z,y)=>Math.abs(x+12)<1 && Math.abs(z+110)<2 ? null : space.sample(x,z,y)};
    const path = seatApproach(blocked,actor,slot);
    assert.ok(path.length>1);
    assert.deepEqual(path.at(-1),slot.front);
    let from = actor;
    for (const to of path) {
        assert.ok(clearSegment((x,z)=>blocked.sample(x,z,from.y)===to.y,[from.x,from.z],[to.x,to.z]));
        from = to;
    }
    const wall = {sample:(x,z,y)=>Math.abs(x+12)<1 && Math.abs(z+110)<30 ? null : space.sample(x,z,y)};
    assert.equal(seatApproach(wall,actor,slot),null);
    assert.equal(seatApproach(space,{...actor,y:3},slot),null);
});
