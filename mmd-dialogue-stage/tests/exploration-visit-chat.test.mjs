import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeChatReply } from '../beat-chat.js';
import { createVisitChat, listVisitModels, visitApiBase } from '../exploration-visit-chat.js';
import { visitCuePrompt } from '../exploration-visit-motion.js';
import { SANDBOX_CHAT_SETTINGS_KEY } from '../sandbox/sandbox-chat.js';

const kotone = '<beat speaker="藤田琴音" cue="talk" face="happy"><display lang="zh">你来了呀。</display><tts lang="ja">来てくれたんですね。</tts></beat>';
const misuzu = '<beat speaker="秦谷美铃" cue="talk"><display lang="zh">找到您了。</display><tts lang="ja">見つけました。</tts></beat>';
const options = '<choice><option>你好。</option><option>今天如何？</option><option>一起练习吧。</option><option>等一下。</option></choice>';

function fixture({ getOverride, useFast, respond, configured = true } = {}) {
    const saved = configured ? {
        baseUrl: 'https://saved.invalid/v1', model: 'fixture', apiKey: 'saved-marker',
        systemPrompt: '习惯用短句', worldbook: '常驻：自设词条',
    } : {};
    const requests = [];
    let loads = 0;
    const storage = {
        getItem: key => key === SANDBOX_CHAT_SETTINGS_KEY ? JSON.stringify(saved) : null,
    };
    const fetchImpl = async (url, init) => {
        if (url === '/csrf-token') return Response.json({ token: 'fixture' });
        if (init.method !== 'POST') {
            loads++;
            return Response.json([{ key: ['藤田琴音'], content: '初星学园词条' }]);
        }
        const body = JSON.parse(init.body);
        requests.push({ url, body, prompt: body.messages.at(-1).content, headers: init.headers });
        const content = respond ? await respond(init.signal) : kotone + options;
        if (content instanceof Response) return content;
        return Response.json({ choices: [{ message: { content } }] });
    };
    return { chat: createVisitChat({ getOverride, useFast, storage, fetchImpl }), saved, requests, loads: () => loads };
}

test('explicit fast mode uses the fast model but never forwards a key to a different host', async () => {
    const { chat, requests, saved } = fixture({ useFast: () => true });
    assert.equal(chat.ready(), false);
    saved.fastApi = { model: 'quick' };
    assert.equal(chat.ready(), true);
    await chat.generate({ kind: 'opening' });
    assert.equal(requests[0].body.model, 'quick');
    assert.match(JSON.stringify(requests[0].headers), /saved-marker/);
    saved.fastApi.baseUrl = 'https://other.invalid/v1';
    await chat.generate({ kind: 'reply', text: '你好' });
    assert.equal(requests[1].url, 'https://other.invalid/v1/chat/completions');
    assert.doesNotMatch(JSON.stringify(requests[1]), /saved-marker/);
});

test('opening reads the sandbox model and both worldbooks, with three greeting levels', async () => {
    const { chat, requests, loads } = fixture();
    assert.equal(chat.ready(), true);
    assert.equal(requests.length, 0);
    const result = await chat.generate({ kind: 'opening' });
    assert.deepEqual(result.lines, [{ id: 'fktn', to: 'player', text: '你来了呀。', tts: '来てくれたんですね。', face: 'happy', cue: 'talk' }]);
    assert.deepEqual(result.options, ['你好。', '今天如何？', '一起练习吧。', '等一下。']);
    assert.equal(requests[0].body.model, 'fixture');
    const system = requests[0].body.messages[0].content;
    for (const phrase of ['习惯用短句', '初星学园词条', '自设词条']) assert.ok(system.includes(phrase));
    assert.match(requests[0].prompt, /16:00.*正式担当只有秦谷美铃/s);
    assert.match(requests[0].prompt, /起身小跑/);
    assert.match(requests[0].prompt, /每句都写 look="camera"/);
    await chat.generate({ kind: 'opening', affection: 40 });
    await chat.generate({ kind: 'opening', affection: 39 });
    assert.match(requests[1].prompt, /起身走来/);
    assert.match(requests[2].prompt, /留在椅子上/);
    assert.equal(loads(), 1);
});

