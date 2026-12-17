import { travelMinutesBetween } from '../sandbox-free-core.js?v=20261213-debut-v2';
import { createInitialRelations, getRelation } from '../sandbox-free-relations.js?v=20261208-free-relations-v2';
import { planTransit, transitAt } from './transit.js';
import { getExplorePlace } from './places.js';

export const closing = 23*60+45;
const finished = new Set(['done','missed','cancelled','interrupted','declined']);
const isLive = task => !finished.has(task.status);
const isPair = task => task.people.length>1;
const at = (person,where) => !person.trip && person.locationId===where;
const companionPriority = 75;
const find = (world,id) => world.people.find(p=>p.id===id);

function note(world,text) {
    world.log.push({minute:world.minute,text});
    if (world.log.length>40) world.log.shift();
    return text;
}

function add(world,intent) {
    const people = [...new Set(intent.people)];
    if (!people.length || people.some(id=>!find(world,id)) || !intent.locationId ||
        !Number.isInteger(intent.start) || !Number.isInteger(intent.end) || intent.start>=intent.end ||
        world.intents.some(item=>item.id===intent.id)) return;
    world.intents.push({...intent,people,status:'planned'});
}

export function createSchoolDay(source) {
    const world = {
        day:source.day, minute:source.minute, playerId:source.playerId,
        people:source.people.map(({id,name,locationId,activity})=>({
            id,name,locationId,activity,mode:'idle',trip:null,partnerId:'',
        })),
        source:source.source || 'demo', companions:[...new Set(source.companions || [])],
        relations:source.relations || createInitialRelations(),
        intents:[], log:[], nextSocial:source.nextSocial ?? source.minute+12,
        serial:0, paused:false, lastSeen:{}, produced:source.produced || [],
    };
    for (const intent of source.intents || []) add(world,intent);
    resolveMinute(world);
    return world;
}

// An actor in transit has a last confirmed place, but cannot be found there,
// at an intermediate stop, or at the destination until their ETA.
function travel(p,destination,minute) {
    if (p.trip?.toId===destination) return;
    if (p.trip && p.locationId===destination) return turnBack(p,minute);
    if (p.trip) {
        const leg = transitAt(p.trip.plan,minute-p.trip.start);
        if (leg) p.locationId = leg.progress>=.5 ? leg.toId : leg.fromId;
        p.trip=null;
    }
    if (p.locationId===destination) return;
    const plan = planTransit(p.locationId,destination);
    // Unmapped classrooms remain in the old timetable and use its travel cost.
    const cost = plan?.minutes ?? travelMinutesBetween(p.locationId,destination);
    if (cost) p.trip={fromId:p.locationId,toId:destination,plan,start:minute,arrival:minute+cost};
    else p.locationId=destination;
}

function turnBack(p,now) {
    const trip=p.trip;
    if (!trip || trip.returning) return;
    const elapsed=now-trip.start;
    if (!elapsed) { p.trip=null; return; }
    const plan=trip.plan && {
        minutes:elapsed,
        stops:trip.plan.stops.filter(s=>s.offset<elapsed)
            .map(s=>({...s,offset:elapsed-s.offset})).reverse(),
    };
    if (plan) plan.stops.unshift({locationId:transitAt(trip.plan,elapsed).toId,offset:0});
    p.trip={fromId:trip.toId,toId:p.locationId,plan,start:now,arrival:now+elapsed,returning:true};
}

function names(world,task) {
    return task.people.map(id=>find(world,id).name).join('、');
}
function mark(world,task,status) {
    if (task.status===status) return;
    task.status=status;
    if (task.kind==='schedule') return;
    const group=names(world,task);
    if (status==='waiting') note(world,group+' 的约定还有人没到');
    if (status==='active') note(world,group+' · '+task.label);
    if (status==='missed') note(world,group+' 没能赶上「'+task.label+'」');
    if (status==='interrupted') note(world,group+' 因其他安排提前结束了「'+task.label+'」');
    if (status==='done') note(world,group+' 结束了「'+task.label+'」');
}

