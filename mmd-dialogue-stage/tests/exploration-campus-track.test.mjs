import test from 'node:test';
import assert from 'node:assert/strict';
import { trackLap } from '../exploration-campus-track.js';
import { createCampusRoutes } from '../exploration-campus-routes.js';

const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const hurdles = [-149,-160,-171,-182,-193];
const field = {
    sample(x,z,previous) {
        if (previous!=null && Math.abs(previous-3)>.35) return null;
        if (z<=-120.6 && z>=-130 && hurdles.some(h=>Math.abs(h-x)<.35)) return null;
        return 3;
    },
};

test('both field residents join nearby and run one complete lap with a continuous return', () => {
    const runners = createCampusRoutes(field,[{id:'hski'},{id:'hume'}]);
    assert.equal(runners.length,2);
    for (const actor of runners) {
        const lap = trackLap(field,actor);
        assert.ok(distance(actor,lap[0])<6.1);
        assert.equal(lap[0].z,-48.575);
        assert.deepEqual(lap[0],lap.at(-1));
        let length=0;
        for (let i=1;i<lap.length;i++) {
            const d = distance(lap[i-1],lap[i]);
            assert.ok(d>0 && d<1.8);
            assert.equal(lap[i].y,3);
            length+=d;
        }
        assert.ok(Math.abs(length-361.38)<.02);
        // The real track has flat straights and offset ends. Check both
        // tangent points, a bend sample and the inner apron by the hurdles.
        for (const [x,z] of [[-134.35,-48.575],[-115.29,-54.795],[-99.425,-85],
            [-203.25,-121.425],[-238.175,-85],[-168.8,-120]]) {
            assert.ok(lap.some(p=>distance(p,{x,z})<.001),[x,z].join(','));
        }
    }
});

test('an actor already on a bend can start another lap without an approach or a shared path', () => {
    const actor = Object.freeze({x:-99.425,y:3,z:-85});
    const lap = trackLap(field,actor);
    assert.ok(distance(lap[0],actor)<.001);
    assert.ok(lap[1].z<actor.z);
    lap.shift();
    lap[0].x=0;
    const next = trackLap(field,actor);
    assert.ok(distance(next[0],actor)<.001);
    assert.ok(distance(next[1],actor)<1.8);
});

test('blocked approach, obstacle between targets or invalid floor cancels the entire route', () => {
    const actor = {x:-184.9,y:3,z:-53};
    const blocked = obstacle => ({sample:(x,z,y)=>obstacle(x,z) ? null : field.sample(x,z,y)});
    assert.deepEqual(trackLap(blocked((x,z)=>Math.abs(z+50)<.15 && x<-180),actor),[]);
    // This strip crosses the far straight halfway between two targets.
    assert.deepEqual(trackLap(blocked((x,z)=>Math.abs(x+169.66)<.1 && z<-119),actor),[]);
    assert.deepEqual(trackLap(field,{...actor,y:12.8}),[]);
    assert.deepEqual(trackLap(field,{...actor,x:NaN}),[]);
});