test('courtyard starts on the player’s prompt, with both idols present and only the selected audience speaking', async () => {
    const history = [
        {id:'player', text:'琴音的私事', audience:'fktn'},
        {id:'player', text:'美铃的私事', audience:'hmsz'},
        {id:'fktn', text:'我们都听见风声了。', audience:'both'},
    ];
    for (const audience of ['both','fktn','hmsz']) {
        const { chat, requests } = fixture({respond: () => audience === 'both' ? misuzu + kotone
            : audience === 'hmsz' ? misuzu : kotone});
        const result = await chat.generate({location:'courtyard', kind:'reply', text:'一起听听风声？',
            activity:'树荫下刚休息了一会儿。', audience, history, minutes:20});
        assert.equal(requests.length, 1);
        const {body, prompt} = requests[0];
        assert.match(body.messages[0].content, /初星学园中庭/);
        assert.match(prompt, /中庭，16:20.*制作人走近.*树荫下刚休息.*我们都听见风声.*玩家说：一起听听风声？/s);
        assert.doesNotMatch(JSON.stringify(body), /教室|进门|迟到|15:40|刚进门|分开时|等你多久/);
        assert.equal(prompt.includes('琴音的私事'), audience === 'fktn');
        assert.equal(prompt.includes('美铃的私事'), audience === 'hmsz');
        if (audience === 'both') {
            assert.match(prompt,/三人对话/);
            assert.deepEqual(result.lines.map(line=>line.id), ['hmsz','fktn']);
        } else {
            assert.match(prompt,/中庭另一处/);
            assert.equal(result.lines[0].id, audience);
            assert.equal(result.lines[0].to, 'player');
        }
    }
});

test('courtyard rejects classroom-only requests before loading lore or contacting a model', async () => {
    const {chat, requests, loads} = fixture();
    for (const kind of ['opening','arrival']) {
        await assert.rejects(chat.generate({kind,location:'courtyard'}));
    }
    assert.equal(loads(),0);
    assert.equal(requests.length,0);
});

test('recent physical activity informs replies but is never assumed in advance', async () => {
    const {chat,requests}=fixture();
    const activity='琴音刚刚坐在折椅上看手机。';
    await chat.generate({kind:'opening',activity});
    await chat.generate({kind:'reply',activity,text:'刚才在忙什么？'});
    assert.ok(!requests[0].prompt.includes(activity));
    assert.ok(requests[1].prompt.includes(activity));
});

test('arrival uses the event time, never the private conversation or the prefetch time', async () => {
    const { chat, requests } = fixture({ respond: () => misuzu + kotone + options });
    const history = [{ id: 'player', text: '刚才的私事' }];
    const arrival = await chat.generate({ kind: 'arrival', minutes: 10, history, text: '尚未说出口' });
    assert.deepEqual(arrival.lines.map(line => line.id), ['hmsz', 'fktn']);
    assert.match(requests[0].prompt, /16:15/);
    assert.doesNotMatch(requests[0].prompt, /16:10|刚才的私事|尚未说出口/);
    await chat.generate({ kind: 'reply', minutes: 17, history, together: true, text: '今天如何？' });
    assert.equal(requests[1].body.messages.length, 2);
    assert.match(requests[1].prompt, /16:17.*玩家说：今天如何？/s);
    assert.doesNotMatch(requests[1].prompt, /找到您了|刚才的私事/);
    history.push(...arrival.lines);
    await chat.generate({ kind: 'reply', minutes: 18, history, together: true, text: '美铃，过来吧。' });
    assert.match(requests[2].prompt, /秦谷美铃对制作人说：找到您了/);
    assert.doesNotMatch(requests[2].prompt, /刚才的私事/);
});

