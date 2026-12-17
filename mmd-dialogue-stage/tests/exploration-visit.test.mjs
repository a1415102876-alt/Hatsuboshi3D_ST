import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT_CUE_IDS } from '../beat-cues.js';
import { visitCues } from '../exploration-visit-motion.js';
import { clock, createVisit, greeting, LAST_SEEN, START } from '../exploration-visit.js';

const kotone = text => ({ id:'fktn', text });
const misuzu = text => ({ id:'hmsz', text });

// Deliberately allow replies after cancellation, as with an already-buffered response.
function fixture({ location, live = true, affection = 100 } = {}) {
    const requests = [], frames = [], prepared = [];
    const chat = {
        generate(input) {
            return new Promise((resolve, reject) => requests.push({
                ...input,
                async succeed(...lines) { resolve({ lines, options:['继续'] }); },
                async fail() { reject(new Error('offline')); },
            }));
        },
    };
    const visit = createVisit({
        chat, location, live, affection,
        render: state => frames.push(structuredClone(state)),
        prepare: lines => prepared.push(lines),
    });
    visit.start();
    return { visit, requests, frames, prepared, get state() { return frames.at(-1); } };
}

test('courtyard is immediately explorable and approaching either idol never starts an AI request by itself', async () => {
    const f = fixture({location:'courtyard'});
    const {visit, requests} = f;
    visit.start();
    visit.arrived();
    assert.equal(f.frames.length, 1);
    assert.equal(f.state.location, 'courtyard');
    assert.equal(f.state.phase, 'explore');
    assert.equal(f.state.together, true);
    assert.equal(f.state.audience, 'both');
    assert.equal(f.state.away, 0);
    assert.equal(f.state.time, '16:00');
    visit.resume('both');
    assert.equal(f.state.phase, 'choice');
    assert.ok(f.state.options.length);
    visit.leave();
    assert.equal(f.state.phase, 'explore');
    assert.deepEqual(f.state.history, []);
    assert.deepEqual(f.prepared, []);
    for (const audience of ['hmsz','fktn','both','both']) {
        const before = requests.length;
        visit.resume(audience, '树下休息');
        assert.equal(requests.length, before);
        assert.equal(f.state.audience, audience);
        assert.ok(f.state.options.length);
        visit.send(f.state.options[0]);
        const request = requests.at(-1);
        assert.equal(request.kind, 'reply');
        assert.equal(request.location, 'courtyard');
        assert.equal(request.activity, '树下休息');
        assert.equal(request.audience, audience);
        assert.equal(request.together, true);
        assert.ok(request.history.every(line => line.audience === audience || line.audience === 'both'));
        await request.succeed(audience === 'hmsz' ? misuzu('风很舒服。') : kotone('知道啦。'));
        visit.next();
        assert.equal(f.state.phase, 'choice');
        assert.equal(f.state.arrivalReady, false);
        visit.leave();
    }
    assert.equal(f.state.time, '16:20');
    assert.equal(requests.length, 4);
    assert.equal(f.state.history[0].id, 'player');
    assert.equal(f.state.history.length, 8);
});

test('courtyard local topics continue for solo and group visits without classroom or entrance scenes', async () => {
    const f = fixture({location:'courtyard',live:false});
    for (const audience of ['both','fktn','hmsz']) {
        f.visit.resume(audience);
        const replies = new Set();
        for (let i=0; i<4; i++) {
            assert.equal(f.state.phase, 'choice');
            assert.ok(f.state.options.length >= 2);
            assert.doesNotMatch(f.state.options.join(''), /教室|进门|迟到|抱歉|打工|试镜/);
            f.visit.send(f.state.options[0]);
            await Promise.resolve();
            const speakers = new Set();
            while (f.state.phase === 'line') {
                const {id, to, cue, text} = f.state.line;
                speakers.add(id);
                replies.add(text);
                assert.doesNotMatch(text, /教室|进门|迟到|找到你了|试镜/);
                assert.ok(Object.hasOwn(visitCues, cue));
                if (audience !== 'both') assert.equal(to, 'player');
                f.visit.next();
            }
            assert.deepEqual(speakers, new Set(audience === 'both' ? ['fktn','hmsz'] : [audience]));
        }
        assert.ok(replies.size >= 3);
        f.visit.leave();
    }
    assert.equal(f.state.time,'17:00');
    assert.equal(f.requests.length,0);
});

