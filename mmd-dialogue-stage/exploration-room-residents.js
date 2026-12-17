import { entrances, entryFor } from './exploration-doors.js';
import { advancePractice, practiceMark } from './exploration-lesson-event.js';
import { eyeHeight, standingHeight } from './exploration-scene-space.js';
import { inTalkRange, planApproach } from './exploration-visit-approach.js';
import { clearSegment } from './exploration-roam.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const facing = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);

// Distances forward and sideways from the door. Keep the corridor centre
// clear. In the producer classroom the long table divides the two aisles.
function roomMarks(space,spawn,lesson,sceneId) {
    const marks = [];
    const practice = lesson && practiceMark(space,spawn);
    if (practice) marks.push(practice);
    const offsets = sceneId.includes('_classroom-')
        ? [[2.2,-1.15],[2,.84],[2,-2.45],[3.65,-1.6],[5.15,-1.45],[6.7,-.3],[6.45,1.95],[4.9,1.75],[3.6,1.6],
            [1,-1.8],[6.8,-1.4],[7.2,1],[3,-2.6],[5.5,2.6],[7.8,-1.6]]
        : [3.4,5.1,6.8,2.05,8.5,10.2,11.9].flatMap(d => [[d,-1],[d,1]]);
    if (lesson) {
        for (const side of [2.3,3.4]) {
            for (const d of [2.5,4,5.5,7,1]) offsets.push([d,side],[d,-side]);
        }
    }
    const sin = Math.sin(spawn.yaw), cos = Math.cos(spawn.yaw);
    for (const [forward,side] of offsets) {
        const x = spawn.x+sin*forward+cos*side, z = spawn.z-cos*forward+sin*side;
        const y = standingHeight(space,x,z,spawn.y);
        if (y == null || marks.some(m => distance(m,{x,z}) < 1)) continue;
        if (lesson && !clearSegment(space.clear,[spawn.x,spawn.z],[x,z])) continue;
        marks.push({x,y:y-eyeHeight,z,yaw:facing({x,z},spawn)});
    }
    return marks;
}

export function createRoomResidents({sceneId,space,roster,lesson,via}) {
    const door = entryFor(sceneId,via) || entrances.find(d => d.rooms.some(r => r.id === sceneId));
    const spawn = door?.rooms.find(r => r.id === sceneId)?.spawn;
    const marks = spawn ? roomMarks(space,spawn,lesson,sceneId) : [];
    const actors = [];
    const names = new Map(roster.map(person => [person.id,person.name]));

    // The host owns the roster and loaded models. Never replace an existing
    // actor just because her destination, activity or partner has changed.
    function sync(rows,player) {
        const wanted = new Map(rows.filter(r => names.has(r.id)).map(r => [r.id,r]));
        const removed = actors.filter(a => !wanted.has(a.id));
        for (const a of removed) actors.splice(actors.indexOf(a),1);
        const list = [...wanted.values()];
        const trainee = lesson && (list.find(r => r.mode === 'practice') ||
            list.find(r => !r.mode || r.mode === 'idle'));
        const ordered = trainee ? [trainee,...list.filter(row => row !== trainee)] : list;
        for (const row of ordered) {
            let actor = actors.find(a => a.id === row.id);
            if (!actor) {
                const mark = marks.find(m => (!player || player.fly || distance(m,player) > 1.15)
                    && actors.every(a => distance(m,a) >= 1));
                if (!mark) continue;
                actor = {...mark,id:row.id,name:names.get(row.id),zone:'lesson',ready:false,
                    face:'neutral',mode:'idle',speed:0,lookAt:null,path:[],retryPath:0};
                actors.push(actor);
            }
            if (actor.intent !== row.mode || actor.partnerId !== row.partnerId) {
                Object.assign(actor,{path:[],retryPath:0,lookAt:null,speed:0,mode:'idle'});
            }
            actor.intent = row.mode;
            actor.partnerId = row.partnerId;
            if (actor.training !== (row === trainee)) {
                actor.training = row === trainee;
                actor.practicing = actor.training;
                actor.practiceTime = 0;
            }
            actor.activity = actor.training ? (actor.practicing ? lesson.label : '短暂休息') : row.activity || '';
        }
        return removed;
    }

    function approach(a,target,player,dt) {
        const clear = (x,z) => space.clear(x,z)
            && actors.every(b => a === b || Math.hypot(x-b.x,z-b.z) >= .83)
            && (player.fly || Math.hypot(x-player.x,z-player.z) >= .9);
        // Don't close the aisle around the player while they're still at the door.
        const nearDoor = target === player && distance(player,spawn) < .65;
        if (nearDoor && !a.path.length) {
            const sin = Math.sin(spawn.yaw), cos = Math.cos(spawn.yaw);
            const side = Math.sign((a.x-spawn.x)*cos+(a.z-spawn.z)*sin) || 1;
            const x = spawn.x+sin*1.22+cos*side, z = spawn.z-cos*1.22+sin*side;
            if (distance(a,{x,z}) > .15 && clearSegment(clear,[a.x,a.z],[x,z])) {
                a.path = [{x,z}];
                a.goal = {x:target.x,z:target.z};
            }
        }
        if (inTalkRange(space,a,target)) {
            if (!nearDoor) a.path = [];
        } else if (a.retryPath <= 0 && (!a.path.length || distance(a.goal,target) > .65)) {
            a.path = planApproach(space,{clear},a,target);
            a.goal = {x:target.x,z:target.z};
            a.retryPath = a.path.length ? .45 : 1.5;
        }
        a.retryPath -= dt;
        const next = a.path[0];
        const yaw = facing(a,next || target);
        const delta = Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw));
        a.yaw += Math.sign(delta)*Math.min(Math.abs(delta),dt*3.8);
        if (!next) {
            a.lookAt = target === player ? player : {x:target.x,y:target.y+1.5,z:target.z};
            return;
        }
        if (Math.abs(delta) > .6 || dt <= 0) return;
        const step = Math.min(distance(a,next),1.35*dt);
        const x = a.x+step*Math.sin(yaw), z = a.z+step*Math.cos(yaw);
        const y = standingHeight(space,x,z,a.y+eyeHeight);
        if (y == null || !clearSegment(clear,[a.x,a.z],[x,z])) {
            a.path = [];
            return;
        }
        Object.assign(a,{x,y:y-eyeHeight,z,mode:'walk',speed:step/dt});
        if (distance(a,next) < .03) a.path.shift();
    }

    function tick(dt,player) {
        for (const a of actors) {
            if (!a.ready) continue;
            if (a.training) {
                advancePractice(a,lesson,dt);
                continue;
            }
            a.lookAt = null;
            a.speed = 0;
            a.mode = 'idle';
            if (a.intent === 'companion' || a.intent === 'seekPlayer') {
                if (!player.fly) approach(a,player,player,dt);
            } else if (a.intent === 'meet' || a.intent === 'together') {
                const partner = actors.find(b => b.id === a.partnerId && b !== a);
                if (partner) approach(a,partner,player,dt);
            }
        }
        return null;
    }

    function clearStep(player,x,y,z) {
        return player.fly || !actors.some(a => {
            if (!a.ready || Math.abs(a.y+eyeHeight-y) > 1.35) return false;
            const d = Math.hypot(a.x-x,a.z-z);
            return d < .8 && d < distance(a,player);
        });
    }
    return {actors,sync,tick,clearStep};
}
