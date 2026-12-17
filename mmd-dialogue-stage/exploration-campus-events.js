import { createEncounterPlanner, encounterLines } from './sandbox/explore/encounters.js';
import { createInitialRelations, getRelation } from './sandbox/sandbox-free-relations.js?v=20261208-free-relations-v2';
import { campusSeats, seatApproach } from './exploration-campus-seats.js';
import { trackLap } from './exploration-campus-track.js';
import { segment } from './exploration-campus-routes.js';
import { phonePropForIdol } from './stage-props.js';

const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
const face = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const idle = a => { a.mode='idle'; a.speed=0; };
const free = a => !a.busy && !a.event && !a.waving && !a.afterGreeting;
const standTime = 1.38, phoneTime = 1.10;

function phase(job,name,activity) {
    job.phase = name;
    job.elapsed = 0;
    for (const a of job.people) a.activity = activity;
}

// At the end of a conversation the friends are already side by side
// relative to either perpendicular. Validate the two lanes together.
export function outing(space,a,b) {
    for (const length of [7,4,2.5]) for (const sign of [1,-1]) {
        const angle = face(a,b) + sign*Math.PI/2;
        const dx = Math.sin(angle)*length, dz = Math.cos(angle)*length;
        const first = segment(space,a,a.x+dx,a.z+dz);
        const second = first && segment(space,b,b.x+dx,b.z+dz);
        if (second) return [[first],[second]];
    }
}

// Reserve a bench as a unit. Assign the two approaches in the same order
// as the starting positions, so neither walker crosses the other's path.
function findBench(benches,space,people) {
    const options = [];
    for (const bench of benches) {
        if (bench.busy || bench.slots.length<people.length) continue;
        for (const slots of [bench.slots,[...bench.slots].reverse()]) {
            const cost = people.reduce((sum,p,i)=>sum+distance(p,slots[i].front),0);
            options.push({bench,slots,cost});
        }
    }
    options.sort((a,b)=>a.cost-b.cost);
    for (const {bench,slots} of options.slice(0,4)) {
        const paths = people.map((a,i)=>seatApproach(space,a,slots[i]));
        if (paths.every(Boolean)) return {bench,slots,paths};
    }
}

