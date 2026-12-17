// Lane 1 centre, measured halfway between the painted lines on
// Geo_ground_lane0_2. Offsets from the straight's end and the track's
// centre line, in campus metres. All four bends share these mesh cuts.
const bend = [
    [0,36.425],[1.700,36.326],[3.382,36.149],[5.055,35.893],
    [6.713,35.559],[8.354,35.148],[9.974,34.660],[11.570,34.098],
    [13.138,33.461],[14.674,32.752],[16.175,31.972],[17.638,31.122],
    [19.060,30.205],[20.437,29.223],[21.767,28.177],[23.047,27.070],
    [24.273,25.905],[25.444,24.684],[26.556,23.409],[27.608,22.083],
    [28.596,20.710],[29.519,19.292],[30.375,17.833],[31.162,16.335],
    [31.877,14.802],[32.521,13.237],[33.090,11.644],[33.585,10.026],
    [34.003,8.387],[34.344,6.730],[34.607,5.059],[34.792,3.377],
    [34.898,1.688],[34.925,0],
];

const east = -134.35, west = -203.25, centreZ = -85;
const loop = [];
for (const sign of [1,-1]) {
    const start = sign===1 ? east : west;
    for (const [dx,dz] of bend) loop.push([start+sign*dx,centreZ+sign*dz]);
    for (let i=bend.length-2;i>=0;i--) {
        const [dx,dz] = bend[i];
        loop.push([start+sign*dx,centreZ-sign*dz]);
    }
    // Five rows of hurdles span all eight lanes at x=-149 to -193.
    // Ease onto the red inner apron (z=-120) and rejoin after the last row.
    const straightZ = centreZ-sign*bend[0][1];
    for (let i=1;i<40;i++) {
        const x = start-sign*(east-west)*i/40;
        const t = sign===1 ? Math.min(1,i/6,(40-i)/6) : 0;
        loop.push([x,straightZ+(-120-straightZ)*t*t*(3-2*t)]);
    }
}

// Called once when starting a run. Return movement targets, including
// the join point at both ends, so the approach never counts towards a lap.
export function trackLap(space,actor) {
    if (![actor.x,actor.y,actor.z].every(Number.isFinite)) return [];
    let y = space.sample(actor.x,actor.z,actor.y);
    if (!Number.isFinite(y)) return [];
    let first = 0, nearest = Infinity;
    for (let i=0;i<loop.length;i++) {
        const [x,z] = loop[i];
        const distance = Math.hypot(x-actor.x,z-actor.z);
        if (distance<nearest) { first=i; nearest=distance; }
    }
    const path = [];
    let from = actor;
    for (let i=0;i<=loop.length;i++) {
        const [x,z] = loop[(first+i)%loop.length];
        const dx = x-from.x, dz = z-from.z;
        const steps = Math.ceil(Math.hypot(dx,dz)/.16);
        for (let step=1;step<=steps;step++) {
            y = space.sample(from.x+dx*step/steps,from.z+dz*step/steps,y);
            if (!Number.isFinite(y)) return [];
        }
        from = {x,y,z};
        path.push(from);
    }
    return path;
}
