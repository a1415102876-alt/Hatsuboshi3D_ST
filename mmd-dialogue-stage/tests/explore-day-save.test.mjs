import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSchool, createSchoolDay, schoolAction } from '../sandbox/explore/day.js';
import { readSchoolDay, saveSchoolDay } from '../sandbox/explore/day-save.js';
import { sandboxDaySource } from '../sandbox/explore/sources.js';
import { createFreeSandboxState, FREE_SANDBOX_STORAGE_KEY } from '../sandbox/sandbox-free-core.js';

function memory() {
    const data = new Map([[FREE_SANDBOX_STORAGE_KEY,'original']]);
    const reads = [], writes = [];
    return {data,reads,writes,
        getItem(name) { reads.push(name); return data.get(name) ?? null; },
        setItem(name,value) { writes.push(name); data.set(name,value); },
    };
}

function demo() {
    return createSchoolDay({day:1,minute:480,playerId:'dance_room',nextSocial:9999,
        people:[{id:'hski',name:'咲季',locationId:'toschool'}]});
}

test('demo and sandbox projections use separate keys and never read or change a free save',()=>{
    const storage = memory();
    const state = createFreeSandboxState({startMode:'picked',initialIdolId:'hmsz'});
    const original = structuredClone(state);
    const sandbox = createSchoolDay({...sandboxDaySource(state),source:'sandbox'});
    const world = demo();
    assert.equal(saveSchoolDay(storage,world),true);
    assert.equal(readSchoolDay(storage,'sandbox'),null);
    assert.equal(saveSchoolDay(storage,sandbox),true);
    assert.equal(new Set(storage.writes).size,2);
    assert.deepEqual(readSchoolDay(storage,'demo'),world);
    const restored = readSchoolDay(storage,'sandbox');
    assert.deepEqual(restored,sandbox);
    advanceSchool(restored,45);
    assert.deepEqual(readSchoolDay(storage,'sandbox'),sandbox);
    assert.deepEqual(state,original);
    assert.equal(storage.data.size,3);
    assert.equal(storage.data.get(FREE_SANDBOX_STORAGE_KEY),'original');
    assert.ok(!storage.reads.includes(FREE_SANDBOX_STORAGE_KEY));
});

test('mid-trip and interrupted return journeys resume without rescheduling or losing last sightings',()=>{
    const storage = memory(), world = demo();
    world.lastSeen = {hski:{minute:480,locationId:'toschool'}};
    world.produced = ['hski'];
    schoolAction(world,'invite','hski');
    advanceSchool(world,3);
    assert.ok(world.people[0].trip.plan.stops.length>2);
    assert.equal(saveSchoolDay(storage,world),true);
    const copy = readSchoolDay(storage,'demo');
    assert.deepEqual(copy,world);
    for (const day of [world,copy]) schoolAction(day,'cancel','hski');
    assert.equal(copy.people[0].trip.returning,true);
    assert.equal(saveSchoolDay(storage,copy),true);
    const returning = readSchoolDay(storage,'demo');
    assert.deepEqual(returning,world);
    for (const day of [world,returning]) advanceSchool(day,7);
    assert.deepEqual(returning,world);
    assert.equal(returning.people[0].trip,null);
});

test('a custom timetable supports blocked plans, a pending search and a place outside the 3D map',()=>{
    const storage = memory();
    const intent = {kind:'seekPlayer',label:'找制作人',people:['guest'],start:480,end:520,locationId:'courtyard'};
    const world = createSchoolDay({day:3,minute:480,playerId:'courtyard',relations:{},
        people:[{id:'guest',name:'访客',locationId:'school_library'}],
        intents:[{...intent,id:'search',priority:75},{...intent,id:'later',priority:40}]});
    assert.equal(world.people[0].trip.plan,null);
    assert.equal(world.intents[1].status,'blocked');
    assert.equal(saveSchoolDay(storage,world),true);
    assert.deepEqual(readSchoolDay(storage,'demo'),world);
});

test('only simulation data reaches storage even when live render or session objects are attached',()=>{
    const storage = memory(), world = demo();
    const expected = structuredClone(world);
    world.session = {apiKey:'not-for-storage'};
    world.people[0].model = {world};
    Object.values(world.relations)[0].session = world.session;
    assert.equal(saveSchoolDay(storage,world),true);
    assert.deepEqual(JSON.parse(storage.data.get(storage.writes[0])),expected);
    assert.deepEqual(readSchoolDay(storage,'demo'),expected);
    assert.equal(world.people[0].model.world,world);
});

test('corrupt entries and invalid updates are rejected without deleting or replacing previous data',()=>{
    const storage = memory(), world = demo();
    schoolAction(world,'invite','hski');
    assert.equal(saveSchoolDay(storage,world),true);
    const [name] = storage.writes;
    const initial = storage.data.get(name);
    for (const change of [
        w=>w.minute=-1, w=>w.people.push(w.people[0]), w=>w.companions=['missing'],
        w=>w.intents[0].people=['missing'], w=>w.people[0].trip.plan.stops[0].offset=2,
        w=>w.lastSeen={hski:{minute:'yesterday'}}, w=>w.relations=null, w=>w.log=[{}],
    ]) {
        const broken = JSON.parse(initial);
        change(broken);
        assert.equal(saveSchoolDay(storage,broken),false);
        storage.data.set(name,JSON.stringify(broken));
        assert.equal(readSchoolDay(storage,'demo'),null);
        assert.equal(storage.data.get(name),JSON.stringify(broken));
    }
    storage.data.set(name,JSON.stringify({...world,source:'sandbox'}));
    assert.equal(readSchoolDay(storage,'demo'),null);
    storage.data.set(name,'{broken');
    assert.equal(readSchoolDay(storage,'demo'),null);
    assert.equal(saveSchoolDay(storage,{...world,source:'other'}),false);
    assert.deepEqual(storage.writes,[name]);
});

test('blocked storage and exceeded quotas leave the in-memory day usable',()=>{
    const storage = {getItem(){ throw new Error('unavailable'); },setItem(){ throw new Error('quota'); }};
    const world = demo(), before = structuredClone(world);
    assert.equal(readSchoolDay(storage,'demo'),null);
    assert.equal(saveSchoolDay(storage,world),false);
    assert.equal(readSchoolDay(null,'demo'),null);
    assert.equal(saveSchoolDay(null,world),false);
    assert.deepEqual(world,before);
});
