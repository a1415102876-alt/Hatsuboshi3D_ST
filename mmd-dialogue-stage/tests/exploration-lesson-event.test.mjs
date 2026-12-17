import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, Mesh, PlaneGeometry } from '../vendor/three/build/three.module.js';
import { entrances } from '../exploration-doors.js';
import { buildSceneSpace, eyeHeight, moveView, standingHeight } from '../exploration-scene-space.js';
import { createLessonEvent, lessonFor } from '../exploration-lesson-event.js';

const read = file => JSON.parse(readFileSync(new URL('../'+file,import.meta.url)));
const {idols} = read('library.json');
const {scenes} = read('scene-colliders.json');
const rooms = entrances.find(door => door.key === 'special').rooms.filter(room => lessonFor(room.id));

// Exercise the exported room colliders without requiring the remote environment meshes.
function roomSpace({id,spawn}) {
    const scene = new Group();
    const plane = new Mesh(new PlaneGeometry(25,25));
    plane.rotation.x = -Math.PI/2;
    scene.add(plane);
    const camera = {position:[spawn.x,spawn.y,spawn.z],forward:[0,0,-1]};
    const sidecar = {scene:id,layouts:{overview:{camera}}};
    return buildSceneSpace({gltf:{scene},sidecar,layoutId:'overview'},scenes[id]);
}

test('each practice room has a different campus idol and a matching loop in the resource manifest', () => {
    const {assets} = read('resource-manifest.json');
    const lessons = rooms.map(({id}) => lessonFor(id));
    assert.equal(lessons.length,3);
    assert.equal(new Set(lessons.map(l => l.id)).size,3);
    for (const lesson of lessons) {
        const type = lesson.sceneId.includes('vocal') ? 'vo' : lesson.sceneId.includes('dance') ? 'da' : 'vi';
        assert.ok(assets[lesson.motion]);
        assert.ok(lesson.motion.includes('-'+type+'-idle-') && lesson.motion.endsWith('_lp_b.vmd'));
    }
    assert.equal(lessonFor('env_3d_adv_classroom-00-00-noon'),null);
    assert.equal(lessonFor('env_3d_adv_producerroom-00-00-noon'),null);
    assert.equal(lessonFor('campus'),null);
});

test('students stand on clear ground facing the doorway and leave its main aisle open', () => {
    for (const room of rooms) {
        const space = roomSpace(room);
        const event = createLessonEvent(lessonFor(room.id),space,idols);
        const [actor] = event.actors;
        const {spawn} = room;
        const dx = actor.x-spawn.x, dz = actor.z-spawn.z;
        const distance = Math.hypot(dx,dz);
        assert.ok(distance > 3 && distance < 6);
        assert.ok((dx*Math.sin(spawn.yaw)-dz*Math.cos(spawn.yaw))/distance > .95);
        assert.ok((dx*Math.sin(actor.yaw)+dz*Math.cos(actor.yaw))/distance < -.99);
        assert.equal(standingHeight(space,actor.x,actor.z,spawn.y),actor.y+eyeHeight);
        assert.equal(actor.name,idols.find(idol => idol.id === actor.id).name);
        actor.ready = true;
        space.clearStep = event.clearStep;
        const player = {...spawn,yaw:Math.atan2(dx,-dz)};
        moveView(space,player,distance+1.5,0);
        const gap = Math.hypot(actor.x-player.x,actor.z-player.z);
        assert.ok(gap >= .8 && gap < 1,room.id);
        const aisle = {...spawn};
        moveView(space,aisle,distance+.25,0);
        assert.ok(Math.hypot(aisle.x-spawn.x,aisle.z-spawn.z) > distance);
    }
});

test('the practice cycle starts once the model is ready, and a late arrival never traps the player', () => {
    const lesson = lessonFor(rooms[0].id);
    const event = createLessonEvent(lesson,roomSpace(rooms[0]),idols);
    const [a] = event.actors;
    const player = {x:a.x+.2,y:a.y+eyeHeight,z:a.z};
    event.tick(18,player);
    assert.ok(event.clearStep(player,a.x,player.y,a.z));
    a.ready = true;
    assert.ok(!event.clearStep(player,a.x,player.y,a.z));
    assert.ok(event.clearStep(player,a.x+.3,player.y,a.z));
    assert.ok(event.clearStep(player,a.x,player.y+3,a.z));
    event.tick(1,player);
    assert.equal(a.practicing,true);
    event.tick(17,player);
    assert.equal(a.practicing,false);
    assert.equal(a.activity,'短暂休息');
    event.tick(5,player);
    assert.equal(a.practicing,true);
    assert.equal(a.activity,lesson.label);
});

test('no actor appears behind a closed partition, over a hole or without a roster entry', () => {
    const room = rooms[0], lesson = lessonFor(room.id);
    const space = roomSpace(room);
    const clear = (x,z) => Math.abs(Math.hypot(x-room.spawn.x,z-room.spawn.z)-2) > .2;
    assert.equal(createLessonEvent(lesson,{...space,clear},idols),null);
    assert.equal(createLessonEvent(lesson,{...space,ground:()=>null},idols),null);
    assert.equal(createLessonEvent(lesson,space,[]),null);
    assert.equal(createLessonEvent(null,space,idols),null);
});
