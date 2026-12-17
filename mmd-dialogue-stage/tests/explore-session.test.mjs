import test from 'node:test';
import assert from 'node:assert/strict';
import { createFreeSandboxState } from '../sandbox/sandbox-free-core.js';
import { readExploreWorld } from '../sandbox/explore/world.js';
import { getExplorePlace } from '../sandbox/explore/places.js';
import { checkpointForWorld, createExploreSession, viewForWorld } from '../sandbox/explore/session.js';
import { entrances } from '../exploration-doors.js';

const gate = getExplorePlace('toschool');
const vocal = getExplorePlace('vocal_room');
const corridor = getExplorePlace('idol_corridor');
const spawn = { x:1, y:4.55, z:2, yaw:0, pitch:0 };
function layer({sceneId}) {
    const space = sceneId === 'campus'
        ? { spawn, spawns:{toschool:spawn}, sample:()=>3 }
        : { spawn, floor:0, clear:x=>Math.abs(x)<50 };
    return { space, releases:0, dispose(){ this.releases++; } };
}

test('old saves open at the real doorway or campus zone without changing the sandbox', async () => {
    const session = createExploreSession({load:layer,present(){}});
    for (const startMode of ['picked','encounter']) {
        const state = createFreeSandboxState({startMode,initialIdolId:'hmsz'});
        const before = structuredClone(state);
        const view = await session.open(viewForWorld(readExploreWorld(state)));
        assert.equal(view.locationId,state.currentLocationId);
        assert.equal(view.pose.x,startMode === 'picked' ? entrances[0].rooms[3].spawn.x : spawn.x);
        assert.deepEqual(state,before);
    }
    assert.equal(viewForWorld({locationId:'unknown'}),null);
    session.dispose();
});

test('checkpoint is detached, honors the corridor side, and falls back on blocked or mismatched views', async () => {
    const session = createExploreSession({load:layer,present(){}});
    const world = {locationId:'idol_corridor'};
    const view = await session.open({...corridor,via:'corridor-b'});
    view.pose.x = 8;
    const saved = JSON.parse(JSON.stringify(checkpointForWorld(world,view)));
    view.pose.x = 10;
    assert.equal(saved.pose.x,8);
    assert.equal(checkpointForWorld({locationId:'vocal_room'},view),null);
    view.pose.fly = true;
    assert.equal(checkpointForWorld(world,view),null);
    assert.equal(viewForWorld(world,{...saved,zone:'ground'}),corridor);
    assert.equal(viewForWorld(world,{...saved,pose:view.pose}),corridor);
    const valid = await session.open(viewForWorld(world,saved));
    assert.equal(valid.pose.x,8);
    assert.equal(valid.entry.key,'corridor-b');
    saved.pose.x = 500;
    const safe = await session.open(viewForWorld(world,saved));
    assert.equal(safe.pose.x,entrances[2].rooms[0].spawn.x);
    session.dispose();
});

test('a door trip retains one campus, returns through the chosen exit, and releases both layers on close', async () => {
    const session = createExploreSession({load:layer,present(){}});
    const campus = await session.open(gate);
    const room = await session.open(corridor);
    assert.equal(campus.layer.releases,0);
    const street = await session.open({sceneId:'campus',via:'corridor-b'});
    assert.equal(street.layer,campus.layer);
    assert.equal(street.pose.x,entrances[2].outside.x);
    assert.equal(street.locationId,''); // Still in transit.
    assert.equal(room.layer.releases,1);
    const again = await session.open(vocal);
    session.dispose();
    session.dispose();
    assert.equal(campus.layer.releases,1);
    assert.equal(again.layer.releases,1);
    assert.equal(session.active,null);
    await assert.rejects(session.open(gate),/已关闭/);
});

test('failed loading, a blocked door and a failed first frame keep the previous view', async () => {
    const shown = [], created = [];
    const session = createExploreSession({
        load(target) {
            if (target.fail) throw new Error('503');
            const next = layer(target);
            if (target.blocked) next.space.clear = ()=>false;
            created.push(next);
            return next;
        },
        present(view) {
            shown.push(view);
            if (view.sceneId === vocal.sceneId) throw new Error('render');
        },
    });
    const before = await session.open(gate);
    await assert.rejects(session.open({...vocal,fail:true}),/503/);
    await assert.rejects(session.open({...vocal,blocked:true}),/无法站立/);
    await assert.rejects(session.open({...vocal,via:'corridor-a'}),/不匹配/);
    await assert.rejects(session.open(vocal),/render/);
    assert.deepEqual(shown.map(view=>view.locationId),['toschool','vocal_room','toschool']);
    assert.equal(shown.at(-1),before);
    assert.equal(session.active,before);
    assert.deepEqual(created.map(item=>item.releases),[0,1,1,1]);
    assert.equal(session.loading,false);
    session.dispose();
});

test('late loads after cancellation, replacement or disposal never present or release the current view', async () => {
    const shown = [];
    let finish, signal;
    const session = createExploreSession({
        load(target,abort) {
            if (target !== vocal) return layer(target);
            signal = abort;
            return new Promise(resolve=>{finish=resolve;});
        },
        present:view=>shown.push(view),
    });
    const first = await session.open(gate);
    for (const action of ['cancel','replace','close']) {
        const pending = session.open(vocal);
        assert.equal(session.loading,true);
        if (action === 'cancel') session.cancel();
        if (action === 'replace') await session.open(corridor);
        if (action === 'close') session.dispose();
        assert.equal(signal.aborted,true);
        const late = layer(vocal);
        finish(late);
        assert.equal(await pending,null);
        assert.equal(late.releases,1);
        if (action === 'cancel') assert.equal(session.active,first);
        if (action === 'replace') assert.equal(session.active.locationId,'idol_corridor');
    }
    assert.deepEqual(shown.map(view=>view.locationId),['toschool','idol_corridor']);
    assert.equal(first.layer.releases,1);
});
