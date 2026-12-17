import { createCampusRoute, createCampusRoutes, residentZone } from './exploration-campus-routes.js';
import { createCampusGreeting } from './exploration-campus-greeting.js';
import { createCampusFollow } from './exploration-campus-follow.js';
import { wrapAngle } from './exploration-visit-gaze.js';
import { eyeHeight } from './exploration-scene-space.js';
import { createCampusEvents } from './exploration-campus-events.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const face = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);

function turn(actor,goal,dt) {
    const difference = wrapAngle(goal-actor.yaw);
    const step = Math.min(Math.abs(difference)*(1-Math.exp(-dt*9)),dt*3.65);
    actor.yaw = wrapAngle(actor.yaw+Math.sign(difference)*step);
    return Math.abs(difference)-step;
}

function pause(actor) {
    actor.speed = 0;
    actor.mode = 'idle';
}

// All positions live in the simulation, even when the corresponding
// high-resolution model isn't resident. Never re-roll on a camera cut.
export function createCampusResidents(space,roster,random=Math.random,options={}) {
    const greet = createCampusGreeting(random);
    const resident = route => ({
        ...route, ready:false, mode:'idle', speed:0, pace:.92+random()*.32,
        path:[], wait:random()*.7, blocked:0, talking:false, lookAt:null,
        intent:'idle', partnerId:'', busy:false,
    });
    const actors = options.dynamic ? [] : createCampusRoutes(space,roster,random).map(resident);

    const events = createCampusEvents({...options,actors,space,random,advance,turn});
    const follow = createCampusFollow({actors,space,advance,turn,pause});

    // The model streamer keeps references to this array and its entries.
    // Only a departure or a zone change invalidates a loaded actor.
    function sync(rows,player) {
        const wanted = new Map(rows.map(row => [row.id,row]));
        const removed = actors.filter(a => wanted.get(a.id)?.zone !== a.zone);
        for (const a of removed) {
            events.cancel(a);
            actors.splice(actors.indexOf(a),1);
        }
        // Keep the original arrival marks for residents of each area
        // before assigning any visiting students to the remaining spaces.
        const arrivals = roster.filter(p => wanted.has(p.id) && !actors.some(a => a.id===p.id));
        for (const local of [true,false]) for (const person of arrivals) {
            const {zone} = wanted.get(person.id);
            if (!zone || (residentZone(person.id)===zone)!==local) continue;
            const route = createCampusRoute(space,person,random,zone,actors,player);
            if (route) actors.push(resident(route));
        }
        for (const a of actors) {
            const {mode='idle',partnerId='',activity=''} = wanted.get(a.id);
            if (a.intent!==mode || a.partnerId!==partnerId) {
                events.cancel(a);
                pause(a);
                Object.assign(a,{intent:mode,partnerId,busy:mode!=='idle',path:[],wait:mode==='together' ? .9 : 0,
                    blocked:0,retryPath:0,goal:null,paired:false,returning:false,lookAt:null,waving:false,talking:false});
            }
            a.scheduleActivity = activity;
        }
        // Cancelling the last person's local event can release a whole pair.
        for (const a of actors) if (!a.event) a.activity = a.scheduleActivity;
        return removed;
    }

    function advance(a,dt,player,pace=a.pace,running=false) {
        while (a.path.length && distance(a,a.path[0])<.035) a.path.shift();
        const target = a.path[0];
        if (!target) return pause(a);
        const angle = face(a,target);
        const delta = turn(a,angle,dt);
        if (delta>.62) return pause(a);
        // Only slow down at the destination. A lap has hundreds of samples.
        const speed = Math.min(a.speed+dt*3.8,pace,a.path.length>1 ? pace : Math.max(.35,distance(a,target)*2.45));
        const step = Math.min(speed*dt,distance(a,target));
        const x = a.x+Math.sin(angle)*step, z = a.z+Math.cos(angle)*step;
        let y = a.y;
        const samples = Math.max(1,Math.ceil(step/.12));
        for (let i=1;i<=samples;i++) {
            y = space.sample(a.x+(x-a.x)*i/samples,a.z+(z-a.z)*i/samples,y);
            if (y==null) break;
        }
        const closing = (other,radius) => {
            const next = Math.hypot(x-other.x,z-other.z);
            return next<radius && next<distance(a,other);
        };
        // Wait for passing traffic, then pick another destination. Walking
        // away is always possible, even if the player moved into the path.
        if (y==null || (!player.fly && Math.abs(a.y+eyeHeight-player.y)<1.35 && closing(player,1.12))
            || actors.some(b=>a!==b && Math.abs(a.y-b.y)<1.35 && closing(b,.83))) {
            a.blocked += dt;
            return pause(a);
        }
        Object.assign(a,{x,y,z,speed,mode:running ? 'run' : 'walk',blocked:0});
    }

    function stroll(a,dt,player) {
        a.wait = Math.max(0,a.wait-dt);
        if (a.wait>0) return pause(a);
        if (!a.path.length) a.path = a.nextPath(a);
        advance(a,dt,player);
        if (a.blocked>.85) {
            a.blocked = 0;
            a.wait = random()*.55;
            a.path = [];
        } else if (!a.path.length) a.wait = .8+random()*3;
    }

    function tick(dt,player,canSee,allowGreeting=true) {
        const line = greet(dt,actors,player,canSee,allowGreeting);
        for (const a of actors) {
            const speaking = a.id===line?.id;
            if (!speaking && a.waving) a.wait=.45;
            a.waving = speaking;
            a.talking = speaking;
            a.face = speaking ? 'smile' : 'neutral';
            a.lookAt = speaking ? player : null;
        }
        const conversation = events.tick(dt,player,canSee,allowGreeting && !line);
        for (const a of actors) {
            if (a.event) continue;
            if (a.scheduleActivity!=null) a.activity = a.scheduleActivity;
            if (a.busy) {
                follow(a,dt,player);
            } else if (a.waving) {
                pause(a);
                turn(a,face(a,player),dt);
            } else if (!a.ready && distance(player,a)<10 && !player.fly) {
                // Hold a nearby encounter while its model streams in.
                pause(a);
            } else {
                stroll(a,dt,player);
            }
        }
        return line || conversation;
    }
    function clearStep(player,x,y,z) {
        // If a model arrives after the player, let them separate freely.
        return !actors.some(a=>{
            if (!a.ready || Math.abs(a.y+eyeHeight-y)>1.35) return false;
            // Leave enough space for the actor to step forward when rising.
            const mark = a.seat && !a.path.length ? a.seat.front : a;
            const d = Math.hypot(mark.x-x,mark.z-z);
            return d<.72 && d<distance(mark,player);
        });
    }
    return {actors,tick,clearStep,sync};
}

