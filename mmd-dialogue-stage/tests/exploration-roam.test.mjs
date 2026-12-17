import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalkSpace, projectCollider } from '../scene-collision.js';
import { planWalk, clearSegment, createRoamer, IDOL_RADIUS } from '../exploration-roam.js';

function box(x,z,w,d) {
    return projectCollider({ type:'box', center:[x,0.5,z], halfAxes:[[w/2,0,0],[0,0.5,0],[0,0,d/2]] });
}

test('walk around a desk without cutting through its corners', () => {
    const {clear} = createWalkSpace([box(0,0,1.2,2)], IDOL_RADIUS);
    let point = [-2,0];
    const path = planWalk(clear,point,[2,0]);
    assert.ok(path.length > 1);
    assert.deepEqual(path.at(-1),[2,0]);
    for (const next of path) {
        assert.ok(clearSegment(clear,point,next));
        point = next;
    }
    assert.deepEqual(planWalk(clear,point,[0,0]),[]);
});

test('closed doors separate the navigable regions', () => {
    const clear = (x,z) => Math.abs(x)<2 && Math.abs(z)<2 && Math.abs(x)>0.3;
    assert.deepEqual(planWalk(clear,[-1,0],[1,0]),[]);
});

test('random walks pause, respect the floor plan and resume after a stop', () => {
    const space = createWalkSpace([box(0,0,1,1),box(0,3,7,0.1),box(0,-3,7,0.1),
        box(-3,0,0.1,7),box(3,0,0.1,7)]);
    let seed = 27;
    const observer = [1.4,-1.4];
    const actor = createRoamer(space,[-1,1],observer,() => (seed=seed*16807%2147483647)/2147483647);
    let stops = 0;
    for (let i=0; i<1800; i++) {
        const previous = actor.position;
        actor.advance(1/30,observer);
        const [x,z] = actor.position;
        assert.ok(space.clear(x,z) && Math.abs(x)<3 && Math.abs(z)<3);
        assert.ok(Math.hypot(x-previous[0],z-previous[1]) <= 1.08/30 + 1e-6);
        assert.ok(Math.hypot(x-observer[0],z-observer[1]) >= 0.72);
        if (actor.speed && actor.wait>1) stops++;
        if (i===300) {
            actor.paused = true;
            actor.advance(1,observer);
            assert.deepEqual(actor.position,[x,z]);
            assert.equal(actor.speed,0);
            actor.paused = false;
        }
    }
    assert.ok(stops>=4);
});

test('a moving observer interrupts a route and triggers replanning', () => {
    const actor = createRoamer(createWalkSpace([]),[0,0],[0,3],() => 0.25);
    actor.route = [[0,4]];
    for (let i=0; i<30 && actor.route.length; i++) actor.advance(1/30,[0,1]);
    assert.ok(actor.position[1] <= 0.28);
    assert.equal(actor.route.length,0);
    for (let i=0; i<10; i++) actor.advance(1/30,[0,1]);
    assert.ok(actor.route.length>0);
    assert.notDeepEqual(actor.route.at(-1),[0,4]);
});