test('solo prompts after entry scope the speaker, audience, profile and history to the approached idol', async () => {
    const history = [
        { id:'player', audience:'fktn', text:'琴音私话' },
        { id:'fktn', audience:'fktn', text:'琴音答复' },
        { id:'hmsz', audience:'both', text:'共同问候' },
        { id:'player', audience:'hmsz', text:'美铃私话' },
        { id:'hmsz', audience:'hmsz', text:'美铃答复' },
        { id:'narrator', audience:'hmsz', text:'美铃私聊旁白' },
    ];
    for (const [audience, actor, spoken, ownMessage, hidden] of [
        ['fktn', '藤田琴音', kotone, '琴音私话', /美铃私话|美铃答复|美铃私聊旁白/],
        ['hmsz', '秦谷美铃', misuzu, '美铃私话', /琴音私话|琴音答复/],
    ]) {
        const incorrectLook = audience === 'fktn' ? '秦谷美铃' : '藤田琴音';
        const { chat, requests, saved } = fixture({ respond: () =>
            spoken.replace('<beat ', `<beat look="${incorrectLook}" `) + spoken.replace('<beat ', '<beat look="all" ') + options });
        saved.systemPrompt = '主角 {{idol}}';
        const result = await chat.generate({kind:'reply', together:true, audience, minutes:20, history, text:'现在聊聊？'});
        assert.ok(result.lines.every(line => line.id === audience && line.to === 'player'));
        const { body, prompt } = requests[0];
        assert.ok(body.messages[0].content.includes('主角 ' + actor));
        assert.ok(prompt.includes(`只允许 speaker="${actor}"`));
        assert.ok(prompt.includes(ownMessage));
        assert.match(prompt, /16:20.*共同问候/s);
        assert.doesNotMatch(JSON.stringify(body), hidden);
        assert.doesNotMatch(prompt, /美铃不在|接着三人对话|look="all"|15:40/);
    }
    const group = fixture({ respond: () => misuzu + kotone });
    await group.chat.generate({kind:'reply', together:true, audience:'both', history, text:'一起聊聊？'});
    assert.match(group.requests[0].prompt, /共同问候/);
    assert.doesNotMatch(JSON.stringify(group.requests[0].body), /私话|答复|私聊旁白/);
});

test('a distant idol cannot speak, and requesting Misuzu before she arrives keeps Kotone as the speaker', async () => {
    for (const [audience, respond] of [['fktn', () => misuzu], ['hmsz', () => kotone]]) {
        await assert.rejects(fixture({ respond }).chat.generate({kind:'reply', together:true, audience, text:'你好'}), /说话人/);
    }
    const { chat, requests } = fixture();
    for (const audience of ['hmsz','both']) {
        const result = await chat.generate({kind:'reply', together:false, audience, text:'你好'});
        assert.equal(result.lines[0].id,'fktn');
        assert.match(requests.at(-1).prompt, /美铃不在/);
    }
});

test('a single generation supplies the listener of each line, including lines mentioning someone else', async () => {
    const dialogue = [
        '<beat speaker="秦谷美铃" look="camera">找到您了。</beat>',
        '<beat speaker="藤田琴音" look="秦谷美铃">你在找制作人吗？</beat>',
        '<beat speaker="旁白">门轻轻关上了。</beat>',
        '<beat speaker="秦谷美铃" look="藤田琴音">嗯，你看见他的包了吗？</beat>',
        '<beat speaker="藤田琴音" look="all">一起走吧。</beat>',
    ].join('');
    const { chat, requests } = fixture({ respond: () => dialogue + options });
    const arrival = await chat.generate({ kind: 'arrival', minutes: 10 });
    assert.equal(requests.length, 1);
    assert.match(requests[0].prompt, /实际听者.*提到的人名.*look="all"/s);
    assert.deepEqual(arrival.lines.map(line => line.to), ['player', 'hmsz', undefined, 'fktn', 'all']);
    assert.equal(Object.hasOwn(arrival.lines[2], 'to'), false);
    assert.equal(arrival.options.length, 4);
    await chat.generate({ kind: 'reply', minutes: 15, history: arrival.lines, together: true, text: '等等。' });
    assert.match(requests[1].prompt, /藤田琴音对秦谷美铃说：你在找制作人吗？/);
    assert.match(requests[1].prompt, /秦谷美铃对藤田琴音说：嗯/);
    assert.match(requests[1].prompt, /藤田琴音对在场两人说：一起走吧/);
    assert.match(requests[1].prompt, /旁白：门轻轻关上了/);
});

