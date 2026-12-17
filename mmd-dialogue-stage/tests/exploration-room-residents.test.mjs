import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group } from '../vendor/three/build/three.module.js';
import { buildWalkSpace } from '../scene-collision.js';
import { entrances, nearbyDoor } from '../exploration-doors.js';
import { eyeHeight, moveView, standingHeight } from '../exploration-scene-space.js';
import { lessonFor } from '../exploration-lesson-event.js';
import { createRoomResidents } from '../exploration-room-residents.js';

const read = path => JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const roster = read('library.json').idols;
const shapes = read('scene-colliders.json').scenes;
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const first = entrances[0].rooms[0];

function roomAt(door=entrances[0],room=first) {
    const {id:sceneId,spawn} = room;
    const lesson = lessonFor(sceneId);
    const space = {...buildWalkSpace(new Group(),sceneId,shapes[sceneId]),floor:0,spawn};
    const residents = createRoomResidents({sceneId,space,roster,lesson,via:door.key});
    space.clearStep = residents.clearStep;
    return {...residents,space,player:{...spawn}};
}

function run(room,seconds) {
    for (let i=0; i<seconds*20; ++i) room.tick(.05,room.player);
}

test('all indoor destinations, including both corridor doors, place distinct actors away from the entrance', () => {
    for (const door of entrances) for (const room of door.rooms) {
        const {actors,sync,player,space} = roomAt(door,room);
        assert.equal(actors.length,0);
        sync(roster.slice(0,4).map(person=>({id:person.id,mode:'idle'})),player);
        assert.equal(actors.length,4,room.id);
        assert.equal(actors.filter(a=>a.practicing).length,lessonFor(room.id) ? 1 : 0);
        for (const a of actors) {
            assert.equal(a.zone,'lesson');
            assert.equal(a.ready,false);
            assert.equal(standingHeight(space,a.x,a.z,player.y),a.y+eyeHeight);
            assert.ok(distance(a,player)>1.15 && distance(a,player)<8);
            assert.equal(nearbyDoor(room.id,{x:a.x,y:a.y+eyeHeight,z:a.z}),undefined);
            assert.ok(actors.every(b=>a===b || distance(a,b)>1));
        }
    }
});

test('reconciling rows keeps model references and practice progress and returns only departures', () => {
    const room = roomAt();
    const {actors,player,sync} = room;
    const row = {id:'hmsz',mode:'practice'};
    const idle = {id:'fktn',mode:'idle'};
    sync([idle,row,row,{id:'absent'}],player);
    const [first,other] = actors;
    assert.equal(actors.length,2);
    assert.equal(first.id,row.id);
    first.ready = true;
    run(room,17);
    assert.deepEqual(sync([row,idle],player),[]);
    run(room,1);
    assert.equal(first.activity,'短暂休息');
    assert.deepEqual(sync([row],player),[other]);
    assert.equal(room.actors,actors);
    assert.equal(actors[0],first);
    assert.equal(first.ready,true);
    for (const mode of ['waiting','appointment','companion','seekPlayer','meet','together']) {
        sync([{...row,mode,activity:'有安排'}],player);
        run(room,1);
        assert.equal(first.practicing,false);
        assert.equal(first.activity,'有安排');
    }
    assert.deepEqual(sync([],player),[first]);
    assert.equal(actors.length,0);
});

test('companions and visitors approach on foot, leaving room to pass and following a moving player', () => {
    for (const door of entrances.slice(1)) {
        const room = roomAt(door,door.rooms[0]);
        const {actors,player,sync,space} = room;
        sync([{id:'hmsz',mode:'companion'},{id:'fktn',mode:'seekPlayer'}],player);
        for (const a of actors) a.ready = true;
        run(room,4);
        assert.ok(actors.every(a=>distance(a,player)<1.8));
        const initialX = player.x;
        moveView(space,player,6,0);
        assert.ok(Math.abs(initialX-player.x)>5.9);
        run(room,1);
        assert.ok(actors.some(a=>a.mode==='walk' && a.speed>0));
        run(room,7);
        assert.ok(actors.every(a=>distance(a,player)<1.8));
        assert.ok(distance(...actors)>.8);
        const [a] = actors;
        assert.equal(space.clearStep(player,a.x,player.y,a.z),false);
        const before = {...a};
        player.fly = true;
        player.x += 4;
        run(room,1);
        assert.equal(distance(before,a),0);
    }
});

test('meeting partners face each other, and a departed partner cannot leave a stale gaze', () => {
    const room = roomAt();
    const {actors,player,sync} = room;
    const a = {id:'ttmr',mode:'meet',partnerId:'hmsz'};
    const b = {id:'hmsz',mode:'together',partnerId:'ttmr'};
    sync([a,b],player);
    for (const actor of actors) actor.ready = true;
    run(room,5);
    for (const [p,q] of [actors,[...actors].reverse()]) {
        assert.ok(distance(p,q)>.8 && distance(p,q)<1.8);
        assert.equal(distance(p.lookAt,q),0);
        assert.ok(Math.cos(p.yaw-Math.atan2(q.x-p.x,q.z-p.z))>.99);
    }
    sync([a],player);
    run(room,1);
    assert.equal(actors[0].lookAt,null);
    assert.equal(actors[0].mode,'idle');
});