// Local invitations share exactly the same slots as planned meetings. The
// recipient waits where she is. On a successful meeting they can go together.
function inviteFriend(world) {
    world.nextSocial=world.minute+35;
    const available = world.people.filter(p=>!p.trip && getExplorePlace(p.locationId) && p.mode==='idle'
        && !(p.socialUntil>world.minute));
    const choices=[];
    for (const [index,a] of available.entries()) for (const b of available.slice(index+1)) {
        const relation=getRelation(world,a.id,b.id);
        if (!(relation?.affinity>=55)) continue;
        // Favour close friends who haven't just had an outing. No random
        // draws on reloading or rendering an unobserved area.
        const score=relation.affinity + (a.locationId===b.locationId?0:12);
        choices.push({a,b,score});
    }
    const pair=choices.sort((l,r)=>r.score-l.score)[0];
    if (!pair) return;
    const {a,b}=pair;
    const id='social-'+world.day+'-'+world.minute;
    const to=b.locationId;
    const arrival=world.minute+travelMinutesBetween(a.locationId,to);
    if (arrival+10>closing) return;
    add(world,{id,people:[a.id,b.id],kind:'meet',locationId:to,
        label:'相约见面',start:world.minute,end:arrival+8,priority:40,wait:15});
    const next=['courtyard','inner_garden','hall_exterior','school_ground']
        .find(place=>place!==to && place!==a.locationId);
    add(world,{id:id+'-walk',people:[a.id,b.id],kind:'together',locationId:next,
        label:'结伴散步',start:arrival+8,end:Math.min(closing,arrival+30),priority:35,after:id});
    a.socialUntil=b.socialUntil=world.minute+110;
    note(world,a.name+' 主动约了'+b.name+'，准备去找她');
}

// Only an actual close encounter supplies a lead. An off-screen character
// cannot read the producer's live position out of the camera state.
export function rememberProducer(world,ids) {
    for (const id of world.produced || []) {
        if (ids.includes(id) && at(find(world,id),world.playerId)) {
            world.lastSeen[id]={minute:world.minute,locationId:world.playerId};
        }
    }
}

function lookForProducer(world) {
    for (const id of world.produced || []) {
        const p=find(world,id), lead=world.lastSeen?.[id];
        if (!p || !lead || world.minute-lead.minute<45 || p.mode!=='idle' || p.trip ||
            world.minute>closing-20 || !getExplorePlace(p.locationId)) continue;
        if (world.intents.some(t=>t.kind==='seekPlayer' && t.people.includes(id)
            && (t.start>=lead.minute || world.minute-t.start<120))) continue;
        add(world,{id:'seek-'+id+'-'+world.minute,kind:'seekPlayer',priority:55,people:[id],
            start:world.minute,end:world.minute+20,label:'回上次见面的地方寻找制作人',locationId:lead.locationId});
        note(world,p.name+' 想见制作人，打算回上次见面的地方看看');
    }
}

function resolveMinute(world) {
    const now=world.minute;
    for (const p of world.people) {
        if (p.trip && p.trip.arrival<=now) {
            p.locationId=p.trip.toId;
            p.trip=null;
        }
    }
    lookForProducer(world);
    const due=[];
    for (const t of world.intents) {
        if (!isLive(t)) continue;
        if (t.status==='active' && (t.kind==='invitation' || t.kind==='seekPlayer') && world.playerId!==t.locationId) {
            mark(world,t,'done');
        } else if (now>=t.end || (t.status!=='active' && t.wait && now>=t.start+t.wait)) {
            mark(world,t,t.status==='active'?'done':'missed');
        } else if (now>=t.start) {
            if (t.after && world.intents.find(q=>q.id===t.after)?.status!=='done') mark(world,t,'cancelled');
            else due.push(t);
        }
    }
    if (now>=world.nextSocial && now<closing) {
        const previous=world.intents.length;
        inviteFriend(world);
        for (const task of world.intents.slice(previous)) if (now>=task.start) due.push(task);
    }
    // Stable tie break: a later override wins, like the free sandbox's L2
    // appointment list. Only one owner gets to move each person per minute.
    const owners=new Map();
    for (const task of due.reverse().sort((a,b)=>b.priority-a.priority)) {
        if (task.status==='active' && task.kind!=='schedule' && task.people.some(id=>owners.has(id)
            || world.companions.includes(id) && task.priority<=companionPriority)) {
            mark(world,task,'interrupted');
            continue;
        }
        for (const id of task.people) {
            if (owners.has(id)) continue;
            if (world.companions.includes(id)) {
                if (task.priority<=companionPriority) continue;
                world.companions=world.companions.filter(key=>key!==id);
                note(world,find(world,id).name+' 先去赴约，结束了同行');
            }
            owners.set(id,task);
        }
    }
    for (const p of world.people) {
        const task=owners.get(p.id);
        const following=world.companions.includes(p.id);
        p.partnerId=task?.people.find(id=>id!==p.id) || '';
        p.intentId=task?.id || '';
        if (following) {
            p.locationId=world.playerId;
            p.trip=null;
            p.mode='companion';
            p.activity='和制作人同行';
            continue;
        }
        if (task) travel(p,task.locationId,now);
        else if (p.trip) turnBack(p,now);
        p.mode=p.trip ? 'traveling' : 'idle';
        p.activity=p.trip ? '赶路中' : '';
    }
    for (const task of due) {
        if (!isLive(task)) continue;
        const participants=task.people.map(id=>find(world,id));
        const present=participants.filter(p=>owners.get(p.id)===task && at(p,task.locationId));
        const playerEvent=task.kind==='seekPlayer' || task.kind==='invitation';
        const ready=present.length===participants.length && (!playerEvent || world.playerId===task.locationId);
        if (ready) mark(world,task,'active');
        else if (present.length) mark(world,task,'waiting');
        else if (participants.some(p=>owners.get(p.id)===task)) mark(world,task,'traveling');
        else task.status='blocked';
        for (const p of present) {
            if (!ready) {
                p.mode='waiting';
                p.activity=playerEvent ? '等制作人' : '等'+find(world,p.partnerId)?.name;
            } else {
                p.mode=playerEvent ? 'seekPlayer' : isPair(task)
                    ? (task.kind==='together' ? 'together' : 'meet')
                    : task.kind==='practice' ? 'practice' : task.kind==='schedule' ? 'idle' : 'appointment';
                p.activity=playerEvent ? '来找制作人' : task.label;
            }
        }
    }
}

