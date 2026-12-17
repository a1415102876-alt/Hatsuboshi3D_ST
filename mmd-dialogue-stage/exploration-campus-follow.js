import { outing } from './exploration-campus-events.js';
import { segment } from './exploration-campus-routes.js';
import { clearSegment, planWalk } from './exploration-roam.js';
import { eyeHeight } from './exploration-scene-space.js';

const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const face = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);

// Use the same floor sampler and collision radii as the resident's actual
// steps. A direct path can include stairs. Local detours stay on this floor.
function approachPath(space,actors,a,target,player) {
    const d = distance(a,target);
    const y = target===player ? target.y-eyeHeight : target.y;
    const sight = (x,z) => Math.abs(a.y-y)<.7 &&
        clearSegment((u,v)=>space.sample(u,v,a.y)!=null,[x,z],[target.x,target.z]);
    if (d<=1.65 && sight(a.x,a.z)) return [];
    const others = actors.filter(b=>b!==a && Math.abs(b.y-a.y)<1.35);
    const avoidPlayer = !player.fly && Math.abs(player.y-eyeHeight-a.y)<1.35;
    const free = (x,z) => (!avoidPlayer || Math.hypot(x-player.x,z-player.z)>=1.13) &&
        others.every(b=>Math.hypot(x-b.x,z-b.z)>=.85);
    const start = [a.x,a.z];
    const to = segment(space,a,target.x,target.z);
    if (to && Math.abs(to.y-y)<.35 && d>1.4) {
        const x = target.x+(a.x-target.x)*1.4/d, z = target.z+(a.z-target.z)*1.4/d;
        if (clearSegment(free,start,[x,z])) return [{x,z}];
    }
    if (Math.abs(a.y-y)>.7) return null;
    // Cache the expensive campus sampler only during this local search.
    // Movement still checks each actual step against live obstacles.
    const floor = new Map();
    const clear = (x,z) => {
        if (!free(x,z) || Math.hypot(x-a.x,z-a.z)+Math.hypot(x-target.x,z-target.z)>=d+10) return false;
        const key = Math.round(x*5)*16384+Math.round(z*5);
        if (!floor.has(key)) floor.set(key,space.sample(x,z,a.y)!=null);
        return floor.get(key);
    };
    const close = (x,z) => Math.hypot(x-target.x,z-target.z)<=1.58 && sight(x,z);
    const path = planWalk(clear,start,[target.x,target.z],close,.6);
    return path.length ? path.map(([x,z])=>({x,z})) : null;
}

export function createCampusFollow({actors,space,advance,turn,pause}) {
    function faceTarget(a,b,dt,player) {
        pause(a);
        turn(a,face(a,b),dt);
        a.lookAt = b===player ? player : {x:b.x,y:b.y+1.49,z:b.z};
    }

    function approach(a,b,dt,player) {
        a.retryPath -= dt;
        if (a.blocked>.6) {
            a.path = [];
            a.blocked = 0;
            a.retryPath = 0;
        }
        if (a.retryPath<=0 && (!a.path.length || distance(a.goal,b)>.55)) {
            const path = approachPath(space,actors,a,b,player);
            a.goal = {x:b.x,z:b.z,near:path?.length===0};
            a.path = path || [];
            a.retryPath = path ? .32 : 1.4;
        }
        if (a.path.length) advance(a,dt,player,b===player ? 1.72 : 1.24);
        else if (a.goal?.near) {
            faceTarget(a,b,dt,player);
            return true;
        } else pause(a);
        return false;
    }

    function together(a,b,dt,player) {
        if (!a.paired) {
            const near = approach(a,b,dt,player);
            if (near) faceTarget(b,a,dt,player);
            else pause(b);
            if (!near || (a.wait-=dt)>0) return;
            // Alternate directions so a long appointment doesn't walk
            // both actors out of their scheduled zone.
            const paths = a.returning ? outing(space,b,a)?.reverse() : outing(space,a,b);
            a.wait = 1.6;
            if (!paths) return;
            [a.path,b.path] = paths;
            a.paired = b.paired = true;
            a.returning = !a.returning;
        }
        const ahead = distance(b,b.path[0] || b)-distance(a,a.path[0] || a);
        if (ahead>.4) pause(a); else advance(a,dt,player,1.04);
        if (ahead<-.4) pause(b); else advance(b,dt,player,1.04);
        if ((!a.path.length && !b.path.length) || a.blocked>1 || b.blocked>1) {
            for (const p of [a,b]) Object.assign(p,{paired:false,path:[],blocked:0,retryPath:0});
        }
    }

    return function follow(a,dt,player) {
        if (a.intent==='companion' || a.intent==='seekPlayer') {
            if (!player.fly && (!player.zone || player.zone===a.zone)) {
                return approach(a,player,dt,player);
            }
        } else if (a.intent==='meet' || a.intent==='together') {
            const b = actors.find(other=>other.id===a.partnerId && other!==a && other.zone===a.zone);
            if (b) {
                // One member drives a mutual rendezvous. Moving both toward
                // stale destinations would make them cross or oscillate.
                if (b.partnerId===a.id && b.intent===a.intent) {
                    if (a.id>b.id) return;
                    if (a.intent==='together') return together(a,b,dt,player);
                    if (approach(a,b,dt,player)) faceTarget(b,a,dt,player);
                    else pause(b);
                    return;
                }
                if (a.paired) Object.assign(a,{path:[],paired:false,retryPath:0,blocked:0});
                if (approach(a,b,dt,player) && b.intent==='waiting') faceTarget(b,a,dt,player);
                return;
            }
        }
        if (a.path.length || a.goal || a.paired) Object.assign(a,{path:[],goal:null,paired:false,retryPath:0,blocked:0});
        pause(a);
    };
}
