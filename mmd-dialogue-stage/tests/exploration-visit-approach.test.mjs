import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalkSpace, projectCollider } from '../scene-collision.js';
import { clearSegment } from '../exploration-roam.js';
import { chooseEntry, inTalkRange, planApproach } from '../exploration-visit-approach.js';

function room(x,z,w,d) {
    const desk = projectCollider({type:'box',center:[x,.5,z],halfAxes:[[w/2,0,0],[0,.5,0],[0,0,d/2]]});
    return [createWalkSpace([desk],.26),createWalkSpace([desk],.28)];
}

const [walk,space] = room(-.9,.35,1.5,3.2);
const kotone = {x:-1.967,z:-3.410};

test('reaching a seated speaker skips her own chair, but not a desk or the distance limit', () => {
    const seated = {x:0,z:0,mode:'sit',yaw:Math.PI/2};
    const aisle = {clear:x=>x>.32};
    assert.ok(inTalkRange(aisle,seated,{x:1.2,z:.1}));
    assert.equal(inTalkRange(aisle,seated,{x:1.8,z:0}),false);
    assert.equal(inTalkRange({clear:x=>x>.32 && Math.abs(x-.8)>.1},seated,{x:1.2,z:0}),false);
    assert.equal(inTalkRange(aisle,{...seated,mode:'idle'},{x:1.2,z:.1}),false);
});

test('Misuzu stays on the near side of the desk when Kotone is beside the folding chair', () => {
    const player = {x:-1.3,z:-2.4};
    const {entry,route,length} = chooseEntry(walk,space,player,kotone);
    assert.ok(entry.z < -4);
    assert.ok(length < 1.4);
    assert.equal(route.length,1);
    assert.ok(inTalkRange(walk,route[0],player));
    assert.ok(clearSegment((x,z)=>Math.hypot(x-kotone.x,z-kotone.z)>.67,
        [entry.x,entry.z],[route[0].x,route[0].z]));
});

test('use the side door for the far aisle, even when the player stands in the doorway', () => {
    for (const player of [{x:.57,z:.6},{x:.7,z:2.8}]) {
        const {entry,route,length} = chooseEntry(walk,space,player,kotone);
        assert.ok(entry.z > 2);
        assert.ok(Math.hypot(entry.x-player.x,entry.z-player.z)>.73);
        assert.ok(length < 1.8);
        assert.ok(inTalkRange(walk,route.at(-1) || entry,player));
    }
});

test('route around furniture to the first reachable conversation area', () => {
    const [walk,space] = room(0,2.5,3,1.2);
    const player = {x:0,z:5};
    let from = {x:0,z:0};
    const route = planApproach(walk,space,from,player);
    assert.ok(route.length>1);
    for (const to of route) {
        assert.ok(clearSegment(space.clear,[from.x,from.z],[to.x,to.z]));
        from = to;
    }
    assert.ok(inTalkRange(walk,from,player));
    assert.ok(Math.hypot(from.x-player.x,from.z-player.z)>.64);
});

test('neither a blocked approach nor a stale destination counts as arrival', () => {
    const aisle = {clear:(x,z)=>Math.abs(x)<2 && Math.abs(z)<3 && Math.abs(x)>.25};
    const actor = {x:-.6,z:0};
    const across = {x:.6,z:0};
    assert.deepEqual(planApproach(aisle,aisle,actor,across),[]);
    assert.equal(inTalkRange(aisle,actor,across),false);
    const moved = {x:-.6,z:2.7};
    assert.equal(inTalkRange(aisle,actor,moved),false);
    const route = planApproach(aisle,aisle,actor,moved);
    assert.ok(inTalkRange(aisle,route.at(-1),moved));
});