async function beforeThirdTurn() {
    const f = fixture();
    f.visit.arrived();
    await f.requests[0].succeed(kotone('开场'));
    f.visit.next();
    for (const text of ['一','二']) {
        f.visit.send(text);
        await f.requests.at(-1).succeed(kotone('回答' + text));
        f.visit.next();
    }
    assert.deepEqual(f.requests.map(r => r.kind), ['opening','reply','reply','arrival']);
    assert.equal(f.state.time, '16:10');
    return f;
}

async function afterArrival() {
    const f = await beforeThirdTurn();
    await f.requests.at(-1).succeed(misuzu('三人见面'), kotone('欢迎'));
    f.visit.send('三');
    await f.requests.at(-1).succeed(kotone('琴音入场前的私事'));
    f.visit.next();
    f.visit.arrived();
    f.visit.next();
    f.visit.next();
    return f;
}

test('the visit starts twenty minutes after parting, with three affection levels', async () => {
    assert.equal(clock(LAST_SEEN), '15:40');
    assert.equal(clock(START), '16:00');
    assert.equal(clock(24 * 60 + 5), '00:05');
    for (const [affection, mode] of [[0,'seated'],[39,'seated'],[40,'walk'],[99,'walk'],[100,'run']]) {
        assert.equal(greeting(affection), mode);
        const f = fixture({ affection });
        f.visit.start();
        assert.equal(f.requests.length, 1);
        assert.equal(f.requests[0].affection, affection);
        await f.requests[0].succeed(kotone('你好'));
        assert.equal(f.state.phase, 'greeting');
        assert.equal(f.state.away, 20);
        assert.deepEqual(f.state.history, []);
        f.visit.arrived();
        f.visit.next();
        assert.equal(f.state.time, '16:00');
        assert.equal(f.state.phase, 'choice');
    }
});

test('a prefetched arrival is private until the third reply finishes and Misuzu arrives', async () => {
    const f = await beforeThirdTurn();
    const { visit, requests } = f;
    const arrival = requests.at(-1);
    assert.equal(arrival.minutes, 15);
    assert.deepEqual(arrival.history, []);
    const history = f.state.history;
    await arrival.succeed(misuzu('找到你了'), kotone('美铃！'));
    assert.equal(f.state.arrivalReady, true);
    assert.equal(f.state.time, '16:10');
    assert.equal(f.state.away, 30);
    assert.equal(f.state.phase, 'choice');
    assert.deepEqual(f.state.history, history);
    visit.send('三');
    const reply = requests.at(-1);
    assert.deepEqual(reply.history, history);
    assert.equal(reply.together, false);
    await reply.succeed(kotone('上句'), kotone('下句'));
    visit.next();
    assert.equal(f.state.line.text, '下句');
    assert.equal(f.state.time, '16:10');
    visit.next();
    assert.equal(f.state.phase, 'entering');
    assert.equal(f.state.time, '16:15');
    assert.equal(f.state.away, 35);
    assert.equal(f.state.together, false);
    assert.equal(f.state.line, null);
    assert.equal(f.state.history.at(-1).text, '下句');
    visit.next();
    visit.send('提前说话');
    visit.arrived();
    visit.arrived();
    assert.equal(f.state.line.id, 'hmsz');
    assert.equal(f.state.together, true);
    visit.next();
    assert.equal(f.state.line.id, 'fktn');
    visit.next();
    assert.equal(f.state.phase, 'choice');
    assert.equal(f.state.time, '16:15');
    visit.send('一起聊吧');
    assert.equal(requests.at(-1).together, true);
    await requests.at(-1).succeed(misuzu('好'), kotone('好啊'));
    visit.next();
    visit.next();
    assert.equal(f.state.time, '16:20');
    assert.equal(requests.filter(r => r.kind === 'arrival').length, 1);
});

