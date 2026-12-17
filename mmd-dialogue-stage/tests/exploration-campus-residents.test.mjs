import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createCampusResidents, besideIdol } from '../exploration-campus-residents.js';
import { moveView, eyeHeight } from '../exploration-scene-space.js';

const {idols} = JSON.parse(readFileSync(new URL('../library.json',import.meta.url)));
const space = {sample:(x,z,h=0)=>h};
const gate = {x:.95,z:5.35,y:eyeHeight,yaw:0,pitch:.015,fly:false};
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const clear = () => true;
const create = () => createCampusResidents(space,idols,()=>.45);

test('arrival holds the nearby encounter through loading, then resumes the walk after the wave',()=>{
    const {actors,tick} = create();
    const nearby = actors.find(a=>a.id==='hmsz'), far = actors.find(a=>a.id==='fktn');
    const start = {...nearby}, distantStart = {...far};
    for (let i=0;i<25;i++) assert.equal(tick(.08,gate,clear),null);
    assert.equal(distance(nearby,start),0);
    assert.ok(distance(far,distantStart)>1);
    nearby.ready = true;
    for (let i=0;i<6;i++) tick(.08,gate,clear);
    assert.equal(nearby.talking,true);
    assert.equal(nearby.face,'smile');
    assert.equal(nearby.lookAt,gate);
    assert.equal(distance(nearby,start),0);
    assert.equal(nearby.mode,'idle');
    for (let i=0;i<55;i++) tick(.08,gate,clear);
    assert.equal(nearby.talking,false);
    assert.equal(nearby.lookAt,null);
    assert.equal(nearby.mode,'walk');
    assert.ok(distance(nearby,start)>.7);
});

test('a jump to a moving idol faces her and starts only her greeting once the map closes',()=>{
    for (const {id} of create().actors) {
        const {actors,tick} = create();
        const idol = actors.find(a=>a.id===id);
        for (let i=0;i<18;i++) tick(.08,{...gate,fly:true},clear);
        const view = besideIdol(space,idol,actors);
        assert.ok(distance(view,idol)>=1.5);
        idol.ready = true;
        assert.equal(tick(.08,view,clear,false),null);
        assert.equal(tick(.08,view,clear,true).id,id);
        assert.deepEqual(actors.filter(a=>a.talking).map(a=>a.id),[id]);
    }
});

test('walking cannot cross a loaded idol even at speed, but backing away and other floors stay clear',()=>{
    const {actors,clearStep} = create();
    const idol = actors.find(a=>a.id==='hmsz');
    const walk = {...space,clearStep};
    const pose = {...gate,x:idol.x,z:idol.z+3};
    idol.ready = true;
    moveView(walk,pose,6,0);
    assert.ok(pose.z-idol.z>=.72 && pose.z-idol.z<.85);
    moveView(walk,pose,-1,0);
    assert.ok(pose.z-idol.z>=1.72);
    pose.z = idol.z;
    moveView(walk,pose,-1,0);
    assert.ok(pose.z-idol.z>.99);
    pose.y += 6;
    moveView(walk,pose,3,0);
    assert.ok(pose.z<idol.z);
});
