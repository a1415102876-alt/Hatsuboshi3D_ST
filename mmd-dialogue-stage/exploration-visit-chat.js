import { createLocalChatBridge, normalizeChatReply, suggestedActionPrompt } from './beat-chat.js';
import { beatActorId } from './beat-player-core.js';
import { chatTransport, normalizeChatTransport, normalizeTavernProxy } from './chat-transport.js';
import { clock, greeting, LAST_SEEN, names, SEARCH_AFTER, START, visitAudience, visibleVisitHistory } from './exploration-visit.js';
import { visitCue, visitCuePrompt } from './exploration-visit-motion.js';
import { readKotonePreset } from './Kotone-protocol.js';
import {
    buildSandboxChatSettings, DEFAULT_SANDBOX_CHAT_PROMPT, readStoredFreeChatSettings, SANDBOX_IDOL_CORES,
} from './sandbox/sandbox-chat.js';
import { loadTavernWorldbook } from './worldbook-scan.js';

const NAMES = { ...names, narrator: '旁白' };
const CONNECTION_TEST = '请原样返回这一句，不加其他内容。\n<beat speaker="narrator"><display lang="zh">你好。</display></beat>';

export function visitApiBase(value) {
    let url;
    try { url = new URL(value); } catch { return ''; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return '';
    return url.href.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/i, '');
}

// Optional for local servers that support chat completions but not /models.
// Only the key entered for this temporary endpoint can be used here.
export async function listVisitModels({baseUrl, apiKey = ''}, {signal, fetchImpl = globalThis.fetch} = {}) {
    const base = visitApiBase(baseUrl);
    if (!base) throw new Error('请先填写有效的 HTTP 或 HTTPS 接口地址。');
    const headers = apiKey ? { Authorization: 'Bearer '+apiKey } : {};
    let response;
    try {
        response = await fetchImpl(base+'/models',{headers,signal,cache:'no-store',credentials:'omit'});
    } catch {
        throw new Error('无法获取模型列表。请检查地址和跨域设置，或手动填写模型名。');
    }
    if (response.status===401 || response.status===403) throw new Error('模型列表访问被拒绝，请检查 API Key。');
    if (!response.ok) throw new Error('模型列表返回 HTTP '+response.status+'，可以手动填写模型名。');
    const result = await response.json().catch(()=>null);
    const ids = Array.isArray(result?.data) ? result.data.map(item=>item?.id).filter(id=>typeof id==='string' && id.trim()) : [];
    if (!ids.length) throw new Error('没有读到可用的模型，请手动填写模型名。');
    return [...new Set(ids)].sort();
}

// The shared bridge can attach a response body, a URL or raw model text to an
// error. Only expose locally written messages and the numeric HTTP status.
function visitError(error, signal) {
    if (signal?.aborted) return new DOMException('已取消对话请求。', 'AbortError');
    if (error?.tavernRelay) return new Error('无法连接 SillyTavern。请从酒馆打开页面，或改用直连接口。');
    const message = String(error?.message || '');
    const http = /^闲聊生成失败：HTTP ([1-5]\d{2})(?:\s|$)/.exec(message);
    if (http) {
        const status = Number(http[1]);
        let hint = '请检查接口配置后重试。';
        if (status === 401 || status === 403) hint = '请检查 API 密钥和模型访问权限。';
        else if (status === 404) hint = '请检查 API 地址和模型名称。';
        else if (status === 429) hint = '请求过于频繁或可用额度不足，请稍后重试或检查额度。';
        else if (status === 408 || status === 504) hint = '接口响应超时，请稍后重试。';
        else if (status === 400 || status === 422) hint = '请确认模型名称和接口支持的请求格式。';
        else if (status >= 500) hint = '模型服务或代理暂时不可用，请稍后重试。';
        return new Error(`对话接口返回 HTTP ${status}。${hint}`);
    }
    if (message === 'missing chat settings') return new Error('请先配置对话接口和模型名称。');
    if (message === '闲聊生成超时，请重试') return new Error('等待模型回复超时，请重试或换用更快的模型。');
    if (message.startsWith('闲聊网络请求失败：')) return new Error('浏览器无法连接对话接口。请检查地址、服务状态和跨域设置。');
    if (error instanceof SyntaxError) return new Error('接口未返回有效的 JSON。请确认地址指向兼容 Chat Completions 的接口。');
    if (error?.finishReason === 'length') return new Error('回复达到长度上限，未能生成完整对话。请检查模型的输出限制。');
    if (message === 'unexpected speaker' || message === 'incomplete visit dialogue') {
        return new Error('模型回复中的说话人与当前场景不符，请重试。');
    }
    if (error?.rawText === '') return new Error('接口已响应，但没有返回对话内容。请检查模型和接口格式。');
    if (typeof error?.rawText === 'string' || message === 'invalid Beat response') {
        return new Error('接口已响应，但回复不符合 Beat 对话格式。请重试或更换模型。');
    }
    return new Error('对话请求失败，请重试。');
}