test('arrival waits for both the entrance and the script in either order', async () => {
    for (const scriptFirst of [true, false]) {
        const f = await beforeThirdTurn();
        const arrival = f.requests.at(-1);
        f.visit.send('三');
        await f.requests.at(-1).succeed(kotone('说完了'));
        f.visit.next();
        const finish = () => arrival.succeed(misuzu('到了'), kotone('欢迎'));
        if (scriptFirst) await finish();
        else f.visit.arrived();
        assert.equal(f.state.phase, scriptFirst ? 'entering' : 'waiting');
        assert.equal(f.state.line, null);
        if (scriptFirst) f.visit.arrived();
        else await finish();
        assert.equal(f.state.line.id, 'hmsz');
        assert.equal(f.state.time, '16:15');
    }
});

test('the local arrival distinguishes the listener from the person named in the line', async () => {
    const f = fixture({live:false});
    f.visit.arrived();
    await Promise.resolve();
    for (let i=0; i<3; i++) {
        f.visit.next();
        f.visit.send(f.state.options[0]);
        await Promise.resolve();
    }
    f.visit.next();
    assert.equal(f.state.phase,'entering');
    f.visit.arrived();
    assert.equal(f.state.line.to,'player');
    f.visit.next();
    assert.match(f.state.line.text,/你在找制作人/);
    assert.equal(f.state.line.to,'hmsz');
    f.visit.next();
    assert.equal(f.state.line.to,'fktn');
    assert.deepEqual(f.state.history.slice(-3).map(line=>line.to),['player','hmsz','fktn']);
    assert.deepEqual(f.state.history.slice(-3).map(line=>line.cue),['anshin','odoroku','yes']);
});

test('local rehearsal assigns dialogue cues to the three greetings, every choice and group exchange', async () => {
    for (const [affection, option, expected] of [
        [100, 0, ['glad','talk','think','greet']],
        [40, 1, ['ojigi','talk','doya','tereru']],
        [39, 0, ['ask','talk','think','greet']],
    ]) {
        const f = fixture({ live:false, affection });
        f.visit.arrived();
        await Promise.resolve();
        for (const cue of expected) {
            assert.equal(f.state.line.cue, cue);
            f.visit.next();
            if (f.state.phase === 'entering') break;
            f.visit.send(f.state.options[option]);
            await Promise.resolve();
        }
        assert.equal(f.state.phase, 'entering');
        f.visit.arrived();
        while (f.state.phase === 'line') f.visit.next();
        for (const [text, cues] of [
            ['抱歉，让你久等了。', ['talk','talk']],
            ['一起聊吧。', ['ask','glad']],
            ['练习得如何？', ['talk','ask']],
            ['一起走吧。', ['glad','yes']],
        ]) {
            f.visit.send(text);
            await Promise.resolve();
            for (const cue of cues) {
                assert.equal(f.state.line.cue, cue);
                f.visit.next();
            }
            assert.equal(f.state.phase, 'choice');
        }
        const lines = f.state.history.filter(line => line.id !== 'player');
        assert.ok(lines.every(line => BEAT_CUE_IDS.includes(line.cue) && Object.hasOwn(visitCues, line.cue)));
        assert.equal(f.requests.length, 0);
        f.visit.dispose();
    }
});

test('failed replies retain the question and charge only the successful retry', async () => {
    const f = fixture({ affection:40 });
    f.visit.arrived();
    assert.equal(f.state.phase, 'waiting');
    await f.requests[0].succeed(kotone('开场'));
    f.visit.next();
    f.visit.send('   ');
    f.visit.send('  今天如何？  ');
    f.visit.send('重复提交');
    assert.equal(f.requests.length, 2);
    await f.requests[1].fail();
    assert.equal(f.state.phase, 'error');
    assert.equal(f.state.pendingText, '今天如何？');
    assert.equal(f.state.time, '16:00');
    f.visit.retry();
    assert.equal(f.requests[2].text, '今天如何？');
    assert.equal(f.requests[2].affection, 40);
    assert.deepEqual(f.requests[2].history, [{...kotone('开场'), audience:'fktn'}]);
    await f.requests[2].succeed(kotone('还不错'));
    assert.equal(f.state.pendingText, '');
    assert.equal(f.state.minutes, 0);
    f.visit.next();
    assert.deepEqual(f.state.history.map(line => line.id), ['fktn','player','fktn']);
    assert.equal(f.state.time, '16:05');
});