test('each visit prompt includes the action list and the legacy Beat parser keeps cues, voice and listeners together', async () => {
    const dialogue = [
        misuzu.replace('cue="talk"', 'cue="anshin" look="camera"'),
        '<beat speaker="藤田琴音" cue="odoroku" look="秦谷美铃">咦！</beat>',
        '<beat speaker="藤田琴音" cue="keep" look="秦谷美铃">你在找制作人？</beat>',
        '<beat speaker="秦谷美铃" cue="yes" look="藤田琴音">嗯。</beat>',
    ].join('');
    const { chat, requests } = fixture({ respond: () => dialogue + options });
    const result = await chat.generate({ kind:'arrival', minutes:10 });
    assert.deepEqual(result.lines.map(line => [line.cue, line.to]), [
        ['anshin','player'], ['odoroku','hmsz'], ['keep','hmsz'], ['yes','fktn'],
    ]);
    assert.equal(result.lines[0].tts, '見つけました。');
    assert.equal(result.options.length, 4);
    await chat.generate({ kind:'reply', text:'美铃也来吧。', together:true, history:result.lines });
    assert.ok(visitCuePrompt.trim().length > 0);
    assert.ok(requests.every(request => request.prompt.includes(visitCuePrompt)));
    assert.match(requests[0].prompt, /cue="anshin"/);
    assert.match(requests[1].prompt, /cue="talk" face="neutral"/);
    assert.match(requests[1].prompt, /keep.*同一人/);
    assert.equal(requests.length, 2);
});

test('an unknown or missing action falls back to talk without dropping the spoken sentence', async () => {
    const { chat, requests } = fixture({ respond: () =>
        kotone.replace('cue="talk"', 'cue="not-a-valid-action"') + kotone.replace('cue="talk"', '') });
    const result = await chat.generate({ kind:'opening' });
    assert.ok(requests[0].prompt.includes(visitCuePrompt));
    assert.deepEqual(result.lines.map(line => line.cue), ['talk','talk']);
    assert.ok(result.lines.every(line => line.face === 'happy' && line.to === 'player' && line.tts === '来てくれたんですね。'));
});

test('the classroom owns movement, seats and props while ordinary Beat gestures are preserved', async () => {
    const cues = ['enter-run', 'exit', 'sit-001', 'standup-001', 'drink-stand', '疑问', 'think', 'no'];
    const { chat } = fixture({ respond: () => cues.map(cue => kotone.replace('cue="talk"', `cue="${cue}"`)).join('') });
    const result = await chat.generate({ kind:'reply', text:'怎么样？' });
    assert.deepEqual(result.lines.map(line => line.cue), ['talk','talk','talk','talk','talk','ask','think','no']);
    assert.ok(result.lines.every(line => line.text === '你来了呀。' && line.to === 'player'));
});