// Only a three-person conversation has more than one possible listener.
function listenerFor(look, speaker, group) {
    if (!group) return 'player';
    if (look === 'all') return 'all';
    const id = beatActorId(look);
    return id !== speaker && (id === 'fktn' || id === 'hmsz') ? id : 'player';
}

function visitPrompt({ location, kind, text, history, minutes, affection = 100, together, activity }, audience) {
    const courtyard = location === 'courtyard';
    const group = audience === 'both';
    const lead = kind === 'arrival' || audience === 'hmsz' ? 'hmsz' : 'fktn';
    const now = kind === 'opening' ? START : kind === 'arrival' ? LAST_SEEN + SEARCH_AFTER
        : START + Math.max(0, Math.floor(Number(minutes) || 0));
    const approach = greeting(affection);
    const warm = approach === 'run';
    const friendly = approach === 'walk';
    const mood = warm ? '琴音对制作人的好感已满，见到他会很开心，话里透出亲近和一点小得意。'
        : friendly ? '琴音熟悉制作人，态度自然友好，保留分寸。'
            : '琴音和制作人还不太熟，回应礼貌而克制。';
    const lines = [
        '[HATSU_OUTPUT_MODE:BEAT_CHAT]',
        `初星学园${courtyard ? '中庭' : '教室'}，${clock(now)}。玩家是制作人，正式担当只有秦谷美铃。藤田琴音并未签约。`,
    ];
    if (courtyard) {
        lines.push('琴音和美铃原本就在中庭各自活动。制作人走近后主动搭话。接住眼前的话题，语气轻松自然，只有正在交谈的人能回应。');
    } else if (!together || kind === 'arrival') {
        lines.push(`${clock(LAST_SEEN)} 和美铃分开时，制作人说只来教室一小会儿。`);
    }
    if (audience !== 'hmsz') lines.push(mood, `藤田琴音：${SANDBOX_IDOL_CORES.藤田琴音}`);
    if (audience !== 'fktn') lines.push(`秦谷美铃：${SANDBOX_IDOL_CORES.秦谷美铃}`);
    if (group) {
        lines.push('本次交谈有制作人、藤田琴音和秦谷美铃三人。只参考三人共同听过的对话，不猜测或复述任何私聊。');
    } else if (together) {
        const other = audience === 'fktn' ? NAMES.hmsz : NAMES.fktn;
        const distance = courtyard ? `${other}在中庭另一处` : `${other}在教室另一处`;
        lines.push(`${courtyard ? '' : '美铃已经进过教室。'}此刻制作人只和${NAMES[audience]}单独交谈。${distance}，听不见这段话，不能插话、旁听或隔空回应。只允许 speaker="${NAMES[audience]}"，选项也只对她说。`);
    } else {
        lines.push('只有琴音和制作人在场。美铃不在，不让她出声或提前进门。');
    }
    // Both prefetched scenes must remain usable even after the player changes the subject.
    if (kind === 'opening') {
        const action = warm ? '起身小跑来迎接' : friendly ? '起身走来打招呼' : '留在椅子上抬头回应';
        lines.push(`制作人进门，原本坐着玩手机的琴音${action}。只写琴音的 1 到 2 句开场白，给制作人留出接话的机会。`);
    } else if (kind === 'arrival') {
        lines.push('美铃来教室寻找制作人，进门看见制作人和琴音。先由美铃开口，再由琴音回答。只写这次见面，2 到 3 句。不要假定两人刚才在做什么，别猜话题、具体位置、姿势、物品或手机消息。');
    } else {
        lines.push(group
            ? '三人对话写 2 到 4 句。让美铃和琴音都回应，也可以互相接话。'
            : `${NAMES[lead]}顺着制作人的话回应 1 到 3 句。`);
        if (!courtyard) lines.push('不要重复进门或初次招呼。');
        if (activity) lines.push('这次搭话前的现场情况，仅在话题相关时自然回应。'+activity);
        const turns = visibleVisitHistory(history, audience, together).slice(-20);
        if (turns.length) lines.push('【交谈者听过的对话，仅供回忆】');
        for (const turn of turns) {
            if (!Object.hasOwn(NAMES, turn.id)) continue;
            let speaker = NAMES[turn.id];
            if (turn.id === 'fktn' || turn.id === 'hmsz') {
                const to = listenerFor(turn.to, turn.id, turn.audience === 'both');
                speaker += `对${to === 'all' ? '在场两人' : NAMES[to]}说`;
            }
            const scope = turn.audience === 'both' ? '三人' : '单聊';
            lines.push(`[${scope}] ${speaker}：${String(turn.text || '').trim().slice(0, 500)}`);
        }
    }
    const exampleCue = kind === 'opening' ? (warm ? 'glad' : friendly ? 'ojigi' : 'ask')
        : kind === 'arrival' ? 'anshin' : 'talk';
    lines.push(
        '只写在场偶像的口语短句，不替制作人发言。不要报时、描述走位、输出状态变化或跳转地点。',
        '每句偶像台词在同一个 <beat> 内写 speaker、cue 和 look。speaker 用完整中文名，日语只写对应的配音台词。',
        visitCuePrompt,
        '每句按说话意图选一个 cue。平常聊天用 talk，提问、点头或情绪转折时换成贴切的动作。连续说下去且动作不变时可用 keep 延续同一人的上一拍，首句要选具体动作。不要写移动、训练、道具动作或文件名。',
        'talk 类动作可以用 face="neutral"、face="happy" 等表情。成套动作自带表情，keep 保留表情，两者都省略 face。动作写在属性里，台词里只写角色说出口的话。',
        '每句偶像台词必须在同一个 <beat> 标签上写 look，表示此句说给谁听。按实际听者选择，不能根据台词中提到的人名猜测。听者变化时另起一句。',
        group
            ? '对制作人说用 look="camera"，对另一位偶像说用 look="藤田琴音" 或 look="秦谷美铃"，同时对另外两人说用 look="all"。不能对自己说。例如琴音问美铃「制作人也想听，你愿意唱吗？」时用 look="秦谷美铃"。'
            : `此刻${NAMES[lead]}只对制作人说话，每句都写 look="camera"。`,
        `<beat speaker="${NAMES[lead]}" look="camera" cue="${exampleCue}"${exampleCue === 'talk' ? ' face="neutral"' : ''}><display lang="zh">中文台词</display><tts lang="ja">日本語のセリフ</tts></beat>`,
        suggestedActionPrompt(),
        '选项写成制作人能直接接话的四个不同短句，贴合此刻在场的人和话题。',
    );
    if (kind === 'reply') lines.push(`玩家说：${String(text || '').trim()}`);
    return lines.join('\n');
}

