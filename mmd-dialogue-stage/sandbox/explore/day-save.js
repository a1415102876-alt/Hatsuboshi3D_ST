// The preview owns these two keys only. Never fall back to the free
// sandbox save or to a global storage object if storage is unavailable.
const key = source => source==='demo' || source==='sandbox' ? 'hatsuExploreDayV1:'+source : null;
const text = value => typeof value==='string';
const id = value => text(value) && value.trim().length>0;
const integer = value => Number.isSafeInteger(value) && value>=0;
const record = value => value && typeof value==='object' && !Array.isArray(value);
const optional = (value,valid) => value===undefined || valid(value);
const defined = fields => Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined));
const status = new Set(['planned','traveling','waiting','active','blocked','done','missed','cancelled','interrupted','declined']);

function check(valid) {
    if (!valid) throw new TypeError('Invalid exploration day');
}

function ids(list) {
    check(Array.isArray(list) && list.every(id) && new Set(list).size===list.length);
    return [...list];
}

function dictionary(value,copy) {
    check(record(value));
    return Object.fromEntries(Object.entries(value).map(([name,item])=>{
        check(record(item));
        return [name,copy(item)];
    }));
}

function relation({idA,idB,affinity,tension,tag,history}) {
    check(optional(idA,id) && optional(idB,id) && optional(affinity,Number.isFinite) &&
        optional(tension,Number.isFinite) && optional(tag,text) &&
        optional(history,list=>Array.isArray(list) && list.every(text)));
    return defined({idA,idB,affinity,tension,tag,history:history && [...history]});
}

function journey(trip) {
    if (trip===null) return null;
    const {fromId,toId,plan,start,arrival,returning} = trip;
    check(optional(fromId,id) && id(toId) && integer(start) && integer(arrival) && arrival>start &&
        optional(returning,value=>typeof value==='boolean'));
    const copy = defined({fromId,toId,start,arrival,returning,plan:null});
    if (plan===null) return copy; // timetable location outside the connected map
    const {minutes,stops} = plan;
    check(minutes===arrival-start && Array.isArray(stops) && stops.length>=2 &&
        stops[0].offset===0 && stops.at(-1).offset===minutes && stops.at(-1).locationId===toId);
    copy.plan = {minutes,stops:stops.map(({locationId,offset},i)=>{
        check(id(locationId) && integer(offset) && (!i || offset>stops[i-1].offset));
        return {locationId,offset};
    })};
    return copy;
}

// Copy only the simulation fields in both directions. Rendering objects,
// credentials and the host's session must never become part of the JSON.
function snapshot(world,source) {
    const {day,minute,playerId,people,companions,relations,intents,log,nextSocial,serial,paused,produced,lastSeen} = world;
    check(world.source===source && integer(day) && day>0 && integer(minute) && minute<1440 &&
        id(playerId) && Array.isArray(people) && Array.isArray(intents) && Array.isArray(log) &&
        integer(nextSocial) && integer(serial) && typeof paused==='boolean');
    const roster = new Set(ids(people.map(p=>p.id)));
    const members = list => {
        const result = ids(list);
        check(result.every(person=>roster.has(person)));
        return result;
    };
    const tasks = new Set(ids(intents.map(t=>t.id)));
    const copy = {
        day,minute,playerId,source,nextSocial,serial,paused,
        companions:members(companions),
        relations:dictionary(relations,relation),
        people:people.map(({id:person,name,locationId,activity,mode,trip,partnerId,intentId,socialUntil})=>{
            check(text(name) && id(locationId) && text(activity) && id(mode) &&
                (partnerId==='' || roster.has(partnerId)) && (intentId==='' || tasks.has(intentId)) &&
                optional(socialUntil,integer));
            return defined({id:person,name,locationId,activity,mode,trip:journey(trip),partnerId,intentId,socialUntil});
        }),
        intents:intents.map(t=>{
            const {id:task,kind,locationId,label,start,end,priority,wait,after} = t;
            const people = members(t.people);
            check(people.length && id(kind) && id(locationId) && text(label) && integer(start) && integer(end) &&
                start<end && Number.isFinite(priority) && status.has(t.status) &&
                optional(wait,integer) && optional(after,id));
            return defined({id:task,kind,locationId,label,start,end,priority,wait,after,people,status:t.status});
        }),
        log:log.map(({minute,text:message})=>{
            check(integer(minute) && text(message));
            return {minute,text:message};
        }),
    };
    if (produced!==undefined) copy.produced = ids(produced);
    if (lastSeen!==undefined) copy.lastSeen = dictionary(lastSeen,({minute,locationId})=>{
        check(integer(minute) && id(locationId));
        return {minute,locationId};
    });
    return copy;
}

export function readSchoolDay(storage,source) {
    try {
        const name = key(source);
        if (!name) return null;
        const data = storage.getItem(name);
        if (!data) return null;
        return snapshot(JSON.parse(data),source);
    } catch {
        return null;
    }
}

export function saveSchoolDay(storage,world) {
    try {
        const name = key(world.source);
        if (!name) return false;
        const data = JSON.stringify(snapshot(world,world.source));
        storage.setItem(name,data);
        return true;
    } catch {
        return false;
    }
}
