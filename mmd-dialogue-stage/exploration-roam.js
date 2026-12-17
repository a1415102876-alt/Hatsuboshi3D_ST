// Floor coordinates are in metres. Each route uses the same clearance checks
// as the preview camera, with a little extra room for swinging arms.
import { createWalkSpace } from './scene-collision.js';

const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
export const IDOL_RADIUS = 0.32;
const directions = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];

export function clearSegment(clear, a, b) {
    const count = Math.max(1, Math.ceil(distance(a,b)/0.055));
    for (let i=1; i<=count; i++) {
        const t = i/count;
        if (!clear(a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t)) return false;
    }
    return true;
}

// A bounded search keeps unreachable random targets inexpensive. Grid nodes
// are relative to the real start, so snapping never puts a foot through a wall.
export function planWalk(clear, start, goal, canStop = null, grid = .18) {
    // For an approach, the person at 'goal' occupies that cell. Search once
    // for the near edge of the conversation area, not for a path through them.
    if (!canStop) {
        if (!clear(...goal)) return [];
        if (clearSegment(clear, start, goal)) return [goal];
    }
    const queue = [{p:start, i:0, j:0, cost:0, score:0}];
    const best = new Map([[0,0]]);
    for (let visit=0; queue.length && visit<1800; visit++) {
        let index = 0;
        for (let k=1; k<queue.length; k++) if (queue[k].score < queue[index].score) index = k;
        const node = queue.splice(index,1)[0];
        if (node.cost > best.get(node.i*4096 + node.j)) continue;
        if (canStop ? canStop(...node.p) : distance(node.p,goal) < grid*1.5 && clearSegment(clear,node.p,goal)) {
            const path = [canStop ? node.p : goal];
            for (let n=canStop ? node.parent : node; n?.parent; n=n.parent) path.push(n.p);
            const result = [];
            let from = start;
            while (path.length) {
                const next = path.findIndex(p => clearSegment(clear,from,p));
                if (next < 0) return [];
                from = path[next];
                result.push(from);
                path.length = next;
            }
            return result;
        }
        for (const [di,dj] of directions) {
            const i=node.i+di, j=node.j+dj, key=i*4096+j;
            const cost=node.cost + grid*(di && dj ? Math.SQRT2 : 1);
            if (cost >= (best.get(key) ?? Infinity)) continue;
            const p=[start[0]+i*grid,start[1]+j*grid];
            if (!clearSegment(clear,node.p,p)) continue;
            best.set(key,cost);
            queue.push({p,i,j,cost,score:cost+distance(p,goal),parent:node});
        }
    }
    return [];
}

export function createRoamer(walk, start, player, random = Math.random) {
    const space = createWalkSpace(walk.bodies, IDOL_RADIUS);
    const state = {
        position: start.slice(), heading: Math.atan2(player[0]-start[0],player[1]-start[1]),
        route: [], speed: 0, wait: 0.35, paused: false,
    };
    if (!space.clear(...start)) throw new Error('偶像起点与场景障碍重叠');
    function plan(observer) {
        const from = state.position;
        const exclusion = Math.min(0.98,distance(from,observer)-0.001);
        const clear = (x,z) => space.clear(x,z) && Math.hypot(x-observer[0],z-observer[1]) >= exclusion;
        let searches = 0;
        // Near a dead end, first back out along a short clear stretch. A
        // distant goal need not be reachable from every narrow space.
        for (let attempt=0; attempt<60; attempt++) {
            const short = attempt >= 36;
            const a = random()*Math.PI*2;
            const radius = short ? 0.85 + random()*1.45 : 1.7 + random()*4.6;
            const center = attempt < 24 && distance(from,observer) < 10 ? observer : from;
            const goal = [center[0]+Math.sin(a)*radius, center[1]+Math.cos(a)*radius];
            if (!clear(...goal) || (!short && (distance(from,goal)<1.55 || distance(goal,observer)<1.45))) continue;
            if (clearSegment(clear,from,goal)) return [goal];
            if (++searches > 2) continue;
            const route = planWalk(clear,from,goal);
            if (route.length) return route;
        }
        return [];
    }
    state.advance = (dt,observer) => {
        state.speed = 0;
        if (state.paused || dt <= 0) return;
        state.wait -= dt;
        if (state.wait > 0) return;
        if (!state.route.length) {
            state.route = plan(observer);
            if (!state.route.length) { state.wait = 0.75; return; }
        }
        const [x,z] = state.position, goal = state.route[0];
        const desired = Math.atan2(goal[0]-x,goal[1]-z);
        const turn = angle(desired-state.heading);
        state.heading += Math.sign(turn)*Math.min(Math.abs(turn),dt*3.8);
        if (Math.abs(turn) > 0.4) return;
        const remaining = distance(state.position,goal);
        const stride = Math.min(remaining,dt*1.08);
        const next = [x+Math.sin(desired)*stride,z+Math.cos(desired)*stride];
        if (!space.clear(...next) || (distance(next,observer)<0.72 && distance(next,observer)<distance(state.position,observer))) {
            state.route = [];
            state.wait = 0.25;
            return;
        }
        state.speed = stride/dt;
        state.position = next;
        if (remaining <= stride+1e-6) {
            state.route.shift();
            if (!state.route.length) state.wait = 1.3 + random()*2.2;
        }
    };
    return state;
}
