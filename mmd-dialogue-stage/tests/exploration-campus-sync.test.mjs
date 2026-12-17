import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createCampusResidents } from '../exploration-campus-residents.js';
import { residentZone } from '../exploration-campus-routes.js';

const {idols} = JSON.parse(readFileSync(new URL('../library.json',import.meta.url)));
const rows = idols.filter(p=>residentZone(p.id)).map(({id})=>({id,zone:residentZone(id),mode:'idle',partnerId:''}));
const flat = {sample:()=>0};
const away = {x:40,y:1.55,z:-76,fly:true};
const gate = {x:.95,y:1.55,z:5.35,yaw:0,pitch:.015,zone:'toschool'};
const clear = ()=>true;
const distance = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const simulation = (space=flat)=>createCampusResidents(space,idols,()=>.01,{dynamic:true});
const pair = mode=>[
    {id:'jsna',zone:'hallexterior',mode,partnerId:'atbm',activity:'在礼堂门口见面'},
    {id:'atbm',zone:'hallexterior',mode,partnerId:'jsna',activity:'在礼堂门口见面'},
];

test('the initial schedule preserves all 14 placements and an unchanged projection keeps live actors and paths',()=>{
    const fixed = createCampusResidents(flat,idols,()=>.01);
    const {actors,sync,tick} = simulation();
    assert.equal(actors.length,0);
    assert.deepEqual(sync(rows,gate),[]);
    const placement = ({id,zone,x,y,z,yaw,wait,pace})=>({id,zone,x,y,z,yaw,wait,pace});
    assert.equal(actors.length,14);
    assert.deepEqual(actors.map(placement),fixed.actors.map(placement));
    for (let i=0;i<12;i++) tick(.05,away,clear);
    const originals = actors.slice(), paths = actors.map(a=>a.path);
    assert.deepEqual(sync(rows.slice().reverse(),gate),[]);
    actors.forEach((a,i)=>{
        assert.equal(a,originals[i]);
        assert.equal(a.path,paths[i]);
    });
});

test('a group visiting one area uses separate positions and only departures and zone changes release models',()=>{
    const {actors,sync} = simulation();
    const player = {...gate,x:1.7,z:-.8};
    const visitors = rows.map(row=>({...row,zone:'toschool'}));
    sync(visitors,player);
    assert.equal(actors.length,14);
    for (const a of actors) {
        assert.equal(a.zone,'toschool');
        assert.ok(distance(a,player)>=1.2);
        assert.ok(actors.every(b=>a===b || distance(a,b)>=1.12));
    }
    const [left,moved,stayed] = actors;
    const next = visitors.filter(row=>row.id!==left.id)
        .map(row=>row.id===moved.id ? {...row,zone:'ground'} : row);
    const removed = sync(next,player);
    assert.deepEqual(removed,[left,moved]);
    assert.equal(actors.length,13);
    assert.ok(actors.includes(stayed));
    const replacement = actors.find(a=>a.id===moved.id);
    assert.notEqual(replacement,moved);
    assert.equal(replacement.zone,'ground');
    assert.ok(replacement.x < -150);
    assert.equal(replacement.ready,false);
});

test('waiting and appointments stop greetings, scheduled changes release local events for the entire pair',()=>{
    const {actors,sync,tick} = simulation();
    const local = pair('idle').map(a=>({...a,partnerId:''}));
    sync(local,away);
    for (let i=0;i<130;i++) tick(.05,away,clear);
    assert.ok(actors.every(a=>a.event));
    const booked = local.map((a,i)=>({...a,mode:i?'appointment':'waiting',activity:'等候'}));
    sync(booked,away);
    const start = actors.map(a=>({...a}));
    const player = {...gate,x:actors[0].x,z:actors[0].z+3,zone:'hallexterior'};
    for (const a of actors) { a.ready=true; a.yaw=0; }
    for (let i=0;i<280;i++) assert.equal(tick(.05,player,clear),null);
    actors.forEach((a,i)=>{
        assert.equal(a.activity,'等候');
        assert.equal(distance(a,start[i]),0);
        assert.ok(a.busy && !a.event && !a.waving && !a.talking);
    });
});

