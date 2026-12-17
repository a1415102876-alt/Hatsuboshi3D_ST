import assert from 'node:assert/strict';
import test from 'node:test';
import { dialogueGaze, gazePoint, idleYaw, wrapAngle } from '../exploration-visit-gaze.js';

const player = {x:0,y:1.51,z:1.4};
const other = {x:1.4,z:0};
const bothLookAtPlayer = {fktn:'player',hmsz:'player'};
const exchange = {fktn:'hmsz',hmsz:'fktn'};
const say = (id,to) => ({phase:'line',together:true,line:{id,to}});

test('direct replies keep eye contact when the speaker changes or pauses', () => {
    let gaze = dialogueGaze(null,{phase:'entering'});
    gaze = dialogueGaze(gaze,say('hmsz','player'));
    assert.deepEqual(gaze,{fktn:'hmsz',hmsz:'player'});
    gaze = dialogueGaze(gaze,say('fktn','hmsz'));
    assert.deepEqual(gaze,exchange);
    gaze = dialogueGaze(gaze,say('hmsz','fktn'));
    assert.deepEqual(gaze,exchange);
    for (const event of [say('narrator'),{phase:'choice'},{phase:'waiting'}]) {
        gaze = dialogueGaze(gaze,{...event,together:true});
        assert.deepEqual(gaze,exchange);
    }
    assert.deepEqual(dialogueGaze(gaze,{phase:'waiting',pendingText:'嗯',together:true}),bothLookAtPlayer);
    assert.deepEqual(dialogueGaze(gaze,{phase:'greeting'}),bothLookAtPlayer);
});

test('bystanders need not turn on every line, a group address includes both listeners', () => {
    const gaze = dialogueGaze(bothLookAtPlayer,say('fktn','player'));
    assert.deepEqual(dialogueGaze(gaze,say('hmsz','player')),bothLookAtPlayer);
    assert.deepEqual(dialogueGaze(gaze,say('hmsz','all')),{fktn:'hmsz',hmsz:'all'});
    const actor = {x:0,z:0};
    const point = gazePoint('all',actor,player,{x:3,z:0});
    assert.ok(Math.abs(point.x-point.z)<1e-6);
    assert.equal(gazePoint('fktn',actor,player,null),player);
    assert.equal(gazePoint('all',actor,player,{x:0,z:-1}),player);
    assert.equal(gazePoint('fktn',actor,player,{...other,mode:'sit'}).y,1);
});

test('body orientation is stable within a conversational triangle and turns are bounded', () => {
    const actor = {x:0,z:0,yaw:Math.PI/6};
    const partner = {x:Math.sin(Math.PI/3),z:.5};
    for (const to of ['player','hmsz','all']) {
        actor.lookAt = gazePoint(to,actor,player,partner);
        assert.ok(Math.abs(idleYaw(actor,player,partner,1/30)-actor.yaw)<1e-6);
    }
    actor.lookAt = {x:0,z:-1};
    assert.ok(Math.abs(idleYaw(actor,player,null,1/30)-actor.yaw)<=1.9/30+1e-6);
    assert.ok(Math.abs(wrapAngle(-Math.PI*2+.01)-.01)<1e-6);
});
