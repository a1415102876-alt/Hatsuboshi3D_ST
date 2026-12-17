import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group } from '../vendor/three/build/three.module.js';
import { buildCampusSpace } from '../exploration-campus-space.js';
import { buildCourtyardSpace } from '../exploration-courtyard-space.js';
import { courtyardScene } from '../exploration-courtyard.js';
import { createCampusResidents, besideIdol } from '../exploration-campus-residents.js';

const benches = JSON.parse(readFileSync(new URL('../scene-colliders.json',import.meta.url))).scenes[courtyardScene];
const clear=()=>true;
const flat={clear};
const space=buildCampusSpace({
    bowl:buildCourtyardSpace(new Group(),benches),ring:flat,field:flat,gate:{...flat,spawn:{}},
    garden:flat,hall:flat,roof:{spawn:{},sample(){}},bridge:{sample(){}},trunks:[],
});
const away={x:30,z:-95,y:4.55,fly:true};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const preview=(ids,roll=.01,state)=>createCampusResidents(space,ids.map(id=>({id})),()=>roll,{benches,state});

test('a runner not loaded by the camera completes a circuit and yields the track to the next runner',()=>{
    const {actors:[a,b],tick}=preview(['hski','hume']);
    let start, travelled=0, laps=0;
    // The next runner may first stop to chat with the returning one.
    for (let i=0;i<4400 && b.event!=='lap';i++) {
        const {x,z}=a;
        tick(.05,away,clear);
        if (a.event==='lap') {
            assert.notEqual(b.event,'lap');
            if (!start) start=a.path.at(-1);
            if (a.mode==='run') travelled+=distance(a,{x,z});
            if (i===300) {
                const target=besideIdol(space,a,[a,b]);
                const lateral=Math.abs((target.x-a.x)*Math.cos(a.yaw)-(target.z-a.z)*Math.sin(a.yaw));
                assert.ok(lateral>1.12);
            }
        } else if (start) {
            assert.ok(distance(a,start)<.05);
            assert.ok(travelled>=360 && travelled<380);
            laps++;
            start=null;
        }
    }
    assert.equal(laps,1);
    assert.equal(b.event,'lap');
});

test('one reader and two friends reserve different seats and return to walkable marks',()=>{
    const {actors,tick}=preview(['fktn','shro','ssmk'],.45);
    const seen=new Set(), speakers=new Set();
    let shared=false;
    for (const a of actors) a.ready=true;
    for (let i=0;i<960;i++) {
        const visitor=actors.find(a=>a.mode==='sit');
        const observer=visitor ? besideIdol(space,visitor,actors) : away;
        const line=tick(.05,observer,clear);
        if (line) speakers.add(line.id);
        const sitting=actors.filter(a=>a.mode==='sit');
        if (sitting.length===2) {
            assert.ok(Math.abs(distance(...sitting)-.86)<.01);
            if (actors.some(a=>a.mode==='phone')) shared=true;
        }
        for (const a of actors) {
            seen.add(a.mode);
            if (a.event) assert.equal(a.waving,false);
            else assert.equal(space.sample(a.x,a.z,a.y),a.y);
        }
        if (shared && actors.every(a=>!a.seat)) break;
    }
    assert.ok(shared);
    assert.deepEqual(speakers,new Set(['shro','ssmk']));
    for (const mode of ['sitDown','takePhone','phone','look','stand','walk']) assert.ok(seen.has(mode),mode);
    assert.ok(actors.every(a=>!a.seat));
});

test('friends approach from across a plaza, converse, walk in parallel and release each other',()=>{
    const {actors:[a,b],tick}=preview(['jsna','atbm']);
    let start, together=0;
    assert.ok(distance(a,b)>10);
    for (let i=0;i<800;i++) {
        tick(.05,away,clear);
        assert.equal(a.event,b.event);
        if (a.activity==='聊天') {
            assert.ok(distance(a,b)<1.4);
            assert.notEqual(a.face,'angry');
            assert.ok(a.lookAt && b.lookAt);
        }
        if (a.activity==='结伴散步') {
            if (!start) start={x:a.x,z:a.z};
            if (a.mode==='walk' && b.mode==='walk') together++;
            assert.ok(distance(a,b)>.83 && distance(a,b)<2);
        }
    }
    assert.ok(together>70 && distance(start,a)>3);
    assert.equal(a.event,null);
});

test('a tense pair can disagree without overwriting the relationship or greeting the player mid-argument',()=>{
    const state={relations:{atbm__jsna:{affinity:-40,tension:85}}};
    const {actors:[a,b],tick}=preview(['jsna','atbm'],.05,state);
    a.ready=b.ready=true;
    // A chance encounter within conversational distance.
    Object.assign(b,{x:a.x+1.5,z:a.z});
    a.wait=b.wait=10;
    for (let i=0;i<160;i++) tick(.05,away,clear);
    assert.equal(a.activity,'争执');
    assert.equal(a.face,'angry');
    assert.equal(b.face,'angry');
    const visitor={x:a.x,z:a.z+3,y:a.y+1.55,yaw:0,pitch:0,fly:false};
    const line=tick(.05,visitor,clear);
    assert.equal(line.id,a.id);
    assert.ok(!a.waving && !b.waving);
    assert.equal(tick(.05,visitor,clear,false),null);
    for (let i=0;i<260;i++) tick(.05,away,clear);
    assert.equal(a.event,null);
    assert.equal(b.event,null);
    assert.deepEqual(state.relations.atbm__jsna,{affinity:-40,tension:85});
});

test('a blocked approach frees both people without starting a conversation through the obstacle',()=>{
    const {actors:[a,b],tick}=preview(['jsna','atbm']);
    for (let i=0;i<126;i++) tick(.05,away,clear);
    assert.equal(a.activity,'碰面');
    assert.ok(distance(a,b)>5);
    const blocker={x:a.x,z:a.z,y:a.y+1.55,yaw:0,pitch:0,fly:false};
    const angle=Math.atan2(b.x-a.x,b.z-a.z);
    blocker.x+=Math.sin(angle);
    blocker.z+=Math.cos(angle);
    for (let i=0;i<90;i++) {
        assert.equal(tick(.05,blocker,clear),null);
        assert.notEqual(a.activity,'聊天');
    }
    assert.ok(!a.event && !b.event);
});