test('a failed prefetch is retried only after the entrance, without replaying the player turn', async () => {
    const f = await beforeThirdTurn();
    await f.requests.at(-1).fail();
    assert.equal(f.state.phase, 'choice');
    f.visit.send('三');
    await f.requests.at(-1).succeed(kotone('说完了'));
    f.visit.next();
    assert.equal(f.state.phase, 'entering');
    f.visit.arrived();
    assert.equal(f.state.phase, 'error');
    f.visit.retry();
    assert.equal(f.requests.at(-1).kind, 'arrival');
    await f.requests.at(-1).succeed(misuzu('到了'), kotone('欢迎'));
    assert.equal(f.state.line.id, 'hmsz');
    assert.equal(f.state.history.filter(line => line.id === 'player').length, 3);
    assert.equal(f.state.time, '16:15');
});

test('switching offline supersedes both requests and keeps the original arrival time', async () => {
    const f = await beforeThirdTurn();
    const arrival = f.requests.at(-1);
    f.visit.send('三');
    const reply = f.requests.at(-1);
    f.visit.retry(true);
    await Promise.resolve();
    assert.ok(arrival.signal.aborted && reply.signal.aborted);
    assert.equal(f.state.live, false);
    assert.equal(f.state.phase, 'line');
    assert.equal(f.state.time, '16:10');
    const previous = f.state, count = f.prepared.length;
    await reply.succeed(kotone('旧回复'));
    await arrival.succeed(misuzu('旧入场'));
    assert.equal(f.state, previous);
    assert.equal(f.prepared.length, count);
    f.visit.next();
    f.visit.arrived();
    await Promise.resolve();
    assert.equal(f.state.line.id, 'hmsz');
    assert.equal(f.state.time, '16:15');
    assert.equal(f.requests.length, 5);
});

test('leave and re-engage keep the conversation and count a displayed final reply just once', async () => {
    const f = fixture({live:false});
    const {visit} = f;
    visit.arrived();
    await Promise.resolve();
    visit.leave();
    assert.equal(f.state.phase,'explore');
    assert.equal(f.state.line,null);
    assert.equal(f.state.time,'16:00');
    visit.resume();
    assert.equal(f.state.phase,'choice');
    visit.send(f.state.options[0]);
    await Promise.resolve();
    const history = f.state.history;
    visit.leave();
    visit.leave();
    visit.next();
    visit.send('不能在教室里隔空对话');
    visit.arrived();
    assert.equal(f.state.phase,'explore');
    assert.equal(f.state.time,'16:05');
    visit.resume();
    const options = f.state.options;
    assert.ok(options.includes('想去试试吗？'));
    visit.leave();
    visit.resume();
    assert.deepEqual(f.state.options,options);
    assert.deepEqual(f.state.history,history);
    assert.equal(f.state.time,'16:05');
});

test('the audience is fixed on approach, only after entry can Misuzu be selected', async () => {
    const f = await beforeThirdTurn();
    const { visit, requests } = f;
    assert.equal(f.state.audience, 'fktn');
    for (const requested of ['hmsz','both']) {
        visit.leave();
        visit.resume(requested);
        assert.equal(f.state.audience, 'fktn');
        assert.equal(f.state.together, false);
    }
    assert.equal(requests.at(-1).kind, 'arrival');
    assert.equal(requests.at(-1).audience, 'both');
    await requests.at(-1).succeed(misuzu('到了'), kotone('欢迎'));
    visit.send('再说一句');
    assert.equal(requests.at(-1).audience, 'fktn');
    await requests.at(-1).succeed(kotone('好'));
    visit.next();
    assert.equal(f.state.audience, 'fktn');
    visit.arrived();
    assert.equal(f.state.audience, 'both');
    assert.equal(f.state.together, true);
    visit.resume('hmsz');
    assert.equal(f.state.audience, 'both');
    assert.equal(f.state.line.text, '到了');
});

