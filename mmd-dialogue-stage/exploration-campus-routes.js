// Metres in the unified campus frame. These are places to visit, not a
// sequence to loop: the first pair stages the arrival, then each idol
// picks destinations around her own landmarks. Keep the open sightline
// from each fast-travel point to a nearby student.
const walks = {
    hmsz:['toschool', [1.7,-.8],[1.4,2.9],[3.3,1.6],[3.5,-4.5],[1.8,-7.2],[-1.4,-5.3],[-1.7,1.8]],
    ttmr:['toschool', [-1.4,-13],[-1,-8.7],[1.8,-11],[2.4,-18.7],[2.2,-22.6],[-1.3,-24.3],[-1.6,-19.1]],
    hrnm:['toschool', [11.5,2.3],[6.2,1.7],[8.7,3.3],[15,1.4],[19.5,2.6]],
    fktn:['courtyard', [-8.8,-108.2],[-10.7,-107.8],[-11,-103],[-6,-104],[-5,-110],[-10,-113],[-14,-112]],
    shro:['courtyard', [-10,-119],[-5,-118],[-13,-121],[-17,-126],[-22.5,-131.5],[-5,-123]],
    ssmk:['courtyard', [-5,-98],[-8,-99],[-9,-96],[-2,-96],[3,-94],[9,-96],[8,-93]],
    hski:['ground', [-184.9,-53],[-185.9,-51.2],[-181,-52.4],[-186,-58.6],[-192.5,-55.3],[-192,-48.5],[-182,-47.5]],
    hume:['ground', [-173,-54.5],[-179.2,-59.8],[-176.5,-67.3],[-166.4,-60],[-167,-49],[-176.2,-50.8]],
    kcna:['schoolgarden', [110.2,-114.6],[111.45,-113.55],[111.2,-119.7],[116.5,-118.5],[117,-111.4],[111,-109]],
    amao:['schoolgarden', [118,-103],[115,-102],[111.5,-106],[116.4,-108],[121,-109],[122,-101],[117,-100.5]],
    kllj:['rooftop', [73.7,-57.4],[71.6,-57.4],[71,-61.5],[74.4,-63.7],[74.2,-59],[72,-54.5],[75.5,-55]],
    krnh:['rooftop', [80,-66],[78.5,-64.4],[80.8,-64.5],[78.6,-72.9],[80.8,-72.3],[79,-68.5]],
    jsna:['hallexterior', [-94.8,-192.4],[-93,-191.2],[-98,-192],[-99,-197],[-95,-198],[-90.6,-193.5]],
    atbm:['hallexterior', [-106,-199],[-103,-202],[-108,-206],[-111,-202.5],[-104,-196],[-102,-196]],
};

const distance = (p,x,z) => Math.hypot(x-p.x,z-p.z);
export const residentZone = id => walks[id]?.[0];

// The full collision sampler only becomes available once all six exports
// have loaded. Use the starting marks to overlap the first model with them.
export function arrivalIdol(pose) {
    if (!pose) return 'hmsz';
    let nearest, range = 48;
    for (const [id,route] of Object.entries(walks)) {
        const [x,z] = route[1];
        const d = distance(pose,x,z);
        if (d<range) { nearest=id; range=d; }
    }
    return nearest;
}

// Use the same sampler as the player, carrying the elevation from the last
// step. In particular, a free point on the roof is not a street shortcut.
export function segment(space,from,x,z) {
    const dx=x-from.x, dz=z-from.z, length=Math.hypot(dx,dz);
    if (length<.01) return null;
    const count=Math.ceil(length/.08), sx=.11*dz/length, sz=-.11*dx/length;
    let y=from.y;
    for (let i=1;i<=count;i++) {
        const a=from.x+dx*i/count, b=from.z+dz*i/count;
        y=space.sample(a,b,y);
        if (y==null) return null;
        // Keep shoulders away from the corners of benches and planters.
        if ((i%2===0 || i===count) &&
            (space.sample(a+sx,b+sz,y)==null || space.sample(a-sx,b-sz,y)==null)) return null;
    }
    return {x,y,z};
}

// A visitor borrows a walk in her destination zone. Try the authored
// marks first, then nearby clear spots if a group arrives together.
export function createCampusRoute(space,{id,name},random=Math.random,zone=residentZone(id),actors=[],player) {
    if (!Object.hasOwn(walks,id)) return null;
    const trails=Object.values(walks).filter(walk=>walk[0]===zone);
    if (!trails.length) return null;
    if (residentZone(id)===zone) trails.unshift(...trails.splice(trails.indexOf(walks[id]),1));
    const landing=space.spawns?.[zone];
    const origin=landing && {x:landing.x,z:landing.z,y:space.sample(landing.x,landing.z)};
    let start, places;
    marks: for (const [dx,dz] of [[0,0],[1.5,0],[-1.5,0],[0,1.5],[0,-1.5]]) {
        for (const [, ...points] of trails) for (const [u,v] of points) {
            const x=u+dx, z=v+dz;
            if (actors.some(a=>a.zone===zone && (distance(a,x,z)<1.12 ||
                a.seat && distance(a.seat.front,x,z)<1.12))) continue;
            const spot=origin ? segment(space,origin,x,z) : {x,z,y:space.sample(x,z)};
            if (spot?.y==null || player && !player.fly && distance(player,x,z)<1.2) continue;
            start=spot;
            places=points;
            break marks;
        }
    }
    if (!start) return null;
    const [introX,introZ]=places[1];
    const yaw=Math.atan2(introX-start.x,introZ-start.z);
    let first=true, last=0, previous=-1;
    function nextPath(position) {
        if (first) {
            first=false;
            const toward=segment(space,position,introX,introZ);
            if (toward) {
                previous=last;
                last=1;
                return [toward];
            }
        }
        const offset=Math.floor(random()*places.length);
        // Try a varied stop first. If a detour or a new obstacle left the
        // walker in a corner, turn back to a reachable landmark.
        for (const vary of [true,false]) {
            for (let i=0;i<places.length;i++) {
                const index=(i+offset)%places.length;
                if (vary && (index===last || index===previous)) continue;
                let [x,z]=places[index];
                if (vary) {
                    x+=(random()-.5)*1.6;
                    z+=(random()-.5)*1.6;
                }
                if (distance(position,x,z)<(vary?2.4:1) || landing && distance(landing,x,z)<1.4) continue;
                const to=segment(space,position,x,z);
                if (!to) continue;
                previous=last;
                last=index;
                return [to];
            }
        }
        return [];
    }
    return {id,name,zone,...start,yaw,nextPath};
}

export function createCampusRoutes(space,roster,random=Math.random) {
    return roster.map(person=>createCampusRoute(space,person,random)).filter(Boolean);
}
