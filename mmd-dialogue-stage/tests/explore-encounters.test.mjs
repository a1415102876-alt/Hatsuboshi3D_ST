import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseEncounter, createEncounterPlanner, encounterLines } from '../sandbox/explore/encounters.js';
import { createInitialRelations, getRelation } from '../sandbox/sandbox-free-relations.js';

const a = {id:'hski', x:0, y:0, z:0, zone:'field'};
const b = {...a, id:'hume', x:2};
const guest = {...a, id:'krnh', x:4};
const clear = () => true;

test('close rivals compete playfully, while only strained relationships risk an argument', () => {
    const outcomes = (affinity,tension) => Array.from({length:100}, (_,i) =>
        chooseEncounter({affinity,tension}, i/100));
    const friends = outcomes(85,90);
    assert.deepEqual(new Set(friends),new Set(['chat','stroll']));
    const strangers = outcomes(10,0);
    assert.ok(strangers.includes('chat'));
    assert.ok(strangers.filter(kind => kind === 'ignore').length > 50);
    assert.ok(!outcomes(-20,10).includes('argue'));
    const strained = outcomes(-20,90);
    assert.ok(strained.includes('argue'));
    assert.ok(strained.filter(kind => kind === 'ignore').length > 50);
});

test('ambient speech alternates short local lines and does not share mutable scripts', () => {
    const rivals = {affinity:70,tension:70};
    for (const kind of ['chat','argue','stroll']) {
        const first = encounterLines(kind,rivals,0);
        const last = encounterLines(kind,rivals,.99);
        assert.notDeepEqual(first,last);
        assert.ok(first.length >= 2 && first.length <= 4);
        assert.ok(first.every(line => typeof line === 'string' && line.length > 0));
        first.pop();
        assert.notDeepEqual(first,encounterLines(kind,rivals,0));
    }
    assert.notDeepEqual(encounterLines('chat',rivals,0),encounterLines('chat',null,0));
    assert.deepEqual(encounterLines('ignore',null,0),[]);
});

test('only close friends seek each other out, within the same zone and floor', () => {
    const planner = createEncounterPlanner({random:()=>0});
    const far = {...b,x:15};
    const pair = planner.choose([a,far],0,clear);
    assert.equal(pair.a,a);
    assert.equal(pair.b,far);
    assert.equal(pair.kind,'stroll');
    for (const other of [{...far,x:15.01}, {...b,y:3}, {...b,zone:'roof'},
        {...guest,x:5}, {...b,id:a.id}, {...b,id:''}]) {
        assert.equal(planner.choose([a,other],0,()=>assert.fail('ineligible pair')),null);
    }
});

test('nearest reachable pair wins, including guests missing from the relation graph', () => {
    const planner = createEncounterPlanner({random:()=>.1});
    const calls = [];
    const pair = planner.choose([a,guest,b],1,(x,y) => {
        calls.push([x.id,y.id]);
        return x === guest;
    });
    assert.deepEqual(calls,[[a.id,b.id],[guest.id,b.id]]);
    assert.equal(pair.a,guest);
    assert.equal(pair.b,b);
    assert.equal(pair.kind,'chat');
    assert.equal(planner.choose([a,b],2,()=>false),null);
});

test('ignoring a passer-by cools both actors briefly and the pair longer in either order', () => {
    const planner = createEncounterPlanner({random:()=>.9});
    const pair = planner.choose([a,guest],1,clear);
    assert.equal(pair.kind,'ignore');
    assert.deepEqual(pair.lines,[]);
    planner.complete(pair.a,pair.b,1);
    assert.equal(planner.choose([a,b],5,clear),null);
    assert.equal(planner.choose([guest,b],5,clear),null);
    assert.ok(planner.choose([a,b],12,clear));
    assert.equal(planner.choose([guest,a],12,clear),null);
    assert.ok(planner.choose([guest,a],76,clear));
});

test('the host relationship overrides the default and neither selection nor completion changes it', () => {
    const state = {relations:createInitialRelations()};
    Object.assign(getRelation(state,a.id,b.id),{affinity:-30,tension:90});
    const before = structuredClone(state);
    const planner = createEncounterPlanner({state,random:()=>.1});
    const pair = planner.choose([a,b],0,clear);
    assert.equal(pair.kind,'argue');
    assert.deepEqual(pair.lines,encounterLines('argue',getRelation(state,a.id,b.id),.1));
    planner.complete(a,b,1);
    assert.deepEqual(state,before);
});