test('switching from group to solo preserves time, filters both sides of private exchanges and drops stale choices', async () => {
    const f = await afterArrival();
    const { visit, requests } = f;
    assert.equal(f.state.time, '16:15');
    assert.deepEqual(f.state.options, ['继续']);
    visit.leave();
    visit.resume('hmsz');
    assert.equal(f.state.audience, 'hmsz');
    assert.equal(f.state.together, true);
    assert.ok(!f.state.options.includes('继续'));
    visit.send('给美铃的私话');
    const first = requests.at(-1);
    assert.equal(first.audience, 'hmsz');
    assert.deepEqual(first.history.map(line => line.text), ['三人见面','欢迎']);
    visit.resume('fktn');
    assert.equal(f.state.audience, 'hmsz');
    await first.succeed(misuzu('美铃的秘密'));
    visit.next();
    visit.leave();
    visit.resume('hmsz');
    assert.deepEqual(f.state.options, ['继续']);
    assert.equal(f.state.time, '16:20');
    visit.leave();
    visit.resume('fktn');
    visit.send('给琴音的私话');
    const second = requests.at(-1);
    assert.equal(second.audience, 'fktn');
    assert.ok(second.history.some(line => line.text === '琴音入场前的私事'));
    assert.ok(second.history.every(line => !line.text.includes('美铃')));
    await second.succeed(kotone('琴音的秘密'));
    visit.leave();
    visit.resume();
    assert.equal(f.state.audience, 'both');
    assert.equal(f.state.time, '16:25');
    visit.send('共同话题');
    assert.deepEqual(requests.at(-1).history.map(line => line.text), ['三人见面','欢迎']);
    await requests.at(-1).succeed(misuzu('共同回复'));
    visit.leave();
    visit.resume('hmsz');
    visit.send('接着聊');
    assert.deepEqual(requests.at(-1).history.map(line => line.text),
        ['三人见面','欢迎','给美铃的私话','美铃的秘密','共同话题','共同回复']);
    assert.ok(f.state.history.some(line => line.text === '琴音的秘密'));
    assert.equal(requests.filter(r => r.kind === 'arrival').length, 1);
    visit.dispose();
});

test('local solo options support continuing with either idol without replaying the opening', async () => {
    const f = fixture({live:false});
    f.visit.arrived();
    await Promise.resolve();
    for (let i=0; i<3; i++) {
        f.visit.next();
        f.visit.send(f.state.options[0]);
        await Promise.resolve();
    }
    f.visit.next();
    f.visit.arrived();
    f.visit.leave();
    for (const id of ['hmsz','fktn']) {
        f.visit.resume(id);
        const replies = new Set();
        for (let turn = 0; turn < 3; turn++) {
            assert.equal(f.state.phase, 'choice');
            assert.ok(f.state.options.length);
            f.visit.send(f.state.options[0]);
            await Promise.resolve();
            assert.equal(f.state.line.id, id);
            assert.equal(f.state.line.to, 'player');
            assert.doesNotMatch(f.state.line.text, /初次见面|试镜通知|找到你了/);
            replies.add(f.state.line.text);
            f.visit.next();
        }
        assert.equal(replies.size, 3);
        f.visit.leave();
    }
    assert.equal(f.state.time,'16:45');
    assert.equal(f.requests.length,0);
});

test('current activity applies to the first reply after re-engagement and survives a retry', async () => {
    const f = fixture();
    f.visit.arrived();
    await f.requests[0].succeed(kotone('开场'));
    f.visit.leave();
    f.visit.resume('fktn','琴音在看黑板上的海报。');
    f.visit.send('在看什么？');
    assert.match(f.requests.at(-1).activity,/海报/);
    await f.requests.at(-1).fail();
    f.visit.retry();
    assert.match(f.requests.at(-1).activity,/海报/);
    await f.requests.at(-1).succeed(kotone('试镜的通知'));
    f.visit.next();
    f.visit.send('想试试吗？');
    assert.equal(f.requests.at(-1).activity,'');
});

test('leaving mid-exchange drops unseen lines from history and the next AI prompt', async () => {
    const f = fixture();
    f.visit.arrived();
    await f.requests[0].succeed(kotone('开场'));
    f.visit.next();
    f.visit.send('你好');
    await f.requests.at(-1).succeed(kotone('第一句'),kotone('第二句'));
    f.visit.leave();
    assert.equal(f.state.time,'16:00');
    f.visit.resume();
    assert.deepEqual(f.state.options,[]);
    f.visit.send('再见');
    assert.deepEqual(f.requests.at(-1).history.map(line=>line.text),['开场','你好','第一句']);
});