test('a missing, invalid, self or absent listener falls back per line without losing text or voice', async () => {
    const dialogue = ['hmsz', null, 'unknown', '藤田琴音', '花海咲季', 'all', ''].map(look =>
        look === null ? kotone : kotone.replace('<beat ', `<beat look="${look}" `)).join('');
    const { chat } = fixture({ respond: () => dialogue });
    const solo = await chat.generate({ kind: 'reply', together: false, text: '你好。' });
    assert.equal(solo.lines.length, 7);
    assert.ok(solo.lines.every(line => line.to === 'player'));
    const group = await chat.generate({ kind: 'reply', together: true, text: '你好。' });
    assert.deepEqual(group.lines.map(line => line.to), ['hmsz', 'player', 'player', 'player', 'player', 'all', 'player']);
    assert.ok(group.lines.every(line => line.text === '你来了呀。' && line.tts === '来てくれたんですね。'));
    // Other Beat modes retain their existing look inheritance and fixed-camera behavior.
    assert.equal(normalizeChatReply(dialogue, { preserveStaging: true }).beats[1].look, 'hmsz');
    assert.equal(normalizeChatReply(dialogue).beats[0].look, 'camera');
});

test('temporary configuration is isolated and never borrows the saved secret', async () => {
    let override = { baseUrl: 'https://preview.invalid/v1', model: 'temporary', apiKey: '' };
    const { chat, requests, saved } = fixture({ getOverride: () => override });
    saved.transport = 'tavern';
    saved.requestProtocol = 'meowssiah';
    await chat.generate({ kind: 'opening' });
    assert.equal(requests[0].url, 'https://preview.invalid/v1/chat/completions');
    assert.equal(requests[0].body.model, 'temporary');
    assert.equal(requests[0].body.tools, undefined);
    assert.doesNotMatch(JSON.stringify(requests[0]), /saved-marker/);
    assert.match(requests[0].body.messages[0].content, /自设词条/);
    override = null;
    saved.transport = 'openai';
    saved.requestProtocol = 'standard';
    await chat.generate({ kind: 'reply', text: '你好' });
    assert.equal(requests[1].url, 'https://saved.invalid/v1/chat/completions');
});

test('the settings form accepts the API base, completions endpoint or model list', async () => {
    for (const suffix of ['', '/', '/chat/completions', '/models/']) {
        const baseUrl='https://example.invalid/v1'+suffix;
        assert.equal(visitApiBase(baseUrl),'https://example.invalid/v1');
        const models=await listVisitModels({baseUrl}, {fetchImpl:async (url,init)=>{
            assert.equal(url,'https://example.invalid/v1/models');
            assert.deepEqual(init.headers,{});
            assert.equal(init.credentials,'omit');
            return Response.json({data:[{id:'b'}, {id:'a'}, {id:'a'}, {id:''}, null]});
        }});
        assert.deepEqual(models,['a','b']);
    }
    for (const address of ['file:///bad', 'missing', 'https://user@host/v1', 'https://example.invalid/?foo=1']) {
        assert.equal(visitApiBase(address),'');
    }
    await assert.rejects(listVisitModels({baseUrl:'https://example.invalid/v1'},{
        fetchImpl:async ()=>new Response('private-marker',{status:404}),
    }), e=>e.message.includes('手动填写') && !e.message.includes('private-marker'));
});

test('connection test requests a small Beat without profile, story, system prompt, preset or lore', async () => {
    const { chat, saved, requests, loads } = fixture({ respond: () => '<beat speaker="narrator">你好。</beat>' });
    saved.requestProtocol = 'meowssiah';
    saved.producerProfile = 'private-profile';
    saved.userName = 'private-name';
    const result = await chat.testConnection();
    assert.equal(result.ok, true);
    assert.ok(Number.isInteger(result.elapsedMs) && result.elapsedMs >= 0);
    assert.deepEqual(Object.keys(result).sort(), ['elapsedMs','ok']);
    assert.equal(requests.length, 1);
    assert.equal(loads(), 0);
    const { body, url } = requests[0];
    assert.equal(url, 'https://saved.invalid/v1/chat/completions');
    assert.equal(body.model, 'fixture');
    assert.equal(body.max_tokens, 128);
    assert.equal(body.tools, undefined);
    assert.equal(body.messages.length, 1);
    assert.equal(body.messages[0].role, 'user');
    assert.match(body.messages[0].content, /<beat .*<\/beat>/);
    assert.doesNotMatch(JSON.stringify(body), /saved-marker|private-|习惯用短句|初星学园|自设词条|琴音|美铃/);
});

