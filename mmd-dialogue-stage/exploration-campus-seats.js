import { placements } from './exploration-campus-space.js';
import { benchSeat, courtyardWalk } from './exploration-courtyard.js';
import { IDOL_RADIUS } from './exploration-roam.js';
import { seatClearance } from './exploration-visit-approach.js';

// The exported benches are 1.64 m wide. Keep the two centres farther
// apart than the 0.83 m separation used by strolling residents.
const offset = .43;

export function campusSeats(shapes,space) {
    const origin = placements.courtyard;
    const sin = Math.sin(origin.yaw), cos = Math.cos(origin.yaw);
    const benches = [];
    for (const [index,shape] of shapes.entries()) {
        if (shape.type!=='box' || !/bench/i.test(shape.path)) continue;
        const seat = benchSeat(shape);
        const cx = origin.x+cos*seat.x+sin*seat.z;
        const cz = origin.z-sin*seat.x+cos*seat.z;
        const yaw = origin.yaw+seat.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const halfWidth = Math.hypot(...shape.halfAxes[0]);
        const slots = [];
        for (const side of halfWidth>=offset+IDOL_RADIUS ? [-offset,offset] : [0]) {
            const x = cx+side*fz, z = cz-side*fx;
            // The seated root overlaps the solid bench. Only its standing
            // mark can be sampled or used as a walking destination.
            const front = {x:x+seatClearance*fx,z:z+seatClearance*fz};
            const y = space.sample(front.x,front.z,origin.y);
            if (Number.isFinite(y)) slots.push({x,y,z,yaw,front:{...front,y}});
        }
        // Several instances have identical exported paths.
        if (slots.length) benches.push({id:'bench-'+index,slots});
    }
    return benches;
}

export function seatApproach(space,actor,slot) {
    const {front} = slot;
    // Keep the search on the plaza floor, away from the upper ring and
    // stairs. The courtyard planner can detour around the pond and stage.
    const clear = (x,z) => space.sample(x,z,front.y)===front.y;
    if (actor.y!==front.y || !clear(actor.x,actor.z)) return null;
    const path = courtyardWalk(clear,[actor.x,actor.z],[front.x,front.z]);
    return path.length ? path.map(([x,z])=>({x,y:front.y,z})) : null;
}