// Find the visitor a spot in front of the moving idol. Check the whole
// approach to avoid spawning across a fence or on the floor below.
export function besideIdol(space,actor,actors) {
    if (actor.seat && ['sitDown','sit','stand','phone','look','takePhone'].includes(actor.mode)) {
        return besideIdol(space,{...actor,...actor.seat.front,seat:null},actors.filter(a=>a!==actor));
    }
    // Stay off the lane on a map jump. A player directly in front would
    // stop a runner or split a pair walking together.
    const sides = actor.event==='lap' || actor.event==='stroll' || actor.paired
        ? [1.13,-1.13,.9,-.9,.43,-.43,0] : [0,.43,-.43,.9,-.9,1.13,-1.13];
    for (const radius of [3.6,2.6,1.8,1.55]) {
        for (const offset of sides) {
            const yaw = actor.yaw+offset;
            const dx = Math.sin(yaw), dz = Math.cos(yaw);
            let y = actor.y;
            const steps = Math.ceil(radius/.12);
            for (let i=1;i<=steps;i++) {
                y = space.sample(actor.x+radius*dx*i/steps,actor.z+radius*dz*i/steps,y);
                if (y==null) break;
            }
            if (y==null || Math.abs(y-actor.y)>1) continue;
            const point = {x:actor.x+dx*radius,z:actor.z+dz*radius};
            if (actors.some(other=>other!==actor && Math.abs(other.y-y)<1.5 && distance(point,other)<1)) continue;
            return {...point,y:y+eyeHeight,yaw:wrapAngle(-yaw),pitch:Math.atan2(actor.y-y-.46,radius)};
        }
    }
    return space.spawns[actor.zone];
}