// Deliberately step over each crossed minute: jumping forward by a lesson
// and playing the same 45 minutes normally have identical outcomes.
export function advanceSchool(world,minutes) {
    if (!Number.isFinite(minutes)) return;
    const end=Math.min(closing,world.minute+Math.floor(minutes));
    while (world.minute<end) {
        world.minute++;
        resolveMinute(world);
    }
    if (world.minute===closing) world.paused=true;
}

export function enterPlace(world,locationId,charge=false) {
    if (!getExplorePlace(locationId) || locationId===world.playerId) return;
    if (charge) {
        const cost=travelMinutesBetween(world.playerId,locationId);
        // The producer is absent from both endpoints while travelling.
        world.playerId='';
        advanceSchool(world,cost);
    }
    world.playerId=locationId;
    resolveMinute(world);
}

export function schoolAction(world,action,id) {
    const person=find(world,id);
    if (!person) return;
    const {name}=person;
    const invitation=world.intents.find(t=>isLive(t) && t.kind==='invitation' && t.people.includes(id));
    let message;
    if (action==='cancel' && invitation) {
        mark(world,invitation,'cancelled');
        message='已取消和'+name+'的约定';
    } else if (action==='dismiss' && world.companions.includes(id)) {
        world.companions=world.companions.filter(key=>key!==id);
        message='和'+name+'结束同行';
    } else if (action==='invite' || action==='follow') {
        if (world.companions.includes(id)) return name+'已经在同行了';
        if (action==='invite' && invitation) return '已经约过'+name+'了';
        if (action==='follow' && !at(person,world.playerId)) return '等'+name+'到了再邀请同行吧';
        if (action==='follow' && world.companions.length>=2) return '最多同时和两人同行';
        const eta=world.minute+travelMinutesBetween(person.locationId,world.playerId);
        if (eta>=closing) return note(world,'太晚了，明天再约吧');
        const busy=world.intents.find(t=>isLive(t) && t!==invitation && t.people.includes(id)
            && t.priority>companionPriority && t.start<=eta+3 && t.end>world.minute);
        if (busy) return note(world,name+'已有安排，暂时不能参加「'+busy.label+'」以外的活动');
        if (action==='follow') {
            if (invitation) mark(world,invitation,'done');
            world.companions.push(id);
            message=name+'加入同行';
        } else {
            add(world,{id:'invite-'+world.day+'-'+(++world.serial),people:[id],kind:'invitation',
                locationId:world.playerId,label:'和制作人碰面',start:world.minute,
                end:Math.min(closing,eta+20),priority:80});
            message='已约'+name+'来这里，预计'+(eta-world.minute)+'分钟后到';
        }
    } else return;
    note(world,message);
    resolveMinute(world);
    return message;
}

// Reading the projection never advances the clock or writes a save.
export function residentsHere(world,sceneId) {
    const rows=[];
    for (const person of world.people) {
        const place=getExplorePlace(person.locationId);
        if (!person.trip && place && place.sceneId===sceneId) {
            const {id,mode,activity,partnerId}=person;
            rows.push({id,mode,activity,partnerId,zone:place.zone});
        }
    }
    return rows;
}