test('connection test follows the selected endpoint without copying credentials between hosts', async () => {
    let override = null;
    const { chat, saved, requests, loads } = fixture({ getOverride: () => override, useFast: () => true });
    saved.fastApi = { model: 'quick', baseUrl: 'https://quick.invalid/v1' };
    await chat.testConnection();
    override = { model: 'preview', baseUrl: 'https://temporary.invalid/v1', apiKey: '' };
    await chat.testConnection();
    assert.equal(requests[0].url, 'https://quick.invalid/v1/chat/completions');
    assert.equal(requests[1].url, 'https://temporary.invalid/v1/chat/completions');
    assert.deepEqual(requests.map(request => request.body.model), ['quick', 'preview']);
    assert.doesNotMatch(JSON.stringify(requests), /saved-marker/);
    assert.equal(loads(), 0);
    const relay = fixture();
    relay.saved.transport = 'tavern';
    await relay.chat.testConnection();
    assert.equal(relay.requests[0].url, '/api/backends/chat-completions/generate');
    assert.equal(relay.requests[0].body.max_tokens, 128);
    assert.doesNotMatch(JSON.stringify(relay.requests), /saved-marker|自设词条/);
});

test('connection and gameplay failures expose only a safe explanation, never upstream details', async () => {
    const privateText = 'sensitive-marker https://private.invalid/path';
    for (const [respond, reason] of [
        [() => new Response(privateText, { status:401 }), /HTTP 401.*密钥/],
        [() => new Response(privateText, { status:403 }), /HTTP 403.*权限/],
        [() => new Response(privateText, { status:404 }), /HTTP 404.*地址/],
        [() => new Response(privateText, { status:429 }), /HTTP 429.*额度/],
        [() => new Response(privateText, { status:503 }), /HTTP 503.*服务/],
        [() => new Response(privateText), /JSON/],
        [() => { throw new TypeError(privateText); }, /连接.*跨域/],
        [() => { throw new DOMException(privateText, 'AbortError'); }, /超时/],
        [() => Response.json({ choices:[{ finish_reason:'length', message:{ content:privateText } }] }), /长度上限/],
        [() => '', /没有返回对话内容/],
        [() => privateText, /Beat 对话格式/],
    ]) {
        const { chat } = fixture({ respond });
        for (const run of [() => chat.testConnection(), () => chat.generate({ kind:'opening' })]) {
            await assert.rejects(run, error => {
                assert.match(error.message, reason);
                assert.doesNotMatch(error.message + JSON.stringify(error), /sensitive-marker|private\.invalid|saved-marker/);
                assert.equal(error.cause, undefined);
                return true;
            });
        }
    }
});

test('unconfigured or canceled requests skip generation and the connection test', async () => {
    const { chat, requests, loads } = fixture({ configured: false });
    assert.equal(chat.ready(), false);
    await assert.rejects(chat.generate({ kind: 'opening' }), /配置.*模型名称/);
    await assert.rejects(chat.testConnection(), /配置.*模型名称/);
    assert.equal(loads() + requests.length, 0);
    await assert.rejects(fixture({ respond: () => misuzu }).chat.generate({ kind: 'opening' }), /说话人/);
    const controller = new AbortController();
    let canceled = false;
    const pending = fixture({ respond: signal => {
        controller.abort();
        canceled = signal.aborted;
        return kotone;
    } });
    await assert.rejects(pending.chat.generate({ kind: 'opening', signal: controller.signal }), { name: 'AbortError' });
    assert.equal(canceled, true);
    await assert.rejects(pending.chat.testConnection({ signal: controller.signal }), { name: 'AbortError' });
    assert.equal(pending.requests.length, 1);
});
