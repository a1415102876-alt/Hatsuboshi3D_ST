import { entryFor } from './exploration-doors.js';
import { eyeHeight, standingHeight } from './exploration-scene-space.js';

const lessons = [
    ['vocal', 'ttmr', '声乐练习', 'vo-idle'],
    ['visual', 'fktn', '表现力练习', 'vi-idle-ac'],
    ['dance', 'ssmk', '舞蹈练习', 'da-idle'],
].map(([room,id,label,clip]) => ({
    id, label, sceneId:`env_3d_lesson_${room}room-00-00-noon`,
    motion:`motions/cmmn-body/mot_lesson_chr_cmmn_cmmn-${clip}-001_lp_b.vmd`,
}));

export function lessonFor(sceneId) {
    return lessons.find(lesson => lesson.sceneId === sceneId) ?? null;
}

// Look slightly to either side of the doorway's sightline. Leave space for
// the full motion and check the approach so a curtain can't hide the actor.
export function practiceMark(space,spawn) {
    for (const distance of [4.2,3.6,5]) {
        candidate: for (const turn of [.23,-.23]) {
            const dx = Math.sin(spawn.yaw+turn), dz = -Math.cos(spawn.yaw+turn);
            const x = spawn.x+dx*distance, z = spawn.z+dz*distance;
            const y = standingHeight(space,x,z,spawn.y);
            if (y == null) continue;
            for (let step = .15; step < distance; step += .15) {
                if (standingHeight(space,spawn.x+dx*step,spawn.z+dz*step,spawn.y) == null) continue candidate;
            }
            for (let i = 0; i < 8; i++) {
                const angle = i*Math.PI/4;
                if (standingHeight(space,x+.65*Math.sin(angle),z+.65*Math.cos(angle),y) == null) continue candidate;
            }
            return {x,y:y-eyeHeight,z,yaw:Math.atan2(-dx,-dz)};
        }
    }
    return null;
}

export function advancePractice(actor,lesson,dt) {
    if (!actor.ready) return;
    actor.practiceTime = ((actor.practiceTime || 0)+dt)%23;
    actor.practicing = actor.practiceTime < 18;
    actor.activity = actor.practicing ? lesson.label : '短暂休息';
}

export function createLessonEvent(lesson,space,roster) {
    if (!lesson) return null;
    const idol = roster.find(person => person.id === lesson.id);
    const room = entryFor(lesson.sceneId,'special')?.rooms.find(room => room.id === lesson.sceneId);
    if (!idol || !room) return null;
    const mark = practiceMark(space,room.spawn);
    if (!mark) return null;
    const actor = {id:idol.id,name:idol.name,...mark,zone:'lesson',mode:'idle',face:'neutral',
        speed:0,ready:false,practicing:true,activity:lesson.label};
    function tick(dt) {
        advancePractice(actor,lesson,dt);
    }
    function clearStep(player,x,y,z) {
        if (!actor.ready || player.fly || Math.abs(actor.y+eyeHeight-y) > 1.35) return true;
        const distance = Math.hypot(actor.x-x,actor.z-z);
        return distance >= .8 || distance >= Math.hypot(actor.x-player.x,actor.z-player.z);
    }
    return {actors:[actor],tick,clearStep};
}
