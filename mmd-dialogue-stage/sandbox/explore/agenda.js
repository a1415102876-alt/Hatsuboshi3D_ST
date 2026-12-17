import { residentZone } from '../../exploration-campus-routes.js';
import { lessonFor } from '../../exploration-lesson-event.js';
import { campusLocation } from '../../exploration-campus-map.js';
import { getSandboxLocation } from '../sandbox-world.js?v=20261125-scenes-v2';
import { createFreeSandboxState } from '../sandbox-free-core.js?v=20261213-debut-v2';
import { exploreLocationId, getExplorePlace } from './places.js';
import { createSchoolDay } from './day.js';
import { sandboxDaySource } from './sources.js';
import { transitAt } from './transit.js';

const outdoor = {正门:'toschool', 中庭:'courtyard', 操场:'school_ground', 花园:'inner_garden',
    天台:'idol_rooftop', 礼堂:'hall_exterior', 校舍:'inner_garden'};
export const playerPlace = (sceneId,pose) => sceneId==='campus'
    ? outdoor[campusLocation(pose)] || '' : exploreLocationId({sceneId});
const locationLabels = {toschool:'正门', courtyard:'中庭',inner_garden:'花园',school_ground:'操场',
    idol_rooftop:'天台',hall_exterior:'礼堂外',idol_corridor:'学园走廊'};
const label = id => locationLabels[id] || getSandboxLocation(id).label;

// Keep the full preview cast in the original six zones at 08:00. Each
// practice or meeting draws its participants from that same set of people.
export function demoDay(roster,day=1) {
    const people=roster.filter(p=>residentZone(p.id)).map(({id,name})=>({
        id,name,locationId:exploreLocationId({sceneId:'campus',zone:residentZone(id)}),
    }));
    const intents=people.map(p=>({id:'home-'+p.id,kind:'schedule',locationId:p.locationId,
        people:[p.id],start:480,end:1440,label:'',priority:10}));
    for (const [i,locationId] of ['vocal_room','visual_room','dance_room'].entries()) {
        const lesson=lessonFor(getExplorePlace(locationId).sceneId);
        for (const hour of [8,11,14,17]) {
            const start=hour*60+5+i*4;
            intents.push({id:'class-'+start,kind:'practice',people:[lesson.id],locationId,
                label:lesson.label,start,end:start+40,priority:90});
        }
    }
    // A prearranged meeting followed by a shared walk. The first participant
    // can arrive earlier, and an interruption cancels the dependent outing.
    const friends=day%2 ? ['hume','kcna'] : ['kllj','ssmk'];
    intents.push(
        {id:'morning',kind:'meet',people:friends,locationId:'inner_garden',
            start:483,end:500,wait:15,label:'在花园碰面',priority:60},
        {id:'morning-walk',kind:'together',people:friends,locationId:'courtyard',
            start:500,end:525,after:'morning',label:'一起去中庭散步',priority:55},
        {id:'review',kind:'appointment',people:['jsna'],locationId:'home_classroom',
            start:505,end:545,label:'整理会议资料',priority:80},
        {id:'hall',kind:'meet',people:['hrnm','amao'],locationId:'idol_corridor',
            start:540,end:570,label:'下课后在走廊见面',priority:60},
    );
    return createSchoolDay({day,minute:480,playerId:'toschool',people,intents,produced:['hmsz']});
}

export function copyDay(state) {
    const source=sandboxDaySource(state);
    const produced=source.people.filter(p=>state.roster[p.id]?.isProduced).map(p=>p.id);
    return createSchoolDay({...source,source:'sandbox',produced});
}

export function nextSchoolDay(world,roster) {
    if (world.source==='demo') return demoDay(roster,world.day+1);
    // A sandbox copy only carries timetable inputs. Do not run the host's
    // overnight quest, energy, relationship or story settlement.
    const base=createFreeSandboxState({startMode:'encounter'});
    const source=sandboxDaySource({...base,day:world.day+1});
    return createSchoolDay({...source,source:'sandbox',relations:world.relations,produced:world.produced});
}

export function daySnapshot(world,canImport,actors=[]) {
    const {day,minute,playerId,source,paused,log}=world;
    const invited=new Set(world.intents.filter(t=>t.kind==='invitation' &&
        ['traveling','waiting','active','blocked'].includes(t.status)).flatMap(t=>t.people));
    const people=world.people.map(p=>{
        const leg=p.trip && transitAt(p.trip.plan,minute-p.trip.start);
        const actor=actors.find(a=>a.id===p.id);
        const activity=p.trip ? (leg && leg.toId!==p.trip.toId ? '途经'+label(leg.toId)+' · ' : '')+
            '还需 '+(p.trip.arrival-minute)+' 分钟' : actor?.activity || p.activity || '自由活动';
        return {id:p.id,name:p.name,place:label(p.trip?.toId || p.locationId),activity,traveling:!!p.trip,
            here:!p.trip && p.locationId===playerId,companion:world.companions.includes(p.id),
            invited:invited.has(p.id),visitable:!p.trip && !!getExplorePlace(p.locationId)};
    });
    const intents=world.intents.filter(t=>t.kind!=='schedule' && t.end>minute && t.status!=='cancelled')
        .sort((a,b)=>a.start-b.start).map(t=>({
            start:t.start,end:t.end,label:t.label,status:t.status,place:label(t.locationId),
            names:t.people.map(id=>people.find(p=>p.id===id).name),
        }));
    return {day,minute,source,paused,locationName:label(playerId),log,intents,people,canImport};
}
