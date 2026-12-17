import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createCampusGreeting} from '../exploration-campus-greeting.js';

const library = JSON.parse(readFileSync(new URL('../library.json',import.meta.url)));
const player = {x:.95,y:1.55,z:5.35,yaw:0,pitch:.23,fly:false};
const idol = {id:'hmsz',x:1,y:0,z:0,yaw:0,ready:true};
const clear = () => true;

test('browsing the map does not spend a greeting and idling does not rearm it',()=>{
    const tick = createCampusGreeting();
    assert.equal(tick(10,[idol],player,clear,false),null);
    const line = tick(.02,[idol],player,clear);
    assert.equal(line.id,idol.id);
    tick(line.duration,[idol],player,clear);
    tick(30,[{...idol,z:-20}],player,clear);
    assert.equal(tick(1,[idol],player,clear),null);
});

test('all 14 campus idols alternate local greetings only after leaving and cooling down', () => {
    const roster = library.idols.filter(a=>!['nasr','hkne'].includes(a.id));
    assert.equal(roster.length,14);
    for (const {id} of roster) {
        const tick = createCampusGreeting(()=>.6);
        const actors = [{...idol,id}];
        const first = tick(.016,actors,player,clear);
        assert.equal(first.id,id);
        assert.ok(first.text.length>3);
        assert.equal(first.elapsed,0);
        const during = tick(1,actors,player,clear);
        assert.equal(during.elapsed,1);
        assert.equal(tick(first.duration,actors,player,clear),null);
        assert.equal(tick(48,actors,player,clear),null);
        assert.equal(tick(.5,actors,{...player,z:12},clear),null);
        const next = tick(.5,actors,player,clear);
        assert.equal(next.id,id);
        assert.notEqual(next.text,first.text);
    }
});

test('both people must face each other on nearby levels before querying line of sight', () => {
    const tick = createCampusGreeting();
    const skip = ()=>assert.fail('unexpected sight query');
    for (const change of [{ready:false},{y:3},{z:-3},{yaw:Math.PI},{x:player.x,z:player.z}]) {
        assert.equal(tick(.15,[{...idol,...change}],player,skip),null);
    }
    for (const change of [{y:5},{yaw:Math.PI},{pitch:1.25},{pitch:-1.1},{fly:true}]) {
        assert.equal(tick(.15,[idol],{...player,...change},skip),null);
    }
    assert.equal(tick(.15,[idol],player,()=>false),null);
    assert.equal(tick(.15,[idol],player,clear).id,idol.id);
    // A +X camera and a -X actor look at each other too.
    const side = {...idol,x:player.x+4,z:player.z,yaw:-Math.PI/2};
    assert.equal(createCampusGreeting()(.15,[side],{...player,yaw:Math.PI/2},clear).id,idol.id);
});

test('the nearest visible speaker wins and greetings never overlap', () => {
    const tick = createCampusGreeting();
    const actors = [idol,{...idol,id:'ttmr',z:1},{...idol,id:'fktn',z:2}];
    const queries=[];
    const line = tick(.05,actors,player,actor=>{
        queries.push(actor.id);
        return actor.id!=='fktn';
    });
    assert.deepEqual(queries,['fktn','ttmr']);
    assert.equal(line.id,'ttmr');
    assert.equal(tick(.5,actors,player,clear).id,'ttmr');
    assert.equal(tick(line.duration,actors,player,clear),null);
    assert.equal(tick(.5,actors,player,clear),null);
    assert.equal(tick(1.5,actors,player,clear).id,'fktn');
});

test('flight, travel, new obstructions and removed models stop an active greeting', () => {
    for (const [actors,change,sight] of [
        [[idol],{fly:true},clear],[[idol],{x:22},clear],[[idol],{y:14},clear],
        [[idol],{},()=>false],[[{...idol,ready:false}],{},clear],[[],{},clear],
    ]) {
        const tick = createCampusGreeting();
        assert.ok(tick(.01,[idol],player,clear));
        assert.equal(tick(.2,actors,{...player,...change},sight),null);
        assert.equal(tick(5,[idol],player,clear),null);
    }
});
