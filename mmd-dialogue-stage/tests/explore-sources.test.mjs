import assert from 'node:assert/strict';
import test from 'node:test';
import { createFreeSandboxState, normalizeFreeSandboxState } from '../sandbox/sandbox-free-core.js';
import { sandboxDaySource, dailyStoryIntents } from '../sandbox/explore/sources.js';
import { resolveRealL1 } from '../sandbox/explore/world.js';

test('a free save projects a detached day, retaining companions and off-map timetable locations', () => {
    const state = createFreeSandboxState({startMode:'picked',initialIdolId:'hmsz'});
    const before = structuredClone(state);
    const source = sandboxDaySource(state);
    assert.deepEqual(JSON.parse(JSON.stringify(source)),source);
    assert.equal(source.day,state.day);
    assert.equal(source.minute,state.clockMinutes);
    assert.equal(source.playerId,'home_classroom');
    assert.deepEqual(source.companions,['hmsz']);
    assert.deepEqual(source.people.map(p=>p.id),Object.keys(state.roster));
    assert.equal(source.people.find(p=>p.id==='hmsz').locationId,source.playerId);
    assert.equal(source.people.find(p=>p.id==='fktn').locationId,'idol_classroom');
    assert.deepEqual(source.relations,state.relations);
    Object.values(source.relations)[0].history.push('test');
    assert.deepEqual(state,before);
});

test('current and remaining routine windows cover each actor once and agree with the free sandbox', () => {
    const state = createFreeSandboxState({startMode:'encounter'});
    state.clockMinutes = 725;
    const {intents} = sandboxDaySource(state);
    assert.equal(new Set(intents.map(i=>i.id)).size,intents.length);
    assert.ok(intents.every(i=>i.kind==='schedule' && i.priority===10 && i.end>725));
    for (const clockMinutes of [725,839,840,1079,1080,1425]) {
        const baseline = resolveRealL1({...state,clockMinutes});
        const active = intents.filter(i=>i.start<=clockMinutes && clockMinutes<i.end);
        assert.equal(active.length,Object.keys(baseline).length);
        for (const [id,spot] of Object.entries(baseline)) {
            const item = active.find(i=>i.people[0]===id);
            assert.equal(item.locationId,spot.locationId);
            assert.equal(item.label,spot.activity);
        }
    }
});

test('the current stay survives handoff and time-limited appointments do not replace the base schedule', () => {
    const raw = createFreeSandboxState({startMode:'encounter'});
    raw.clockMinutes = 610;
    raw.worldOverrides = {
        stays:{
            fktn:{locationId:'toschool',pinned:true,activity:'等人',lastSeenAt:480,leaveAfterMins:30},
            amao:{locationId:'hall_exterior',activity:'休息',lastSeenAt:600,leaveAfterMins:10},
        },
        schedules:[
            {id:'past',idolId:'shro',locationId:'courtyard',fromMinutes:500,untilMinutes:610},
            {id:'errand',idolId:'shro',locationId:'school_library',fromMinutes:600,untilMinutes:650,activity:'还书',source:'quest'},
            {id:'future',idolId:'ssmk',locationId:'dance_room',fromMinutes:675,untilMinutes:750,activity:'一起吃饭',source:'phone_invite'},
            {id:'course',idolId:'ssmk',locationId:'vocal_room',fromMinutes:800,untilMinutes:840,activity:'上课',source:'lesson'},
        ],
    };
    const {people,intents} = sandboxDaySource(normalizeFreeSandboxState(raw));
    assert.ok(!intents.some(i=>i.id==='past'));
    assert.deepEqual(intents.find(i=>i.id==='errand'),{
        id:'errand',kind:'appointment',people:['shro'],locationId:'school_library',start:600,end:650,label:'还书',priority:80,
    });
    assert.equal(intents.find(i=>i.id==='future').kind,'appointment');
    assert.equal(intents.find(i=>i.id==='course').kind,'practice');
    assert.equal(intents.find(i=>i.id==='course').priority,90);
    for (const id of ['fktn','amao','shro']) {
        const active = intents.filter(i=>i.people.includes(id) && i.start<=610 && i.end>610);
        assert.ok(active.some(i=>i.priority===10));
        const highest = active.sort((a,b)=>b.priority-a.priority)[0];
        assert.ok(highest.priority>10);
        assert.equal(highest.locationId,people.find(p=>p.id===id).locationId);
    }
});

test('the booked debut has exact backstage boundaries even outside the connected map', () => {
    const state = createFreeSandboxState({startMode:'encounter'});
    state.roster.hski.isProduced = true;
    state.roster.hski.debutPlan = {stage:'booked',theme:'hello',day:1,slot:'noon'};
    const waiting = sandboxDaySource(state).intents.find(i=>i.locationId==='hall_waiting');
    assert.equal(waiting.start,660);
    assert.equal(waiting.end,901);
    assert.equal(waiting.kind,'appointment');
    assert.deepEqual(waiting.people,['hski']);
});

test('daily stories accept names or IDs, clock strings or minutes, and reject invalid meetings', () => {
    const row = {idols:['花海咲季','千奈'],locationId:'dance_room',start:'10:00',end:'10:45',premise:'练习舞步'};
    const intents = dailyStoryIntents([
        row,
        {...row,idols:['hmsz','琴音','fktn','unknown'],start:720,end:750,locationId:'school_library',premise:'',brief:'还书'},
        {...row,idols:['hski','花海咲季','unknown']}, {...row,locationId:'not_a_place'},
        {...row,start:'10:61'}, {...row,start:800,end:770}, {...row,end:1500}, null,
    ],3);
    assert.deepEqual(intents,[
        {id:'story-3-0',kind:'meet',people:['hski','kcna'],locationId:'dance_room',start:600,end:645,label:'练习舞步',priority:40},
        {id:'story-3-1',kind:'meet',people:['hmsz','fktn'],locationId:'school_library',start:720,end:750,label:'还书',priority:40},
    ]);
});
