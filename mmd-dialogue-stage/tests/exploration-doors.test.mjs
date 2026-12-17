import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { entrances, entryFor, nearbyDoor } from '../exploration-doors.js';
import { buildSceneList } from '../exploration-scene-list.js';

const views = [
    {x:107.23089,y:4.55,z:-93.78387,yaw:14.184},
    {x:85.40874,y:4.55,z:-86.10312,yaw:15.768},
    {x:86.08983,y:4.55,z:-101.66904,yaw:18.824},
];

test('copied views identify three independent walk-up prompts, with exits facing outwards', () => {
    const found = views.map(view => nearbyDoor('campus',view));
    assert.deepEqual(found.map(d=>d.name), ['特教室','学园走廊','学园走廊']);
    assert.equal(new Set(found).size,3);
    for (const [i,view] of views.entries()) {
        const {outside} = found[i];
        assert.deepEqual([outside.x,outside.y,outside.z],[view.x,view.y,view.z]);
        assert.ok(Math.cos(outside.yaw-view.yaw) < -0.999);
        assert.equal(nearbyDoor('campus',{...view,x:view.x-2}),found[i]);
        assert.equal(nearbyDoor('campus',{...view,x:view.x-3}),undefined);
        assert.equal(nearbyDoor('campus',{...view,y:view.y+3}),undefined);
        assert.equal(nearbyDoor('campus',{...view,fly:true}),undefined);
    }
});

test('the special entrance offers all four requested classrooms from the daytime catalog', () => {
    const manifest = JSON.parse(readFileSync(new URL('../resource-manifest.json', import.meta.url)));
    const ids = new Set(buildSceneList(Object.keys(manifest.scenes)).map(row=>row.id));
    const rooms = nearbyDoor('campus',views[0]).rooms;
    assert.deepEqual(rooms.map(room=>room.name),['声乐课教室','表现力课教室','舞蹈课教室','制作人科教室']);
    assert.equal(new Set(rooms.map(room=>room.id)).size,4);
    for (const door of entrances) for (const room of door.rooms) {
        assert.ok(ids.has(room.id) && room.id.endsWith('-noon'),room.id);
        assert.equal(entryFor(room.id,door.key),door);
        assert.equal(nearbyDoor(room.id,room.spawn),undefined);
        const [x,z] = room.exit;
        const pose = {x,y:room.spawn.y,z};
        assert.equal(nearbyDoor(room.id,pose),door);
        assert.equal(nearbyDoor(room.id,{...pose,fly:true}),undefined);
    }
});

test('either corridor entrance can reach the opposite exit and unrelated shared links stay standalone', () => {
    const id = 'env_3d_adv_corridor-00-00-noon';
    const a = nearbyDoor('campus',views[1]), b = nearbyDoor('campus',views[2]);
    for (const [from,to] of [[a,b],[b,a]]) {
        assert.equal(entryFor(id,from.key),from);
        const {spawn} = from.rooms[0];
        assert.ok((to.rooms[0].spawn.x-spawn.x)*Math.sin(spawn.yaw)>0);
        assert.equal(nearbyDoor(id,{...spawn,x:spawn.x+46.8*Math.sin(spawn.yaw)}),to);
    }
    assert.equal(entryFor(id,'special'),undefined);
    assert.equal(entryFor(id,null),undefined);
    assert.equal(entryFor('env_3d_adv_classroom-00-00-noon',a.key),undefined);
});