test('local group chat can continue without free text even if the entrance was interrupted', async () => {
    const f = fixture({live:false});
    f.visit.arrived();
    await Promise.resolve();
    for (let i=0; i<3; i++) {
        f.visit.next();
        f.visit.send(f.state.options[0]);
        await Promise.resolve();
    }
    f.visit.next();
    f.visit.arrived();
    f.visit.leave();
    f.visit.resume();
    assert.equal(f.state.time,'16:15');
    assert.equal(f.state.phase,'choice');
    assert.ok(f.state.options.length);
    f.visit.send(f.state.options[0]);
    await Promise.resolve();
    assert.equal(f.state.phase,'line');
    assert.ok(f.state.together);
});

test('ending a stalled or failed opening leaves a usable choice without replaying the greeting', async () => {
    for (const failed of [true,false]) {
        const f = fixture();
        f.visit.arrived();
        if (failed) await f.requests[0].fail();
        f.visit.leave();
        assert.ok(f.requests[0].signal.aborted);
        assert.equal(f.state.error,'');
        f.visit.resume();
        if (!failed) await f.requests[0].succeed(kotone('迟到的开场'));
        assert.equal(f.state.phase,'choice');
        assert.equal(f.state.history.length,0);
        assert.equal(f.requests.length,1);
        f.visit.send('你好');
        assert.equal(f.requests[1].kind,'reply');
    }
});

test('leave aborts pending reply and arrival. Late results cannot reopen chat or play audio', async () => {
    const f = await beforeThirdTurn();
    const arrival = f.requests.at(-1);
    const {history,options} = f.state;
    const count = f.prepared.length;
    f.visit.send('三');
    const old = f.requests.at(-1);
    f.visit.leave();
    assert.ok(old.signal.aborted && arrival.signal.aborted);
    await arrival.succeed(misuzu('旧入场'));
    assert.equal(f.state.phase,'explore');
    f.visit.resume();
    assert.deepEqual(f.state.options,options);
    assert.equal(f.requests.at(-1).kind,'arrival');
    f.visit.send('重说');
    await old.succeed(kotone('旧回复'));
    assert.equal(f.prepared.length,count);
    assert.equal(f.state.phase,'waiting');
    assert.deepEqual(f.state.history,history);
    assert.equal(f.state.time,'16:10');
    assert.equal(f.state.pendingText,'重说');
});

test('a due arrival waits for re-engagement and never repeats after leaving group chat', async () => {
    const f = await beforeThirdTurn();
    await f.requests.at(-1).succeed(misuzu('到了'),kotone('欢迎'));
    f.visit.send('三');
    await f.requests.at(-1).succeed(kotone('说完了'));
    f.visit.leave();
    assert.equal(f.state.phase,'explore');
    assert.equal(f.state.time,'16:15');
    f.visit.resume();
    assert.equal(f.state.phase,'entering');
    f.visit.arrived();
    assert.equal(f.state.line.id,'hmsz');
    f.visit.leave();
    f.visit.resume();
    assert.equal(f.state.phase,'choice');
    assert.ok(f.state.together);
    assert.equal(f.state.history.at(-1).text,'到了');
    f.visit.send('一起聊');
    assert.ok(f.requests.at(-1).together);
    assert.equal(f.requests.filter(req=>req.kind==='arrival').length,1);
});

test('reset cancels outstanding work and suppresses late rendering and audio preparation', async () => {
    const old = await beforeThirdTurn();
    const arrival = old.requests.at(-1);
    old.visit.send('三');
    const reply = old.requests.at(-1);
    const frame = old.state, count = old.prepared.length;
    old.visit.dispose();
    const fresh = fixture({ live:false, affection:0 });
    fresh.visit.arrived();
    await arrival.succeed(misuzu('旧入场'));
    await reply.fail();
    assert.ok(arrival.signal.aborted && reply.signal.aborted);
    assert.equal(old.state, frame);
    assert.equal(old.prepared.length, count);
    assert.equal(fresh.state.line.id, 'fktn');
    assert.equal(fresh.state.time, '16:00');
    assert.equal(fresh.requests.length, 0);
});