test('a companion detours around a wall, follows a moving player, and waits across zone boundaries',()=>{
    const wall = (x,z)=>x>.1 && x<3.3 && z>1 && z<2.3;
    const {actors,sync,tick} = simulation({sample:(x,z)=>wall(x,z)?null:0});
    const player = {...gate,x:1.7,z:5.5};
    const row = {id:'hmsz',zone:'toschool',mode:'companion',activity:'同行'};
    sync([row],player);
    const [a] = actors;
    a.ready = true;
    let detoured=false;
    function travel(seconds) {
        for (let i=0;i<seconds*20;i++) {
            const previous = {...a};
            assert.equal(tick(.05,player,clear),null);
            if (i%4===0) sync([row],player);
            assert.ok(distance(previous,a)<.09);
            assert.ok(!wall(a.x,a.z));
            if (a.x<=.1 || a.x>=3.3) detoured=true;
        }
    }
    travel(10);
    assert.ok(detoured);
    assert.equal(a.lookAt,player);
    assert.ok(distance(a,player)>=1.12 && distance(a,player)<1.7);
    player.x+=6;
    row.mode='seekPlayer';
    sync([row],player);
    travel(7);
    assert.ok(distance(a,player)<1.7);
    const stop = {...a};
    player.zone='ground';
    player.x+=12;
    travel(3);
    assert.equal(distance(a,stop),0);
    assert.equal(a.lookAt,null);
});

test('meeting partners face each other before a parallel stroll and stop if the partner departs',()=>{
    const {actors,sync,tick} = simulation();
    sync(pair('meet'),away);
    const [a,b] = actors;
    assert.ok(distance(a,b)>10);
    for (let i=0;i<300;i++) tick(.05,away,clear);
    assert.ok(distance(a,b)<1.7);
    assert.equal(a.lookAt.x,b.x);
    assert.equal(b.lookAt.z,a.z);
    assert.ok(!a.event && !b.event);
    const start = {...a};
    sync(pair('together'),away);
    let walking = 0;
    for (let i=0;i<110;i++) {
        tick(.05,away,clear);
        if (a.mode==='walk' && b.mode==='walk') walking++;
        assert.ok(distance(a,b)>.83 && distance(a,b)<1.9);
    }
    assert.ok(walking>50 && distance(a,start)>2);
    const stop = {...a};
    sync(pair('together').filter(row=>row.id===a.id),away);
    for (let i=0;i<80;i++) tick(.05,away,clear);
    assert.equal(distance(a,stop),0);
    assert.equal(a.mode,'idle');
    assert.equal(a.path.length,0);
});

test('partners separated by a closed wall stay apart despite being within sight distance',()=>{
    const {actors,sync,tick} = simulation({sample:x=>Math.abs(x+100)<.1 ? null : 0});
    sync(pair('meet'),away);
    const [a,b] = actors;
    Object.assign(a,{x:-100.7,z:-192});
    Object.assign(b,{x:-99.3,z:-192});
    for (let i=0;i<60;i++) tick(.05,away,clear);
    assert.equal(a.x,-100.7);
    assert.equal(b.x,-99.3);
    assert.equal(a.lookAt,null);
    assert.equal(b.lookAt,null);
});

test('two companions can reach the same player without occupying one another’s space',()=>{
    const {actors,sync,tick} = simulation();
    const player = {...gate,x:1.4,z:4};
    const team = ['hmsz','ttmr'].map(id=>({id,zone:'toschool',mode:'companion'}));
    sync(team,player);
    for (let i=0;i<320;i++) {
        tick(.05,player,clear);
        assert.ok(distance(...actors)>=.83);
    }
    for (const a of actors) {
        assert.equal(a.lookAt,player);
        assert.ok(distance(a,player)>=1.12 && distance(a,player)<1.7);
    }
});
