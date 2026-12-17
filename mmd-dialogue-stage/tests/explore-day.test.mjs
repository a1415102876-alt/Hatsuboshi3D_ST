import assert from 'node:assert/strict';
import test from 'node:test';
import {
    advanceSchool, closing, createSchoolDay, enterPlace, residentsHere, schoolAction,
} from '../sandbox/explore/day.js';
import { getExplorePlace } from '../sandbox/explore/places.js';
import { sandboxDaySource } from '../sandbox/explore/sources.js';
import { createFreeSandboxState, normalizeFreeSandboxState, travelMinutesBetween } from '../sandbox/sandbox-free-core.js';

const cast = [['hski','咲季'],['ttmr','手毬'],['fktn','琴音']];
function day(locations,intents=[],options={}) {
    const people = locations.map((locationId,i)=>({id:cast[i][0],name:cast[i][1],locationId}));
    return createSchoolDay({day:1,minute:480,playerId:'courtyard',nextSocial:9999,people,intents,...options});
}

const dance = getExplorePlace('dance_room').sceneId;
const lesson = {id:'lesson',kind:'practice',people:['hski'],locationId:'dance_room',
    start:481,end:515,priority:90,label:'舞蹈课'};
const meeting = {id:'meeting',kind:'meet',people:['hski','ttmr'],locationId:'courtyard',
    start:480,end:500,priority:40,label:'见面',wait:8};
const status = (world,id) => world.intents.find(t=>t.id===id).status;

test('a traveller appears exactly once before departure and after arrival, nowhere between',()=>{
    const world = day(['toschool'],[lesson]);
    const duration = travelMinutesBetween('toschool','dance_room');
    assert.equal(residentsHere(world,'campus')[0].zone,'toschool');
    for (let i=0; i<duration; i++) {
        advanceSchool(world,1);
        assert.deepEqual(residentsHere(world,'campus'),[]);
        assert.deepEqual(residentsHere(world,dance),[]);
        assert.equal(world.people[0].mode,'traveling');
    }
    advanceSchool(world,1);
    assert.deepEqual(residentsHere(world,'campus'),[]);
    assert.deepEqual(residentsHere(world,dance).map(p=>[p.id,p.mode]),[['hski','practice']]);
});

test('an autonomous meeting leads to a shared walk and survives a mid-trip JSON restore or a 45-minute skip',()=>{
    const start = () => day(['toschool','courtyard'],[],{nextSocial:482});
    const world = start();
    advanceSchool(world,4);
    assert.deepEqual(world.people.map(p=>p.mode),['traveling','waiting']);
    const restored = JSON.parse(JSON.stringify(world));
    advanceSchool(world,3);
    assert.deepEqual(world.people.map(p=>p.mode),['meet','meet']);
    const [meet,walk] = world.intents;
    assert.equal(walk.after,meet.id);
    advanceSchool(world,meet.end-world.minute);
    assert.equal(meet.status,'done');
    assert.ok(world.people.every(p=>p.trip?.toId===walk.locationId));
    advanceSchool(world,world.people[0].trip.arrival-world.minute);
    assert.deepEqual(world.people.map(p=>[p.mode,p.partnerId]),[['together','ttmr'],['together','hski']]);
    advanceSchool(world,525-world.minute);
    assert.equal(walk.status,'done');
    const stepped = start(), skipped = start();
    for (let i=0; i<45; i++) advanceSchool(stepped,1);
    advanceSchool(skipped,45);
    advanceSchool(restored,41);
    for (const result of [skipped,stepped,restored]) assert.deepEqual(result,world);
});

test('a lesson interrupts an active meeting and cancels its dependent outing',()=>{
    const walk = {...meeting,id:'walk',kind:'together',locationId:'inner_garden',after:'meeting',start:500,end:530};
    const world = day(['courtyard','courtyard'],[lesson,meeting,walk]);
    assert.equal(status(world,'meeting'),'active');
    advanceSchool(world,1);
    assert.equal(status(world,'meeting'),'interrupted');
    assert.equal(world.people[0].trip.toId,'dance_room');
    assert.equal(world.people[1].mode,'idle');
    advanceSchool(world,19);
    assert.equal(status(world,'walk'),'cancelled');
    assert.equal(world.people[0].mode,'practice');
});

test('a waiting partner either meets the late arrival or leaves when the wait expires',()=>{
    const busy = {...lesson,locationId:'courtyard',start:480};
    const onTime = day(['courtyard','courtyard'],[meeting,{...busy,end:485}]);
    assert.equal(onTime.people[1].mode,'waiting');
    advanceSchool(onTime,8);
    assert.equal(status(onTime,'meeting'),'active');
    const late = day(['courtyard','courtyard'],[meeting,busy]);
    assert.equal(late.people[1].mode,'waiting');
    advanceSchool(late,8);
    assert.equal(status(late,'meeting'),'missed');
    assert.equal(late.people[1].mode,'idle');
    assert.equal(late.people[0].mode,'practice');
});

