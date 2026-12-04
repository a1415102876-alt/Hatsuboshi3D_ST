import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTavernRelayBody, chatTransport, normalizeTavernProxy } from '../chat-transport.js';
import { createLocalChatBridge } from '../beat-chat.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fakeTavern(replies) {
  const calls = [];
  let tokenCount = 0;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith('/csrf-token')) return json({ token: `t${++tokenCount}` });
    const next = replies.shift();
    return typeof next === 'function' ? next(init) : next;
  };
  return { calls, fetchImpl };
}

const tavern = { transport: 'tavern', model: 'gemini-test', tavernSource: 'makersuite', tavernProxy: 'http://127.0.0.1:8080/', tavernPassword: 'pw', apiKey: 'direct-key' };

test('直连模式保持原样：OpenAI 地址加 Bearer', () => {
  const transport = chatTransport({ baseUrl: 'https://x.test/v1/', model: 'm', apiKey: 'k' });
  assert.equal(transport.kind, 'openai');
  assert.equal(transport.url, 'https://x.test/v1/chat/completions');
  assert.equal(transport.headers.Authorization, 'Bearer k');
  assert.equal(chatTransport({ model: 'm' }).ready, false);
});

test('直连模式按 transport.fetch() 调用时不把 transport 当成 this', async () => {
  // 模拟浏览器：window.fetch 被当成别的对象的方法调用会抛 Illegal invocation。
  function strictFetch(url) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    if (String(url).endsWith('/csrf-token')) return Promise.resolve(json({ token: 't' }));
    return Promise.resolve(json({ choices: [{ message: { content: 'ok' } }] }));
  }
  const direct = chatTransport({ baseUrl: 'https://x.test/v1', model: 'm', apiKey: 'k' }, { fetchImpl: strictFetch });
  assert.equal((await direct.fetch(direct.url, { body: '{}' })).ok, true);
  const relay = chatTransport({ ...tavern }, { fetchImpl: strictFetch, base: 'http://strict.test' });
  assert.equal((await relay.fetch(relay.url, { body: '{}' })).ok, true);
});

test('转发请求体：带来源、反代和密码，不带直连密钥', () => {
  const body = buildTavernRelayBody(tavern, { model: 'gemini-test', messages: [{ role: 'user', content: 'hi' }], temperature: 0.5, max_tokens: 900 });
  assert.equal(body.chat_completion_source, 'makersuite');
  assert.equal(body.reverse_proxy, 'http://127.0.0.1:8080');
  assert.equal(body.proxy_password, 'pw');
  assert.equal(body.stream, false);
  assert.equal(body.use_sysprompt, true);
  assert.equal(body.max_tokens, 900);
  assert.ok(!JSON.stringify(body).includes('direct-key'));
  const noProxy = buildTavernRelayBody({ ...tavern, tavernProxy: '' }, {});
  assert.equal('reverse_proxy' in noProxy, false, '没填反代时交给 SillyTavern 用自己保存的密钥');
  assert.equal('proxy_password' in noProxy, false);
  assert.equal(normalizeTavernProxy('javascript:alert(1)'), '');
});

test('转发模式：先取 CSRF，再发到 SillyTavern，回复是 OpenAI 格式', async () => {
  const fake = fakeTavern([json({ choices: [{ message: { content: '好的' } }] })]);
  const transport = chatTransport(tavern, { fetchImpl: fake.fetchImpl });
  assert.equal(transport.kind, 'tavern');
  assert.equal(transport.headers.Authorization, undefined);
  const response = await transport.fetch(transport.url, { method: 'POST', headers: transport.headers, body: JSON.stringify({ model: 'gemini-test', messages: [] }) });
  assert.equal(response.ok, true);
  assert.equal((await response.json()).choices[0].message.content, '好的');
  const post = fake.calls[1];
  assert.equal(post.url, '/api/backends/chat-completions/generate');
  assert.equal(post.init.headers['X-CSRF-Token'], 't1');
  assert.equal(post.init.credentials, 'same-origin');
});

test('转发模式：200 加 error 变成失败；403 时换一次 token 重试', async () => {
  const blocked = fakeTavern([json({ error: { message: 'Prompt was blocked' } })]);
  const first = chatTransport(tavern, { fetchImpl: blocked.fetchImpl, base: 'http://a.test' });
  const failed = await first.fetch(first.url, { body: '{}' });
  assert.equal(failed.ok, false);
  assert.match(await failed.text(), /Prompt was blocked/);

  const stale = fakeTavern([json({ error: 'csrf' }, 403), json({ choices: [{ message: { content: 'ok' } }] })]);
  const second = chatTransport(tavern, { fetchImpl: stale.fetchImpl, base: 'http://b.test' });
  const retried = await second.fetch(second.url, { body: '{}' });
  assert.equal(retried.ok, true);
  assert.deepEqual(stale.calls.map((call) => call.url.replace('http://b.test', '')), ['/csrf-token', '/api/backends/chat-completions/generate', '/csrf-token', '/api/backends/chat-completions/generate']);
});

test('不在 SillyTavern 里打开时给出明确提示', async () => {
  const fetchImpl = async () => new Response('not found', { status: 404 });
  const transport = chatTransport(tavern, { fetchImpl, base: 'http://c.test' });
  await assert.rejects(transport.fetch(transport.url, { body: '{}' }), /请从 SillyTavern 打开/);
});

test('闲聊桥在转发模式下走 SillyTavern', async () => {
  const fake = fakeTavern([(init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.chat_completion_source, 'makersuite');
    assert.equal(body.messages.at(-1).role, 'user');
    return json({ choices: [{ message: { content: '<beat><line speaker="藤田琴音" display="嗯。" tts="うん。"></line></beat>' } }] });
  }]);
  const bridge = createLocalChatBridge({ fetchImpl: fake.fetchImpl, getSettings: () => ({ ...tavern, idolName: '藤田琴音' }) });
  await bridge.send('玩家说：你好', { characterName: '藤田琴音' }).catch(() => {});
  assert.ok(fake.calls.some((call) => call.url.endsWith('/api/backends/chat-completions/generate')));
  assert.ok(fake.calls.every((call) => !String(call.init?.headers?.Authorization || '').includes('direct-key')));
});

test('沙盒不设 token 上限：闲聊桥和转发都不带 max_tokens，Claude 例外', async () => {
  const bodies = [];
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith('/csrf-token')) return json({ token: 't' });
    bodies.push(JSON.parse(init.body));
    return json({ choices: [{ message: { content: '<beat><line speaker="藤田琴音" display="嗯。" tts="うん。"></line></beat>' } }] });
  };
  const bridge = createLocalChatBridge({ fetchImpl, getSettings: () => ({ baseUrl: 'https://x.test/v1', model: 'm', apiKey: 'k', noTokenLimit: true, idolName: '藤田琴音' }) });
  await bridge.send('玩家说：你好', { characterName: '藤田琴音', maxTokens: 900 }).catch(() => {});
  assert.equal('max_tokens' in bodies[0], false);
  assert.equal('max_tokens' in buildTavernRelayBody(tavern, { messages: [] }), false);
  assert.equal(buildTavernRelayBody({ ...tavern, tavernSource: 'claude' }, { messages: [] }).max_tokens, 32000);
});
