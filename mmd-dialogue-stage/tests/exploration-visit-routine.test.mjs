import assert from 'node:assert/strict';
import test from 'node:test';
import {classroomSpots, createVisitRoutine} from '../exploration-visit-routine.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const seat={x:-1.034,z:-1.777,yaw:-Math.PI+.05};
const front={x:-1.0545,z:-2.1865};
const open={clear:()=>true};
function room(space=open) {
    const player={x:-2.78,z:-4.5,y:1.51};
    const k={x:-1.967,z:-3.41,mode:'idle',yaw:-2.5};
    const m={x:-2.8,z:-3.2,mode:'idle',yaw:3};
    const routine=createVisitRoutine({walk:space,space,player,k,m,seat,
        standDuration:1.38,lookDuration:1.10,random:()=>.3});
    function wait(seconds,until) {
        for (let i=0;i<seconds*20;i++) {
            const aside=routine.tick(.05);
            if (until?.(aside)) return aside;
        }
        assert.ok(!until,'condition timed out with '+k.mode+' / '+m.mode);
    }
    return {routine,k,m,player,wait};
}

test('walk back, align, sit, read, stand and choose a non-chair interest point', () => {
    const {routine,k,wait}=room();
    routine.begin(false);
    for (const mode of ['walk','sitDown','takePhone','phone','look','stand','walk']) {
        wait(20,()=>k.mode===mode);
        if (mode==='sitDown') {
            assert.ok(distance(k,front)<.01);
            assert.equal(k.yaw,seat.yaw);
            assert.ok(routine.blocksPlayer(front));
        }
        if (mode==='phone') {
            assert.ok(distance(k,seat)<.001);
            assert.equal(k.lookAt,null);
        }
    }
    wait(12,()=>classroomSpots.some(s=>distance(k,s)<.01 && k.lookAt===s.look));
    assert.equal(routine.blocksPlayer(front),false);
});

test('a player approaching the phone gets one glance and can converse seated without teleporting', () => {
    const {routine,k,wait,player}=room({clear:(x,z)=>Math.hypot(x-seat.x,z-seat.z)>.3});
    Object.assign(k,seat,{mode:'sit'});
    routine.begin(false);
    wait(5,()=>k.mode==='phone');
    Object.assign(player,{x:-1.12,z:-3.27});
    wait(.1);
    assert.equal(k.lookAt,player);
    wait(3);
    assert.equal(k.lookAt,null);
    assert.equal(routine.audience(),'fktn');
    assert.match(routine.activity('fktn'),/看手机/);
    routine.engage('fktn');
    assert.equal(k.mode,'look');
    wait(20);
    assert.equal(k.mode,'sit');
    assert.equal(distance(k,seat),0);
    routine.begin(false);
    wait(4,()=>k.mode==='phone');
});

test('a player can stop a walk and the old route cannot resume while talking', () => {
    const {routine,k,wait}=room();
    routine.begin(false);
    wait(5,()=>k.mode==='walk');
    assert.equal(routine.audience(),'fktn');
    const before={...k};
    routine.engage('fktn');
    wait(30);
    assert.equal(k.mode,'idle');
    assert.equal(k.speed,0);
    assert.equal(distance(k,before),0);
});

test('a player blocking the chair during the approach makes Kotone yield and choose elsewhere', () => {
    const {routine,k,wait,player}=room();
    routine.begin(false);
    wait(5,()=>k.mode==='walk');
    Object.assign(player,front);
    wait(16,()=>{
        assert.ok(distance(player,k)>=.7);
        assert.notEqual(k.mode,'sitDown');
        return classroomSpots.some(s=>k.lookAt===s.look);
    });
});

test('nearby actors exchange lines without opening dialogue. Joining interrupts their activity', () => {
    const {routine,k,m,wait}=room();
    routine.begin(true);
    const first=wait(4,line=>!!line);
    assert.equal(first.id,'fktn');
    assert.match(routine.activity('both'),/练习前/);
    assert.doesNotMatch(routine.activity('both'),/慢慢呼吸/);
    assert.equal(k.lookAt.x,m.x);
    assert.equal(m.lookAt.z,k.z);
    const second=wait(5,line=>line?.id==='hmsz');
    assert.notEqual(first.text,second.text);
    assert.match(routine.activity('both'),/慢慢呼吸/);
    assert.equal(routine.audience(),'both');
    routine.engage('both');
    assert.equal(routine.active(m),false);
    assert.equal(routine.active(k),false);
    assert.equal(routine.tick(.05),undefined);
});

test('a desk separates the two speakers; talking to Misuzu lets Kotone keep moving', () => {
    const {routine,k,m,player,wait}=room({clear:x=>Math.abs(x)>.2});
    Object.assign(k,{x:-.72,z:-2.3});
    Object.assign(m,{x:.72,z:-2.3});
    Object.assign(player,{x:.58,z:-3.45});
    routine.begin(true);
    assert.equal(routine.audience(),'hmsz');
    routine.engage('hmsz');
    const before={...m};
    wait(10,()=>k.mode==='phone');
    assert.doesNotMatch(routine.activity('hmsz'),/手机/);
    assert.equal(distance(m,before),0);
    assert.equal(routine.active(m),false);
    routine.reset();
    assert.equal(routine.active(k),false);
    assert.equal(routine.blocksPlayer(seat),false);
});

test('separated actors can meet and continue their own visits without overlapping', () => {
    const {routine,k,m,player,wait}=room();
    Object.assign(m,{x:.55,z:-2.35});
    routine.begin(true);
    const line=wait(10,line=>!!line);
    assert.equal(line.id,'fktn');
    assert.ok(distance(m,k)<1.7);
    const seen=new Set();
    for (let i=0;i<3200;i++) {
        routine.tick(.05);
        assert.ok(distance(m,k)>.7);
        for (const p of [k,m]) {
            assert.ok(distance(p,player)>.7);
            const s=classroomSpots.find(s=>p.lookAt===s.look);
            if (s) seen.add(s.id);
        }
    }
    assert.ok(seen.size>=2);
});