test('a mid-trip cancellation returns the invitee to the origin in the elapsed travel time',()=>{
    const world = day(['toschool'],[],{playerId:'dance_room'});
    schoolAction(world,'invite','hski');
    schoolAction(world,'invite','hski');
    assert.equal(world.intents.length,1);
    advanceSchool(world,5);
    schoolAction(world,'cancel','hski');
    assert.equal(world.intents[0].status,'cancelled');
    advanceSchool(world,4);
    assert.deepEqual(residentsHere(world,'campus'),[]);
    assert.deepEqual(residentsHere(world,dance),[]);
    advanceSchool(world,1);
    assert.equal(residentsHere(world,'campus')[0].zone,'toschool');
    assert.equal(world.people[0].mode,'idle');
});

test('resuming the L1 schedule after cancellation retraces the elapsed trip without snapping to a stop',()=>{
    const routine = {id:'routine',kind:'schedule',people:['hski'],locationId:'toschool',
        start:360,end:720,priority:10,label:'在校门口等人'};
    for (const elapsed of [1,8]) {
        const world = day(['toschool'],[routine],{playerId:'dance_room'});
        schoolAction(world,'invite','hski');
        advanceSchool(world,elapsed);
        schoolAction(world,'cancel','hski');
        advanceSchool(world,elapsed-1);
        assert.deepEqual(residentsHere(world,'campus'),[]);
        assert.deepEqual(residentsHere(world,dance),[]);
        advanceSchool(world,1);
        assert.equal(residentsHere(world,'campus')[0].zone,'toschool');
        assert.equal(status(world,'routine'),'active');
    }
});

test('travel time charged to the player cannot count as a meeting at the departure point',()=>{
    const world = day(['toschool'],[],{playerId:'dance_room'});
    schoolAction(world,'invite','hski');
    advanceSchool(world,8);
    enterPlace(world,'courtyard',true);
    assert.equal(world.minute,488+travelMinutesBetween('dance_room','courtyard'));
    assert.equal(world.intents[0].status,'waiting');
    assert.equal(residentsHere(world,dance)[0].mode,'waiting');
    enterPlace(world,'dance_room',true);
    assert.equal(world.intents[0].status,'active');
    assert.equal(world.people[0].mode,'seekPlayer');
});

test('an invitation ends once the player leaves after meeting the invitee',()=>{
    const world = day(['toschool']);
    schoolAction(world,'invite','hski');
    advanceSchool(world,5);
    assert.equal(world.people[0].mode,'seekPlayer');
    enterPlace(world,'inner_garden');
    assert.equal(world.intents[0].status,'done');
    assert.equal(world.people[0].mode,'idle');
});

test('an invitee waits for an absent player only until the appointment expires',()=>{
    const world = day(['toschool']);
    schoolAction(world,'invite','hski');
    enterPlace(world,'inner_garden');
    advanceSchool(world,5);
    assert.equal(world.people[0].mode,'waiting');
    advanceSchool(world,world.intents[0].end-world.minute);
    assert.equal(world.intents[0].status,'missed');
    assert.equal(world.people[0].mode,'idle');
});

test('joining the player interrupts a meeting, companions travel once and dismissal leaves them in place',()=>{
    const world = day(['courtyard','courtyard','courtyard'],[meeting]);
    schoolAction(world,'follow','hski');
    assert.equal(status(world,'meeting'),'interrupted');
    assert.equal(world.people[1].mode,'idle');
    schoolAction(world,'follow','ttmr');
    schoolAction(world,'follow','fktn');
    assert.deepEqual(world.companions,['hski','ttmr']);
    enterPlace(world,'dance_room',true);
    enterPlace(world,'dance_room',true);
    assert.equal(world.minute,480+travelMinutesBetween('courtyard','dance_room'));
    assert.deepEqual(residentsHere(world,dance).map(p=>p.mode),['companion','companion']);
    schoolAction(world,'dismiss','hski');
    enterPlace(world,'toschool');
    assert.deepEqual(world.companions,['ttmr']);
    assert.deepEqual(residentsHere(world,dance).map(p=>p.id),['hski']);
});

test('an imminent lesson blocks invitations and a later one takes priority over following',()=>{
    const world = day(['courtyard'],[{...lesson,start:490}]);
    schoolAction(world,'follow','hski');
    assert.deepEqual(world.companions,['hski']);
    advanceSchool(world,10);
    assert.deepEqual(world.companions,[]);
    schoolAction(world,'invite','hski');
    assert.equal(world.intents.length,1);
    assert.equal(world.people[0].trip.toId,'dance_room');
});

test('a real free save keeps its companion, unconnected locations and clock independent of the simulation',()=>{
    const state = normalizeFreeSandboxState(createFreeSandboxState({startMode:'picked',initialIdolId:'hmsz'}));
    const original = structuredClone(state);
    const world = createSchoolDay({...sandboxDaySource(state),nextSocial:9999});
    assert.equal(world.people.length,Object.keys(state.roster).length);
    assert.equal(world.people.find(p=>p.id==='fktn').locationId,'idol_classroom');
    assert.deepEqual(residentsHere(world,undefined),[]);
    assert.ok(!residentsHere(world,'campus').some(p=>p.id==='fktn'));
    assert.equal(world.people.find(p=>p.id==='hmsz').mode,'companion');
    enterPlace(world,'school_library',true);
    assert.equal(world.playerId,state.currentLocationId);
    assert.equal(world.minute,state.clockMinutes);
    advanceSchool(world,24*60);
    assert.equal(world.minute,closing);
    assert.equal(world.paused,true);
    assert.deepEqual(state,original);
});
