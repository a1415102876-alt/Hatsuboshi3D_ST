import { canonicalFreeIdolId, resolveFreeWorldLocations } from '../sandbox-free-core.js?v=20261213-debut-v2';
import { DEBUT_GATHER_MINUTES, DEBUT_LATE_MINUTES, DEBUT_SLOTS } from '../sandbox-free-debut.js?v=20261213-debut-v2';
import { canonicalStoryIdol } from '../sandbox-story-guide.js?v=20261125-calendar-v1';
import { canonicalSandboxLocationId, SANDBOX_LOCATIONS } from '../sandbox-world.js?v=20261125-scenes-v2';
import { resolveRealL1 } from './world.js';

const dayEnd = 24*60;
const locations = new Set(SANDBOX_LOCATIONS.map(place => place.id));
const world = state => resolveFreeWorldLocations(state,{l1Resolver:resolveRealL1});
// Include the 21:00 return home and the exact waiting-room edges of
// debutWaitingStay (one hour before gathering through the last late minute).
const boundaries = [6,8,10,12,14,16,18,20,21,22].map(hour => hour*60)
    .concat(DEBUT_SLOTS.flatMap(({start}) => [start-DEBUT_GATHER_MINUTES-60,start+DEBUT_LATE_MINUTES+1]))
    .sort((a,b) => a-b);

// Keep the underlying timetable while an appointment or a companion
// overrides it. The fallback timetable changes every two hours, even
// though most campus profiles only change at noon, 14:00 and 18:00.
function timetable(state) {
    const intents = [], previous = new Map();
    const base = {...state,companions:[],worldOverrides:{}};
    for (const start of boundaries) {
        for (const {idolId,locationId,activity,source} of Object.values(world({...base,clockMinutes:start}))) {
            const last = previous.get(idolId);
            if (last?.locationId===locationId && last.label===activity) continue;
            if (last) last.end = start;
            const booked = source==='l2_schedule';
            const intent = {
                id:`routine-${state.day}-${idolId}-${start}`, kind:booked ? 'appointment' : 'schedule', people:[idolId],
                locationId, start, end:dayEnd, label:activity, priority:booked ? 80 : 10,
            };
            previous.set(idolId,intent);
            intents.push(intent);
        }
    }
    return intents.filter(intent => intent.end>state.clockMinutes);
}

// Project only the data the simulation needs. No save reads, mutations,
// introductions, quest advancement or relocation of off-map characters.
export function sandboxDaySource(state) {
    const {day,clockMinutes:minute,currentLocationId:playerId,worldOverrides} = state;
    const companions = [...new Set(state.companions.map(c => c.idolId))];
    const intents = timetable(state);
    const people = Object.values(world(state)).map(({idolId:id,name,locationId,activity,source}) => {
        if (source==='l2_stay') {
            const stay = worldOverrides.stays[id];
            // A pin can predate the current clock. Give it a fresh grace
            // period on handoff, without stranding the visitor all day.
            const seen = stay.pinned ? minute : stay.lastSeenAt;
            intents.push({
                id:`stay-${day}-${id}`, kind:'visit', people:[id], locationId,
                start:minute, end:Math.min(dayEnd,seen+stay.leaveAfterMins+1),
                label:activity, priority:stay.pinned ? 85 : 50,
            });
        }
        return {id,name,locationId,activity};
    });
    for (const item of worldOverrides.schedules) {
        if (item.untilMinutes<=minute) continue;
        const lesson = ['course','lesson','practice','training'].includes(item.source);
        intents.push({
            id:item.id, kind:lesson ? 'practice' : 'appointment', people:[item.idolId],
            locationId:item.locationId, start:item.fromMinutes, end:item.untilMinutes,
            label:item.activity, priority:lesson ? 90 : 80,
        });
    }
    return {day,minute,playerId,companions,people,relations:structuredClone(state.relations),intents};
}

function minutes(value) {
    if (Number.isInteger(value)) return value;
    const time = /^(\d{1,2})[:：]([0-5]\d)$/.exec(String(value).trim());
    return time ? Number(time[1])*60+Number(time[2]) : NaN;
}

export function dailyStoryIntents(stories,day) {
    const intents = [];
    if (!Array.isArray(stories)) return intents;
    for (const [index,story] of stories.entries()) {
        if (!Array.isArray(story?.idols)) continue;
        const people = [...new Set(story.idols.map(name =>
            canonicalFreeIdolId(name) || canonicalFreeIdolId(canonicalStoryIdol(name))).filter(Boolean))];
        const locationId = canonicalSandboxLocationId(story.locationId);
        const start = minutes(story.start), end = minutes(story.end);
        const label = String(story.premise || story.brief || '').trim();
        if (people.length<2 || !locations.has(locationId) || !label || !(0<=start && start<end && end<=dayEnd)) continue;
        intents.push({id:`story-${day}-${index}`,kind:'meet',people,locationId,start,end,label,priority:40});
    }
    return intents;
}