// The preview clock runs only while this scene is active. Eligibility and
// reservations depend on simulated positions, never on a loaded GLB or FPS.
export function createCampusEvents({actors,space,benches=[],state,random,advance,turn}) {
    const world = state || {relations:createInitialRelations()};
    const planner = createEncounterPlanner({state:world,random});
    const seats = campusSeats(benches,space);
    const jobs = new Set();
    let now=0, checkRun=3, checkPhone=3.6, checkBench=5, checkPairs=6;
    let runner=0, reader=0;

    function start(kind,people,paths,activity,extras={}) {
        const job = {kind,people,elapsed:0,phase:'approach',...extras};
        if (job.bench) job.bench.busy = true;
        people.forEach((a,i)=>{
            Object.assign(a,{event:kind,activity,path:paths[i],blocked:0,wait:0,seat:job.slots?.[i]});
        });
        jobs.add(job);
    }

    function finish(job) {
        const [a,b] = job.people;
        if (b) planner.complete(a,b,now);
        if (job.bench) job.bench.busy = false;
        for (const actor of job.people) {
            idle(actor);
            Object.assign(actor,{event:null,activity:'',seat:null,path:[],blocked:0,wait:.6,
                modeTime:undefined,face:'neutral',lookAt:null,talking:false});
        }
        jobs.delete(job);
    }

    function schedule() {
        if (now>=checkRun) {
            checkRun=now+6;
            const field=actors.filter(a=>a.zone==='ground');
            if (field.length && !field.some(a=>a.event==='lap')) {
                const a=field[runner%field.length];
                const path=free(a) && trackLap(space,a);
                if (path?.length) {
                    start('lap',[a],[path],'跑步练习');
                    runner++;
                }
            }
        }
        if (seats.length && now>=checkPhone) {
            checkPhone=now+5;
            const readers=actors.filter(a=>a.zone==='courtyard' && phonePropForIdol(a.id));
            const a=readers.length && readers[reader%readers.length];
            if (a && free(a) && !readers.some(p=>p.event==='phone')) {
                const rest=findBench(seats,space,[a]);
                if (rest) {
                    start('phone',[a],rest.paths,'去长椅休息',rest);
                    checkPhone=now+44;
                    reader++;
                }
            }
        }
        if (seats.length && now>=checkBench) {
            checkBench=now+6;
            const [a,b]=actors.filter(p=>free(p) && p.zone==='courtyard');
            if (a && b && planner.available(a,b,now)) {
                const pair=getRelation(world,a.id,b.id);
                const rest=pair?.affinity>=0 && (pair.tension<60 || pair.affinity>=60) && findBench(seats,space,[a,b]);
                if (rest) {
                    start('bench',[a,b],rest.paths,'去长椅聊天',{
                        ...rest,lines:encounterLines('chat',pair,random()),
                    });
                    checkBench=now+48;
                }
            }
        }
        if (now<checkPairs) return;
        checkPairs=now+2;
        const match=planner.choose(actors.filter(free),now,(a,b)=>!!segment(space,a,b.x,b.z));
        if (!match) return;
        const {a,b,kind,lines}=match;
        if (kind==='ignore') return planner.complete(a,b,now);
        const angle=face(b,a);
        const target={x:b.x+1.24*Math.sin(angle),z:b.z+1.24*Math.cos(angle)};
        start(kind,[a,b],[distance(a,b)>1.3 ? [target] : [],[]],'碰面',{lines});
    }

    function chat(job) {
        const [a,b]=job.people;
        const turnIndex=Math.floor(job.elapsed/2.9);
        if (turnIndex>=job.lines.length) return;
        const speaker=job.people[turnIndex%2];
        for (const actor of job.people) {
            const other=actor===a ? b : a;
            actor.lookAt={x:other.x,y:other.y+(job.bench?1.06:1.49),z:other.z};
            actor.face=job.kind==='argue' ? 'angry' : 'smile';
        }
        speaker.talking=job.elapsed%2.9<2.55;
        if (job.line?.index!==turnIndex) {
            job.line={index:turnIndex,id:speaker.id,text:job.lines[turnIndex]};
        }
        return job.line;
    }

    function encounter(job,dt,player) {
        const [a,b]=job.people;
        if (job.phase==='approach') {
            advance(a,dt,player);
            idle(b);
            turn(b,face(b,a),dt);
            if (a.blocked>2 || job.elapsed>22) return finish(job);
            if (a.path.length || turn(a,face(a,b),dt)>.15) return;
            if (job.kind==='stroll') {
                job.outing=outing(space,a,b);
                if (!job.outing) job.lines=encounterLines('chat',getRelation(world,a.id,b.id),random());
            }
            phase(job,'talk',job.kind==='argue' ? '争执' : '聊天');
        }
        if (job.phase==='talk') {
            turn(b,face(b,a),dt);
            const line=chat(job);
            if (line) return line;
            if (!job.outing) return finish(job);
            [a.path,b.path]=job.outing;
            phase(job,'walk','结伴散步');
        }
        for (const actor of job.people) {
            const other=actor===a?b:a;
            // Slow the leader if the other walker has to yield to the player.
            if (distance(actor,actor.path[0] || actor)+.45 <
                distance(other,other.path[0] || other)) idle(actor);
            else advance(actor,dt,player,1.04);
        }
        if ((!a.path.length && !b.path.length) || a.blocked>2 || b.blocked>2 || job.elapsed>15) finish(job);
    }

    function rest(job,dt,player) {
        const pair = job.people.length===2;
        if (job.phase==='approach') {
            let aligned=true;
            for (const a of job.people) {
                advance(a,dt,player);
                if (a.blocked>2.5 || job.elapsed>32) return finish(job);
                if (a.path.length || turn(a,a.seat.yaw,dt)>.08) aligned=false;
            }
            if (!aligned) return;
            phase(job,'sitDown','入座');
        }
        const t=job.elapsed;
        const exiting=job.phase==='stepOut';
        if (job.phase==='sitDown' || exiting) {
            // The seat overlaps its collider. Only interpolate between its
            // validated approach mark and the reserved spot on the cushion.
            const u=Math.min(1,t/(exiting ? .46 : .58));
            const blend=exiting ? 1-u : u*u*(3-2*u);
            for (const a of job.people) {
                const {front,x,z}=a.seat;
                a.x=front.x+(x-front.x)*blend;
                a.z=front.z+(z-front.z)*blend;
            }
        }
        for (const a of job.people) {
            a.modeTime=t;
            a.mode=exiting?'walk':job.phase;
            a.speed=exiting ? .88 : 0;
        }
        if (job.phase==='sitDown' && t>=standTime) {
            if (pair) phase(job,'sit','坐着聊天');
            else phase(job,'takePhone','拿出手机');
        } else if (job.phase==='sit') {
            const line=chat(job);
            if (line || t<12) return line;
            phase(job,'stand','起身');
        } else if (job.phase==='takePhone' && t>=phoneTime) phase(job,'phone','看手机');
        else if (job.phase==='phone' && t>=19) phase(job,'look','收起手机');
        else if (job.phase==='look' && t>=phoneTime) phase(job,'stand','起身');
        else if (job.phase==='stand' && t>=standTime) phase(job,'stepOut','离开长椅');
        else if (exiting && t>=.46) finish(job);
    }

    function tick(dt,player,canSee,allowLine) {
        now+=dt;
        // Give a greeter a moment to resume the interrupted walk before
        // somebody else invites them away.
        for (const a of actors) {
            if (a.waving) a.afterGreeting = 3;
            else if (a.afterGreeting) a.afterGreeting = Math.max(0,a.afterGreeting-dt);
        }
        schedule();
        let audible=null, nearest=10;
        for (const job of jobs) {
            job.elapsed+=dt;
            const [a]=job.people;
            if (job.kind==='lap') {
                advance(a,dt,player,2.46,true);
                if (!a.path.length || a.blocked>5) {
                    finish(job);
                    checkRun=now+14;
                }
                continue;
            }
            const line=job.bench ? rest(job,dt,player) : encounter(job,dt,player);
            if (!allowLine || !line || player.fly) continue;
            const speaker=job.people.find(p=>p.id===line.id);
            const range=distance(speaker,player);
            if (!speaker.ready || range>=nearest || Math.abs(speaker.y+1.5-player.y)>2) continue;
            if (job.lastLine!==line || now>=job.nextCheck) {
                job.lastLine=line;
                job.nextCheck=now+.15;
                job.visible=canSee(speaker,player);
            }
            if (job.visible) { audible=line; nearest=range; }
        }
        return audible;
    }
    function cancel(actor) {
        for (const job of jobs) {
            if (!job.people.includes(actor)) continue;
            for (const a of job.people) {
                if (a.seat && !a.path.length) Object.assign(a,a.seat.front);
            }
            finish(job);
        }
    }
    return {tick,cancel};
}
