import { clearSegment, planWalk } from './exploration-roam.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const angle = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const xy = p => [p.x,p.z];
const preferred = 1.36;
export const seatClearance = .41;
export const seated = pose => ['sit','phone','takePhone','look'].includes(pose.mode);

// Use the player's clearance for a final check: the player's position may be
// just outside the NPC's wider walkable area when standing against a wall.
export function inTalkRange(walk, actor, player) {
    if (distance(actor,player) > 1.7) return false;
    // The seated root overlaps the chair. Check the aisle from the same
    // point as when standing up, but measure distance from the actual seat.
    const start = seated(actor)
        ? [actor.x+Math.sin(actor.yaw)*seatClearance,actor.z+Math.cos(actor.yaw)*seatClearance]
        : xy(actor);
    return clearSegment(walk.clear,start,xy(player));
}

export function routeLength(start, path) {
    let total = 0;
    for (const point of path) {
        total += distance(start,point);
        start = point;
    }
    return total;
}

export function planApproach(walk, space, actor, player, other) {
    const clear = (x,z) => space.clear(x,z) && distance({x,z},player)>.64
        && (!other || distance({x,z},other)>.67);
    const bearing = angle(player,actor);
    const partner = other ? angle(player,other) : bearing;
    const start = xy(actor);
    // Try both sides of the other speaker and the near side of the player.
    // Composition is a preference, never a reason to circle a table.
    const angles = other ? [partner+.56,partner-.56,partner+.85,partner-.85] : [];
    for (const a of [0,.35,-.35,.7,-.7,1,-1]) angles.push(bearing+a);
    let best = Infinity, point;
    for (const a of angles) {
        for (const radius of [preferred,1.1,1.58]) {
            const q = {x:player.x+Math.sin(a)*radius,z:player.z+Math.cos(a)*radius};
            const spread = Math.acos(Math.cos(a-partner));
            const framing = other ? Math.abs(spread-.56) : 0;
            const score = distance(actor,q) + 1.4*Math.abs(radius-preferred) + .55*framing;
            if (score>=best || !clear(q.x,q.z) || !inTalkRange(walk,q,player)) continue;
            if (!clearSegment(clear,start,xy(q))) continue;
            best = score;
            point = q;
        }
    }
    if (point) return [point];
    if (inTalkRange(walk,actor,player)) return [];
    const near = (x,z) => distance({x,z},player)<=1.5 && inTalkRange(walk,{x,z},player);
    return planWalk(clear,start,xy(player),near).map(([x,z])=>({x,z}));
}

// Each group is one physical doorway. Skip occupied spawn positions and
// compare actual approaches from the two doors before showing the actor.
const doors = [
    [[-1.9,-4.56],[-2.92,-4.61],[-2.39,-4.52],[-3.18,-4.68],[-1.58,-4.21]],
    [[1.2,2.94],[1.51,2.94],[1.1,2.62],[.8,3.14],[.98,2.17],[0,3.06]],
];
export function chooseEntry(walk, space, player, other) {
    let best;
    for (const positions of doors) {
        const entry = positions.map(([x,z])=>({x,z})).find(q=>space.clear(q.x,q.z)
            && distance(player,q)>.73 && distance(other,q)>.7);
        if (!entry || (best && distance(entry,player)-1.7>=best.length)) continue;
        const route = planApproach(walk,space,entry,player,other);
        if (!route.length && !inTalkRange(walk,entry,player)) continue;
        const length = routeLength(entry,route);
        if (!best || length<best.length) best={entry,route,length};
    }
    return best;
}