function readVisitReply(source, kind, audience) {
    const group = audience === 'both';
    const allowed = group ? ['fktn', 'hmsz'] : [audience];
    const result = normalizeChatReply(source, { preserveStaging: true, inheritLook: false });
    if (!result.ok) throw new Error('invalid Beat response');
    const lines = result.beats.map(beat => {
        const narrator = ['旁白', 'narrator'].includes(beat.speaker);
        const id = narrator ? 'narrator' : beatActorId(beat.speaker);
        if (!narrator && !allowed.includes(id)) throw new Error('unexpected speaker');
        return {
            id, text: beat.text, tts: narrator ? '' : beat.ttsText || '',
            ...(narrator ? {} : { to: listenerFor(beat.look, id, group) }),
            face: beat.face || 'neutral', cue: narrator ? (beat.cue || 'idle') : visitCue(beat.cue),
        };
    });
    const speakers = lines.filter(line => line.id !== 'narrator').map(line => line.id);
    if (!speakers.length || (kind === 'arrival' && (speakers[0] !== 'hmsz' || !speakers.includes('fktn')))) {
        throw new Error('incomplete visit dialogue');
    }
    return { lines, options: result.options };
}

/** Isolated preview. The caller supplies only dialogue that has actually been presented. */
export function createVisitChat({ getOverride, useFast, storage, fetchImpl = globalThis.fetch } = {}) {
    const bridge = createLocalChatBridge({ fetchImpl, timeoutMs: 150000 });
    let book;
    function settingsFor(audience) {
        const stored = readStoredFreeChatSettings(storage);
        const settings = buildSandboxChatSettings(stored, { idolName: audience === 'hmsz' ? NAMES.hmsz : NAMES.fktn });
        const override = getOverride?.();
        if (!override && useFast?.()) {
            // Explicitly selected for every turn of this visit. Only reuse a
            // credential when it belongs to the same configured endpoint.
            const fast = stored.fastApi || {};
            const baseUrl = String(fast.baseUrl || settings.baseUrl).trim();
            const proxy = normalizeTavernProxy(fast.tavernProxy || settings.tavernProxy);
            const endpoint = s => String(s).trim().replace(/\/+$/, '');
            return {
                ...settings, baseUrl, transport:normalizeChatTransport(fast.transport),
                model: String(fast.model || '').trim(),
                apiKey: fast.apiKey || (endpoint(baseUrl) === endpoint(settings.baseUrl) ? settings.apiKey : ''),
                tavernSource: fast.tavernSource || settings.tavernSource,
                tavernProxy: proxy,
                tavernPassword: fast.tavernPassword || (proxy === normalizeTavernProxy(settings.tavernProxy) ? settings.tavernPassword : ''),
                requestProtocol: fast.requestProtocol === 'inherit' ? settings.requestProtocol : 'standard',
            };
        }
        if (!override) return settings;
        // Never forward the saved credential to a temporary endpoint, even when its key is blank.
        return {
            ...settings, transport: 'openai', requestProtocol: 'standard',
            baseUrl: String(override.baseUrl || '').trim(), model: String(override.model || '').trim(),
            apiKey: String(override.apiKey || '').trim(),
        };
    }
    return {
        ready() {
            try { return chatTransport(settingsFor()).ready; } catch { return false; }
        },
        async testConnection({ signal } = {}) {
            const start = performance.now();
            try {
                signal?.throwIfAborted();
                const settings = settingsFor();
                if (!chatTransport(settings).ready) throw new Error('missing chat settings');
                // Keep the transport, but do not load a preset, profile, lore or past turns.
                const { transport, baseUrl, model, apiKey, tavernSource, tavernProxy, tavernPassword } = settings;
                await bridge.send(CONNECTION_TEST, {
                    settings: { transport, baseUrl, model, apiKey, tavernSource, tavernProxy, tavernPassword },
                    requestProtocol: 'standard', useWorldbook: false, useHistory: false, silent: true,
                    signal, timeoutMs: 30000, maxTokens: 128,
                });
                signal?.throwIfAborted();
                return { ok: true, elapsedMs: Math.round(performance.now() - start) };
            } catch (error) {
                throw visitError(error, signal);
            }
        },
        async generate(input = {}) {
            const { kind, signal } = input;
            const courtyard = input.location === 'courtyard';
            if (courtyard) input = { ...input, together:true };
            const audience = kind === 'arrival' ? 'both' : visitAudience(kind === 'reply' && input.together, input.audience);
            try {
                signal?.throwIfAborted();
                if (courtyard ? kind !== 'reply' : !['opening', 'reply', 'arrival'].includes(kind)) throw new Error('invalid visit kind');
                const settings = settingsFor(audience);
                if (!chatTransport(settings).ready) throw new Error('missing chat settings');
                book ??= loadTavernWorldbook('初星学园', fetchImpl).catch(() => []);
                settings.worldbookEntries = await book;
                signal?.throwIfAborted();
                settings.kotonePreset = readKotonePreset(storage);
                settings.systemPrompt = [
                    settings.systemPrompt === DEFAULT_SANDBOX_CHAT_PROMPT ? '' : settings.systemPrompt,
                    `你负责初星学园${courtyard ? '中庭' : '教室'}的一段现场对话。按本轮的在场名单分别演绎每位偶像。角色关系和场景以本轮信息为准。`,
                ].filter(Boolean).join('\n');
                const reply = await bridge.send(visitPrompt(input, audience), {
                    settings, signal, useHistory: false, silent: true,
                });
                signal?.throwIfAborted();
                return readVisitReply(reply.rawText, kind, audience);
            } catch (error) {
                throw visitError(error, signal);
            }
        },
    };
}
