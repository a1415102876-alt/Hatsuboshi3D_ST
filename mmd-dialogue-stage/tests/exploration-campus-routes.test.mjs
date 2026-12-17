import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Mesh, PlaneGeometry } from '../vendor/three/build/three.module.js';
import { assembleCampus, placements } from '../exploration-campus-space.js';
import { createCampusRoutes } from '../exploration-campus-routes.js';

const { idols } = JSON.parse(readFileSync(new URL('../library.json', import.meta.url)));
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

// Keep the same stairs, floor levels, exterior walls and travel points as
// the viewer. The optional local mirror is not required by these tests.
function fixture(t) {
    const parts = {};
    for (const key of Object.keys(placements)) parts[key] = new Group();
    const bridge = new Mesh(new PlaneGeometry(6.48,65.095).rotateX(-Math.PI/2));
    bridge.name = 'Geo_bridge0';
    parts.courtyard.add(bridge);
    parts.rooftop.add(new Mesh(new PlaneGeometry(24,40).rotateX(-Math.PI/2)));
    const {space,dispose} = assembleCampus(parts,{});
    t.after(dispose);
    return space;
}

test('each student is assigned once and each arrival has a visible approaching greeter', t => {
    const space = fixture(t);
    const routes = createCampusRoutes(space,idols);
    const students = idols.filter(item=>!['nasr','hkne'].includes(item.id));
    assert.deepEqual(routes.map(({id,name})=>[id,name]),students.map(({id,name})=>[id,name]));
    assert.equal(routes.length,14);
    for (const [zone,p] of Object.entries(space.spawns)) {
        const here = routes.filter(actor=>actor.zone===zone);
        assert.ok(here.length>=2);
        const near = here.sort((a,b)=>distance(a,p)-distance(b,p))[0];
        if (zone==='toschool') assert.equal(near.id,'hmsz');
        assert.ok(distance(near,p)<(zone==='toschool'?6.5:5));
        const toStudent = Math.atan2(near.x-p.x,p.z-near.z);
        const toProducer = Math.atan2(p.x-near.x,p.z-near.z);
        assert.ok(Math.cos(p.yaw-toStudent)>.95);
        assert.ok(Math.cos(near.yaw-toProducer)>.95);
        const [next] = near.nextPath(near);
        assert.ok(distance(next,p)<distance(near,p) && distance(next,p)>1.4);
    }
});

test('seeded walks vary their destinations and traverse continuous floors, including courtyard stairs', t => {
    const space = fixture(t);
    let seed=1, usedSteps=false;
    const random = () => (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;
    for (const actor of createCampusRoutes(space,idols,random)) {
        let from=actor;
        const stops=new Set();
        for (let turn=0;turn<24;turn++) {
            const path=actor.nextPath(from);
            assert.ok(path.length,actor.id);
            for (const to of path) {
                const n=Math.ceil(distance(from,to)/.06);
                let y=from.y;
                for (let i=1;i<=n;i++) {
                    y=space.sample(from.x+(to.x-from.x)*i/n,from.z+(to.z-from.z)*i/n,y);
                    assert.ok(Number.isFinite(y),actor.id);
                }
                assert.ok(Math.abs(y-to.y)<1e-5);
                if (actor.zone==='courtyard' && Math.abs(to.y-from.y)>1) usedSteps=true;
                stops.add([Math.round(to.x),Math.round(to.z)].join(','));
                from=to;
            }
        }
        assert.ok(stops.size>=4);
    }
    assert.ok(usedSteps);
});

test('a new barrier across the opening path blocks the full segment and triggers replanning', () => {
    let blocked=false;
    const space = {sample:(_x,z)=>blocked && z>=.35 && z<=.75 ? null : 0};
    const [actor] = createCampusRoutes(space,[{id:'hmsz'}],()=>.5);
    blocked=true;
    const [next] = actor.nextPath(actor);
    assert.ok(next.z<.35);
    space.sample=()=>null;
    assert.deepEqual(actor.nextPath(next),[]);
    assert.deepEqual(createCampusRoutes(space,[{id:'hmsz'}]),[]);
});
