/**
 * 初星学园 · 自由沙盒模式前端入口（Phase 1 MVP）。
 * 复用 BeatPlayerApp（含 Staging v2）、交互式学园/城市地图、L1 原作作息表与本地聊天桥接。
 */
import { BeatPlayerApp } from '../beat-player.js?v=20261209-single-cam-fix-v1';
import { setLivePictureOptions } from '../live-portrait.js?v=20261209-egao2-lipsync-v1';
import { beatStageHint, createLocalChatBridge, normalizeChatReply, suggestedActionPrompt } from '../beat-chat.js?v=20261209-st-sync-v1';
import { applyFishTtsSettings, fishTtsStatus, resolveFishTtsSettings } from '../free-chat-tts.js?v=20261107-tts-domain-v1';
import { createSandboxStBridge, isSillyTavernHost } from './sandbox-st-bridge.js?v=20261209-st-timeout-fix-v1';
import { SANDBOX_CHAT_SETTINGS_KEY, buildSandboxChatSettings, mergeStoredChatSettings, readStoredFreeChatSettings } from './sandbox-chat.js?v=20261209-producer-profile-v1';
import { SANDBOX_PICTURE_KEY, applyPictureTaaToggle, normalizeSandboxPicture } from './sandbox-picture.js?v=20261105-floor-ssr-v1';
import { loadTavernWorldbook } from '../worldbook-scan.js';
import { SANDBOX_LOCATIONS, getSandboxLocation, locationAreaFor, locationAreaPlaces, sandboxLocationBackground } from './sandbox-world.js?v=20261125-scenes-v2';
import { CITY_MAP_VIEW, renderSandboxMap } from './sandbox-map.js?v=20261028-field-garden-v1';
import { resolveSandboxCampusPresence } from './sandbox-presence.js?v=20261203-orders-idol-v1';
import { debutLiveLaunchSpec } from './sandbox-calendar.js?v=20261202-calendar-time-v1';
import {
  APARTMENT_LOCATION_ID,
  FREE_SANDBOX_CAST,
  MAX_COMPANIONS,
  STORY_MEMORY_WINDOW,
  advanceFreeMinutes,
  appendStoryTurn,
  applyWorldDelta,
  attemptConfession,
  buildFreeSandboxContext,
  buildStorySummaryPrompt,
  buyFreeOutfit,
  canStartCohabitation,
  canonicalFreeIdolId,
  canonicalFreeLocationId,
  clearFreeSandboxSave,
  commitStorySummary,
  createFreeSandboxState,
  defaultL1Locations,
  deleteFreeSaveSlot,
  equipFreeOutfit,
  evaluateFirstLiveReadiness,
  formatFreeClock,
  listFreeSaveSlots,
  loadFreeSandboxFromSlot,
  markFirstLiveCleared,
  normalizeProducerProfile,
  parseFreeSandboxImport,
  parseWorldDelta,
  peopleAtFreeLocation,
  performLocationActivity,
  pinPresentActors,
  readFreeSandboxSave,
  relationTierFor,
  resolveFreeWorldLocations,
  resolveLocationIntent,
  saveFreeSandboxToSlot,
  scheduleIdolMeeting,
  serializeFreeSandboxExport,
  sleepToNextDay,
  stripWorldDelta,
  travelMinutesBetween,
  updateProducerProfile,
  weatherForDay,
  weekdayForDay,
  writeFreeSandboxSave,
  archiveSnsPost,
} from './sandbox-free-core.js?v=20261209-l2-schedules-v1';
import { OUTFIT_GROUPS, SHOP_ITEMS } from './sandbox-shop-catalog.js?v=20261203-misuzu-v1';
import { injectCostume, setLocalOutfitsAvailable, shopItem, shopItemsFor } from './sandbox-shop.js?v=20261202-force-costume-v1';
import {
  listRelationsForGraph,
  relationIdolLabel,
  relationIdolShort,
} from './sandbox-free-relations.js?v=20261208-free-relations-v2';
import {
  DAILY_SIDE_QUEST_TARGET,
  SCOUT_PROFILES,
  abandonQuest,
  activateQuest,
  buildConfessionScenePrompt,
  buildDailyQuestBatchPrompt,
  buildQuestArchitectPrompt,
  buildQuestScenePrompt,
  completeQuestStep,
  countOpenSideQuests,
  discoverQuestsAtLocation,
  ensureBondBreakthroughQuests,
  parseDailyQuestBatch,
  questSnsPosts,
  readyQuestStepsHere,
  relocateQuestActors,
  replenishDailySideQuests,
  resolveQuestEarly,
  startCohabitationQuest,
  startScoutQuest,
  syncAllActiveQuestSchedules,
  validateQuestBlueprint,
} from './sandbox-free-quests.js?v=20261209-dual-affection-bond-v1';
import { installSandboxResponsiveLayout } from './sandbox-layout.js?v=20261029-desktop-layout-v3';
import {
  dismissGuide,
  guideActive,
  guideSteps,
  idolWhereabouts,
  markGuide,
  markIntroSeen,
  nextGuideStep,
  openingScript,
} from './sandbox-free-guide.js?v=20261209-asari-intro-v2';
import { TAVERN_SOURCES, chatTransport, normalizeChatTransport, normalizeTavernProxy, normalizeTavernSource } from '../chat-transport.js?v=20261209-st-sync-v1';
import { PHONE_IDOL_PROFILES, addPhoneFriend, mountSandboxPhone, normalizePhoneState } from './sandbox-phone.js?v=20261208-free-phone-v1';
import { mountPhoneNotifier } from './sandbox-phone-notify.js?v=20261208-phone-notify-v1';

const $ = (id) => document.getElementById(id);
const responsiveLayout = installSandboxResponsiveLayout(document.querySelector('.sandbox-home-app'));

let tavernBook = [];
const worldbookReady = loadTavernWorldbook('初星学园')
  .then((loaded) => { tavernBook = Array.isArray(loaded) ? loaded : []; })
  .catch(() => { tavernBook = []; });

function activeLeadIdol() {
  if (!state) return null;
  const present = peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  return present[0] || null;
}

const FREE_SANDBOX_SYSTEM_PROMPT = [
  '你是「初星学园 · 自由沙盒模式」的群像演出导演，负责演绎当前真正在场的偶像角色与校园日常。',
  '严格遵守用户消息中给出的【当前正式担当】、【当前在场偶像】、【当前激活任务与关键道具事实约束】和【行为倾向】。',
  '如果【当前正式担当】写着「暂无」，说明制作人尚未签约任何担当，切勿把偶遇角色或藤田琴音默认当成已签约担当。',
  '每轮回复必须严格按以下顺序输出，严禁输出普通小说旁白段落：',
  '1. 若干个 <beat ...><display lang="zh">...</display><tts lang="ja">...</tts></beat> 演出标签；',
  '2. 另起一行输出 <choice><option>行动1</option><option>行动2</option><option>行动3</option><option>行动4</option></choice>（4 个制作人第一人称下一步行动短句，每轮必须输出，不可省略）；',
  '3. 如发生时间流逝、离场、约定、同行或好感变动，再另起一行输出 <world_delta>{...}</world_delta> JSON。',
].join('\n');

function extractLooseOptions(rawText) {
  const text = String(rawText || '');
  const block = text.match(/<(?:choice|options)\b[^>]*>([\s\S]*?)<\/(?:choice|options)>/i);
  if (!block) return [];
  return [...block[1].matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 4);
}

let lastBridgeLooseOptions = [];

function activeProducerProfile() {
  const stored = readStoredFreeChatSettings();
  const fromState = normalizeProducerProfile(state?.producerProfile);
  return normalizeProducerProfile({
    name: fromState.name || (stored.userName && stored.userName !== '制作人' ? stored.userName : ''),
    bio: fromState.bio || stored.producerProfile || '',
  });
}

function collectChatSettings() {
  const lead = activeLeadIdol();
  const stored = readStoredFreeChatSettings();
  const profile = activeProducerProfile();
  const base = buildSandboxChatSettings(stored, {
    idolName: lead?.name || '初星学园',
    worldbookEntries: tavernBook,
  });
  const profileLines = [];
  if (profile.name) profileLines.push(`制作人名称：${profile.name}`);
  if (profile.bio) profileLines.push(`制作人额外设定：${profile.bio}`);
  return {
    ...base,
    userName: profile.name || base.userName || '制作人',
    producerProfile: profileLines.join('\n'),
    systemPrompt: FREE_SANDBOX_SYSTEM_PROMPT,
  };
}

/** Combine real campus-behavior.js L1 timetable with deterministic fallback. */
function resolveRealL1(currentState) {
  const fallback = defaultL1Locations(currentState);
  try {
    const campus = resolveSandboxCampusPresence({
      day: currentState.day,
      time: { clockMinutes: currentState.clockMinutes },
      idolId: '',
    });
    for (const v of campus?.visitors || []) {
      const id = canonicalFreeIdolId(v.name);
      const loc = canonicalFreeLocationId(v.locationId);
      if (id && loc) {
        fallback[id] = { locationId: loc, activity: v.activity || '在校园内活动' };
      }
    }
  } catch {
    // Fallback already covers all idols cleanly.
  }
  return fallback;
}

const stBridge = isSillyTavernHost()
  ? createSandboxStBridge({
      onTtsConfig(config) {
        if (!config || typeof config !== 'object') return;
        applyFishTtsSettings(config, {
          persist: true,
          onError: (message) => app?.setChatStatus?.(String(message || '角色语音播放失败'), 'error'),
        });
      },
    })
  : null;

const rawLocalBridge = createLocalChatBridge({
  getSettings: collectChatSettings,
  timeoutMs: 0,
  currentDay: () => state?.day || 1,
});

const localBridge = {
  ...rawLocalBridge,
  async send(prompt, opts = {}) {
    if (stBridge) {
      const res = await stBridge.sendPrimaryPrompt(prompt, {
        system: opts?.systemPrompt || FREE_SANDBOX_SYSTEM_PROMPT,
        ...(Number(opts?.timeoutMs) > 0 ? { timeoutMs: Number(opts.timeoutMs) } : {}),
      });
      return {
        requestId: opts?.requestId || res?.requestId || `st-${Date.now()}`,
        text: res?.text || res?.rawText || '',
        rawText: res?.rawText || res?.text || '',
        isFinal: true,
      };
    }
    return rawLocalBridge.send(prompt, opts);
  },
};

function aiReady() {
  if (stBridge) return true;
  return Boolean(chatTransport(collectChatSettings()).ready);
}

async function callQuietAiText({ system = '', user = '', temperature = 0.85 } = {}) {
  if (stBridge) {
    return String(await stBridge.sendQuietPrompt(user, { system }) || '').trim();
  }
  const settings = collectChatSettings();
  const transport = chatTransport(settings);
  if (!transport.ready) throw new Error(transport.missing || '未配置 AI 接口');
  const res = await transport.fetch(transport.url, {
    method: 'POST',
    headers: transport.headers,
    body: JSON.stringify({
      model: transport.model,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: user },
      ],
      temperature,
    }),
  });
  const json = await res.json();
  return String(json?.choices?.[0]?.message?.content || '').trim();
}

let storySummaryBusy = false;
const STORY_SUMMARY_SYSTEM_PROMPT = '你是「初星自由沙盒」的剧情记忆整理员。请客观、忠实地总结给定的前情对话，严禁编造未发生的情节，只输出纯中文总结段落。';

async function maybeSummarizeStoryMemory() {
  if (storySummaryBusy || !state) return;
  const recent = state.storyMemory?.recentTurns || [];
  if (recent.length <= STORY_MEMORY_WINDOW) return;
  if (!aiReady()) return;

  const batch = recent.slice(0, STORY_MEMORY_WINDOW);
  const prompt = buildStorySummaryPrompt(batch);
  if (!prompt) return;

  storySummaryBusy = true;
  try {
    const rawSummary = await callQuietAiText({
      system: STORY_SUMMARY_SYSTEM_PROMPT,
      user: prompt,
      temperature: 0.6,
    });
    const summaryText = stripWorldDelta(rawSummary)
      .replace(/<(?:beat|choice|options)\b[\s\S]*$/i, '')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (summaryText && state) {
      state = writeFreeSandboxSave(commitStorySummary(state, { count: STORY_MEMORY_WINDOW, summaryText }));
    }
  } catch {
    // Retry automatically on a later turn if summarization fails.
  } finally {
    storySummaryBusy = false;
  }
}

function recordStoryTurn({ kind = 'chat', playerText = '', rawReply = '' } = {}) {
  if (!state || !rawReply) return;
  state = appendStoryTurn(state, { kind, playerText, rawReply });
  state = writeFreeSandboxSave(state);
  if ((state.storyMemory?.recentTurns?.length || 0) > STORY_MEMORY_WINDOW) {
    void maybeSummarizeStoryMemory();
  }
}

function applyDeltaQuestProgress(currentState, delta) {
  if (!delta || typeof delta !== 'object') return { state: currentState, resolvedTitles: [], advancedTitles: [] };
  let next = currentState;
  const resolvedTitles = [];
  const advancedTitles = [];
  if (Array.isArray(delta.quest_resolve)) {
    for (const ref of delta.quest_resolve) {
      const res = resolveQuestEarly(next, ref);
      if (res.completed && res.quest) {
        next = res.state;
        resolvedTitles.push(res.quest.title);
      }
    }
  }
  if (Array.isArray(delta.quest_advance)) {
    for (const ref of delta.quest_advance) {
      const key = String(ref || '').trim();
      const target = (next.quests || []).find((q) => q.status === 'active' && (q.id === key || q.title === key || q.title.includes(key) || key.includes(q.title)));
      if (!target) continue;
      const res = completeQuestStep(next, target.id);
      if (res.quest) {
        next = res.state;
        if (res.completed) resolvedTitles.push(res.quest.title);
        else advancedTitles.push(res.quest.title);
      }
    }
  }
  return { state: next, resolvedTitles, advancedTitles };
}

let pendingPlayerText = '';
let pendingAutoMoveTarget = null;
let pendingRetryAction = null;

function clearRetryBar() {
  pendingRetryAction = null;
  const bar = $('sandboxRetryBar');
  if (!bar) return;
  bar.hidden = true;
}

function showRetryBar({ text = 'AI 回复失败，可以重试。', retry = null, fallback = null } = {}) {
  const bar = $('sandboxRetryBar');
  if (!bar || typeof retry !== 'function') return;
  pendingRetryAction = { retry, fallback };
  const textEl = bar.querySelector('[data-retry-text]');
  const fallbackBtn = bar.querySelector('[data-retry-fallback]');
  if (textEl) textEl.textContent = String(text || 'AI 回复失败，可以重试。');
  if (fallbackBtn) fallbackBtn.hidden = typeof fallback !== 'function';
  bar.hidden = false;
}

$('sandboxRetryBar')?.querySelector('[data-retry-run]')?.addEventListener('click', () => {
  const act = pendingRetryAction?.retry;
  clearRetryBar();
  if (typeof act === 'function') void act();
});

$('sandboxRetryBar')?.querySelector('[data-retry-fallback]')?.addEventListener('click', () => {
  const act = pendingRetryAction?.fallback;
  clearRetryBar();
  if (typeof act === 'function') void act();
});

function clearMovePicker() {
  pendingAutoMoveTarget = null;
  const bar = $('freeMovePickerBar');
  if (!bar) return;
  bar.hidden = true;
  bar.replaceChildren();
}

function showAmbiguousMovePicker(areaLabel, candidates = []) {
  const bar = $('freeMovePickerBar');
  if (!bar || !candidates.length) return;
  bar.hidden = false;
  bar.replaceChildren();
  const label = document.createElement('span');
  label.textContent = `要去「${areaLabel}」的哪一处？`;
  bar.append(label);
  for (const cand of candidates.slice(0, 6)) {
    const people = peopleAtFreeLocation(state, cand.locationId, { l1Resolver: resolveRealL1 });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = people.length
      ? `${cand.label}（${people.map((p) => p.entry.short).join('、')}）`
      : cand.label;
    btn.addEventListener('click', () => {
      clearMovePicker();
      moveToLocation(cand.locationId);
    });
    bar.append(btn);
  }
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'is-dismiss';
  dismissBtn.textContent = '取消';
  dismissBtn.addEventListener('click', clearMovePicker);
  bar.append(dismissBtn);
}

const bridge = {
  requestContext: (...args) => localBridge.requestContext(...args),
  historyFor: (name) => localBridge.historyFor(name),
  clear: (name) => localBridge.clear(name),
  dispose: () => localBridge.dispose(),
  async send(prompt, options) {
    await worldbookReady;
    clearMovePicker();
    app.preserveChatBackground = false;
    const talkingTo = peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
    const payload = await localBridge.send(prompt, { ...options, useHistory: false, timeoutMs: 0 });
    if (talkingTo.length) guideTick('talk');
    const raw = payload?.rawText || payload?.text || '';
    const parsed = parseWorldDelta(raw);
    const prevLocation = state.currentLocationId;
    const rawMoveVal = parsed.ok ? (parsed.delta?.move_with ?? parsed.delta?.move_intent) : null;
    const rawMoveStr = typeof rawMoveVal === 'string' ? rawMoveVal : (rawMoveVal?.location || rawMoveVal?.locationId || '');
    const moveIntent = resolveLocationIntent(rawMoveStr);
    const exactMoveTarget = moveIntent.kind === 'exact' && moveIntent.locationId !== prevLocation
      ? getSandboxLocation(moveIntent.locationId)
      : null;
    const targetBg = exactMoveTarget ? locationBackgroundNow(exactMoveTarget.id) : '';
    const switchedInReply = Boolean(exactMoveTarget && targetBg && raw.includes(targetBg));

    // Only mutate currentLocationId immediately if the AI's beats ALREADY switched to the new background.
    // Otherwise keep the player in prevLocation while the departure beats play, and move when they click the button!
    const deltaToApply = parsed.ok
      ? (exactMoveTarget && !switchedInReply ? { ...parsed.delta, move_with: null, move_intent: null } : parsed.delta)
      : {};
    state = applyWorldDelta(state, deltaToApply, { defaultMinutes: 15 });
    if (state.currentLocationId !== prevLocation) {
      const disc = discoverQuestsAtLocation(state, state.currentLocationId);
      state = disc.state;
      guideTick('move', { quiet: true });
    }
    const questProg = applyDeltaQuestProgress(state, parsed.ok ? parsed.delta : null);
    state = questProg.state;
    const bondCheck = ensureBondBreakthroughQuests(state);
    state = bondCheck.state;
    state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
    state = writeFreeSandboxSave(state);
    recordStoryTurn({ kind: 'chat', playerText: app.chatState?.lastText || pendingPlayerText || '', rawReply: raw });
    renderHud();

    if (switchedInReply && state.currentLocationId !== prevLocation) {
      app.preserveChatBackground = true;
      app.setChatStatus(`已随剧情移动至「${getSandboxLocation(state.currentLocationId).label}」`);
    } else if (exactMoveTarget) {
      // Departure beats play on the current background first; once they finish,
      // app.onScriptEnd automatically walks into exactMoveTarget with zero button click!
      app.preserveChatBackground = false;
      pendingAutoMoveTarget = exactMoveTarget;
      app.setChatStatus(`正在动身前往「${exactMoveTarget.label}」…`);
    } else if (moveIntent.kind === 'ambiguous') {
      showAmbiguousMovePicker(moveIntent.areaLabel, moveIntent.candidates);
      app.setChatStatus(`请选择要前往「${moveIntent.areaLabel}」的哪一处`);
    } else if (questProg.resolvedTitles.length) {
      app.setChatStatus(`任务「${questProg.resolvedTitles.join('、')}」已提前完成！`);
    } else if (questProg.advancedTitles.length) {
      app.setChatStatus(`任务「${questProg.advancedTitles.join('、')}」已推进至下一步！`);
    } else if (bondCheck.created.length) {
      app.setChatStatus(`新羁绊突破任务已投递：${bondCheck.created.map((q) => q.title).join('、')}`);
    } else if (parsed.ok && Array.isArray(parsed.delta?.relation_deltas) && parsed.delta.relation_deltas.length) {
      const first = parsed.delta.relation_deltas[0];
      const pair = Array.isArray(first?.pair) ? first.pair : [first?.a, first?.b];
      if (pair?.[0] && pair?.[1]) app.setChatStatus(`偶像关系变动：${pair[0]} ↔ ${pair[1]}`);
    }
    const cleanText = stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, '').trim();
    lastBridgeLooseOptions = extractLooseOptions(raw);
    return { ...payload, text: cleanText, rawText: cleanText };
  },
};

const app = new BeatPlayerApp(document, { loadSample: false, chatBridge: bridge });
const syncViewport = () => {
  responsiveLayout.refresh();
  placeGuideCard();
  const resize =() => app.director?.allEntries?.()?.forEach((e) => e?.player?.resize?.());
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(resize);
  else resize();
};
window.addEventListener('resize', syncViewport, { passive: true });
app.inlineChat = true;
app.chatStaging = true;
app.preserveChatStaging = true;
app.chatReplyTokens = 6000;
app.chatReplyTimeoutMs = 0;
app.suggestActions = true;
app.onSuggestedActions = (options) => {
  const resolved = Array.isArray(options) && options.length ? options : lastBridgeLooseOptions;
  lastBridgeLooseOptions = [];
  rememberSuggestedActions(resolved);
};
app.onScriptEnd = () => {
  const target = pendingAutoMoveTarget;
  if (!target) return;
  pendingAutoMoveTarget = null;
  moveToLocation(target.id, { skipDeparture: true });
};
app.onChatSending = () => clearRetryBar();
app.onChatFailed = ({ text, error }) => {
  const retryText = String(text || pendingPlayerText || '').trim();
  if (!retryText) return;
  showRetryBar({
    text: `回复失败：${error?.message || error || '请重试'}`,
    retry: () => app.sendChatMessage(retryText, { retry: true }),
  });
};

applyFishTtsSettings(resolveFishTtsSettings(), {
  onError: (message) => app.setChatStatus(String(message || '角色语音播放失败'), 'error'),
});

let state = readFreeSandboxSave();
let setupStartMode = 'encounter';
let setupPickedIdol = 'fktn';
let setupRomanceMode = 'monogamy';
let mapMode = 'campus';
let mapView = null;
let rosterFilter = 'all';
let relFocusIdolId = '';
let relSelectedKey = '';

function locationBackgroundNow(locationId = state.currentLocationId) {
  const loc = getSandboxLocation(locationId);
  return sandboxLocationBackground(loc, state.clockMinutes);
}

app.resolveChatBackground = () => locationBackgroundNow();
app.selectedChatIdol = () => {
  const lead = activeLeadIdol();
  return lead ? { id: lead.idolId, name: lead.name } : { id: 'narrator', name: '在场角色' };
};
app.chatContext = () => buildFreeSandboxContext(state, { l1Resolver: resolveRealL1, playerText: pendingPlayerText });
const rawSendChatMessage = app.sendChatMessage.bind(app);
app.sendChatMessage = (value, options) => {
  pendingPlayerText = String(value ?? $('chatInput')?.value ?? '').trim();
  clearMovePicker();
  return rawSendChatMessage(value, options);
};
app.idolPresent = () => peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 }).length > 0;
// In beat-chat.js, `company: true` means "produced idol is ABSENT, forbid her from speaking"
// (Produce-mode visitor branch). Free Sandbox never uses that branch: all present idols can speak.
app.companyPresent = () => false;
app.rewriteReplySource = (source) => stripWorldDelta(source);

function activeCostumeFor(idolName) {
  const itemId = state?.wardrobe?.wearing?.[idolName];
  const item = itemId ? shopItem(itemId) : null;
  const raw = String(item?.costume || 'Default').replace(/^outfit:/i, '').trim();
  return raw || 'Default';
}

const parseScriptRaw = app.parseScript.bind(app);
app.parseScript = (source = app.elements.script.value) => {
  const wearing = state?.wardrobe?.wearing || {};
  const defaults = {};
  let nextSource = source;
  for (const [idolName, itemId] of Object.entries(wearing)) {
    const item = shopItem(itemId);
    const costume = String(item?.costume || '').replace(/^outfit:/i, '').trim();
    if (!costume || costume === 'Default') continue;
    defaults[idolName] = costume;
    nextSource = injectCostume(nextSource, idolName, costume, { force: true });
  }
  app.defaultCostumes = defaults;
  return parseScriptRaw(nextSource);
};

// Probe exported game outfits (outfit:<key>) just like Produce mode.
setLocalOutfitsAvailable(false);
{
  const probeItem = SHOP_ITEMS.find((item) => String(item.costume || '').startsWith('outfit:'));
  const probeKey = probeItem ? String(probeItem.costume).slice('outfit:'.length) : '';
  const applyAvailable = (ok) => {
    setLocalOutfitsAvailable(Boolean(ok));
    if (ok && !$('freeClothingDialog')?.hidden) renderClothingShopModal();
  };
  fetch(new URL('../outfit-manifest.json', import.meta.url), { method: 'HEAD' })
    .then((res) => {
      if (res.ok) { applyAvailable(true); return; }
      if (!probeKey) { applyAvailable(false); return; }
      return fetch(new URL(`../outfits/${encodeURIComponent(probeKey)}/model.glb`, import.meta.url), { method: 'HEAD' })
        .then((r) => applyAvailable(r.ok))
        .catch(() => applyAvailable(false));
    })
    .catch(() => applyAvailable(false));
}

function escapeXml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function presentLocationScene(arrivalNote = '') {
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const present = peopleAtFreeLocation(state, loc.id, { l1Resolver: resolveRealL1 });
  const beats = [];
  if (!present.length) {
    beats.push(`<beat speaker="旁白" cue="talk" look="camera" position="center" background="${escapeXml(bg)}" shot="wide" wait="none"><display lang="zh">${escapeXml(arrivalNote || `来到了${loc.label}。此刻这里很安静，没有其他偶像。`)}</display></beat>`);
  } else {
    const names = present.map((p) => p.name).join('、');
    const first = present[0];
    const scene = present.length === 1
      ? `${first.name}正在${loc.label}（${first.activity}）。`
      : `${loc.label}里有 ${names} 在场。`;
    // System notes (time spent, a new quest) are the narrator's, never the idol's line; the
    // idols are on stage (scene cast pre-enters) and only gesture until the player talks.
    beats.push(`<beat speaker="旁白" cue="talk" look="camera" position="center" background="${escapeXml(bg)}" shot="medium" wait="none"><display lang="zh">${escapeXml(arrivalNote ? `${arrivalNote}${scene}` : scene)}</display></beat>`);
    for (const extra of present.slice(0, 3)) {
      beats.push(`<beat speaker="${escapeXml(extra.name)}" cue="idle" face="neutral" look="camera" background="${escapeXml(bg)}" shot="medium" wait="none"><display lang="zh">……</display></beat>`);
    }
  }
  const script = beats.join('\n');
  void playScript(script, { autoplay: false });
}

let sceneToken = 0;

/**
 * Compile `script` and show its first Beat once resources are ready. A resource retry swaps
 * app.preloadPromise mid-load, so wait for whichever promise is current; a newer scene (another
 * playScript call) cancels this one.
 */
async function playScript(script, { autoplay = false } = {}) {
  const token = ++sceneToken;
  app.stop();
  app.elements.script.value = script;
  app.compile({ silent: true });
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const pending = app.preloadPromise;
    const ready = await Promise.resolve(pending).catch(() => false);
    if (token !== sceneToken) return;
    if (pending !== app.preloadPromise) continue;
    if (ready) await app.goTo(0, { autoplay });
    return;
  }
}

function rememberSuggestedActions(options) {
  const saved = Array.isArray(options)
    ? options.map((item) => String(item || '').trim().slice(0, 80)).filter(Boolean).slice(0, 4)
    : [];
  if (state) {
    const current = Array.isArray(state.suggestedActions) ? state.suggestedActions : [];
    const same = current.length === saved.length && current.every((item, index) => item === saved[index]);
    if (!same) state = writeFreeSandboxSave({ ...state, suggestedActions: saved });
  }
  renderSuggestedActions();
}

function renderSuggestedActions() {
  const options = Array.isArray(state?.suggestedActions) ? state.suggestedActions : [];
  const button = $('sandboxSuggestBtn');
  const panel = $('sandboxSuggestPanel');
  if (button) button.classList.toggle('is-ready', options.length > 0);
  if (!panel) return;
  panel.replaceChildren();
  if (!options.length) {
    const note = document.createElement('p');
    note.textContent = '这一段还没有下一步选项。';
    panel.append(note);
    return;
  }
  for (const option of options) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = option;
    item.addEventListener('click', () => {
      panel.hidden = true;
      button?.setAttribute('aria-expanded', 'false');
      const input = $('chatInput');
      if (input && !input.disabled) {
        input.value = option;
        input.focus();
      }
    });
    panel.append(item);
  }
}

function renderHud() {
  if (!state) return;
  renderSuggestedActions();
  const wd = weekdayForDay(state.day);
  const weather = weatherForDay(state.day);
  const loc = getSandboxLocation(state.currentLocationId);
  const producedCount = Object.values(state.roster || {}).filter((r) => r.isProduced).length;

  $('freeDay').textContent = String(state.day);
  $('freeWeekday').textContent = wd.label;
  $('freeWeather').textContent = weather.label;
  $('freeClock').textContent = formatFreeClock(state.clockMinutes);
  $('freeEnergy').textContent = `${state.energy}/${state.maxEnergy}`;
  $('freeCoins').textContent = String(state.coins);
  $('freeProducedCount').textContent = String(producedCount);
  $('freeSceneLabel').textContent = `${loc.label} · ${formatFreeClock(state.clockMinutes)}`;
  $('freePlaceName').textContent = loc.label;

  const activeQuests = (state.quests || []).filter((q) => q.status === 'active');
  setBadge('freeQuestBadge', activeQuests.length);
  renderPhoneBadge();
  freePhone?.refresh?.();
  // Night or low energy: the rest button glows so a new player finds the way into day 2.
  $('freeSleepBtn').classList.toggle('is-suggested', state.clockMinutes >= 20 * 60 || state.energy <= 20);

  const bar = $('freePresentBar');
  const present = peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  const compIds = new Set((state.companions || []).map((c) => c.idolId));
  bar.replaceChildren();
  if (!present.length) {
    const empty = document.createElement('span');
    empty.className = 'free-actor-chip';
    empty.textContent = '这里没有其他偶像，打开右侧「地图」去别处看看';
    bar.append(empty);
  } else {
    for (const p of present) {
      const chip = document.createElement('span');
      chip.className = 'free-actor-chip';
      const tier = relationTierFor(p.entry);
      const isComp = compIds.has(p.idolId);
      const roleTag = p.entry.isProduced ? '担当' : tier.label;
      const bondText = p.entry.isProduced ? ` · 羁绊${p.entry.bond ?? 0}/${p.entry.bondCap ?? p.entry.unlockedCap ?? 20}` : '';
      chip.innerHTML = `<strong>${escapeXml(p.name)}</strong><span class="is-tag">${escapeXml(roleTag)} · 好感${p.entry.affection}${bondText}</span>`;

      const compBtn = document.createElement('button');
      compBtn.type = 'button';
      compBtn.textContent = isComp ? '结束同行' : '邀同行';
      compBtn.addEventListener('click', () => toggleCompanion(p.idolId));
      chip.append(compBtn);

      if (!p.entry.isProduced) {
        const scouting = (state.quests || []).some((q) => q.id === `scout_${p.idolId}` && q.status === 'active');
        const recBtn = document.createElement('button');
        recBtn.type = 'button';
        recBtn.textContent = scouting ? '劝诱中' : '劝诱';
        recBtn.title = '邀请她成为你的担当';
        recBtn.disabled = scouting;
        recBtn.addEventListener('click', () => {
          const started = startScoutQuest(state, p.idolId);
          if (!started.ok) return;
          state = writeFreeSandboxSave(started.state);
          app.setChatStatus(`已向 ${p.name} 发起担当劝诱！在右侧选择你打动她的方式。`);
          guideTick('bond', { quiet: true });
          renderHud();
        });
        chip.append(recBtn);
      } else {
        const liveStatus = evaluateFirstLiveReadiness(p.entry);
        if (liveStatus.ready && !liveStatus.cleared) {
          const liveBtn = document.createElement('button');
          liveBtn.type = 'button';
          liveBtn.textContent = '开启初 Live';
          liveBtn.addEventListener('click', () => openFirstLiveModal(p.idolId));
          chip.append(liveBtn);
        }
      }

      if (present.length === 1 && !p.entry.isLover && !p.entry.cohabiting && (Number(p.entry.affection) || 0) >= 45) {
        const confBtn = document.createElement('button');
        confBtn.type = 'button';
        confBtn.textContent = '告白';
        confBtn.addEventListener('click', () => void runConfessionScene(p.idolId));
        chip.append(confBtn);
      } else if (canStartCohabitation(p.entry)) {
        const cohActive = (state.quests || []).some((q) => q.id === `cohabit_${p.idolId}` && q.status === 'active');
        const cohBtn = document.createElement('button');
        cohBtn.type = 'button';
        cohBtn.textContent = cohActive ? '同居筹备中' : '商量同居';
        cohBtn.disabled = cohActive;
        cohBtn.addEventListener('click', () => void runCohabitationProposalScene(p.idolId));
        chip.append(cohBtn);
      }
      bar.append(chip);
    }
  }

  placeGuideCard();
  renderActivityBar(present.map((p) => p.idolId));
  renderQuestActionBar(present.map((p) => p.idolId));
}

const FACILITY_ACTIVITIES = Object.freeze({
  vocal_room: [{ kind: 'train_Vo', label: '声乐特训 (Vo+18 · 45m · -25体力)' }],
  broadcast_room: [{ kind: 'train_Vo', label: '播音发声特训 (Vo+18 · 45m · -25体力)' }],
  dance_room: [{ kind: 'train_Da', label: '舞蹈特训 (Da+18 · 45m · -25体力)' }],
  gymnasium: [{ kind: 'train_Da', label: '体能舞蹈特训 (Da+18 · 45m · -25体力)' }],
  school_ground: [{ kind: 'train_Da', label: '户外体能特训 (Da+18 · 45m · -25体力)' }],
  visual_room: [{ kind: 'train_Vi', label: '表现力特训 (Vi+18 · 45m · -25体力)' }],
  training_room: [{ kind: 'train_Vi', label: '综合表现特训 (Vi+18 · 45m · -25体力)' }],
  home_classroom: [{ kind: 'train_Vi', label: '教室台风复盘 (Vi+18 · 45m · -25体力)' }],
  school_cafeteria: [{ kind: 'rest_meal', label: '食堂吃饭休息 (+35体力 · -150币 · 30m)' }],
  outing_cafe: [{ kind: 'rest_meal', label: '咖啡馆小憩 (+35体力 · -150币 · 30m)' }],
  outing_restaurant: [{ kind: 'rest_meal', label: '餐厅聚餐休息 (+35体力 · -150币 · 30m)' }],
  outing_sweets: [{ kind: 'rest_meal', label: '甜品店放松 (+35体力 · -150币 · 30m)' }],
  school_tearoom: [{ kind: 'rest_meal', label: '茶室喝茶歇脚 (+35体力 · -150币 · 30m)' }],
  outing_shopping_street: [{ kind: 'part_time', label: '商店街兼职协助 (+400币 · -25体力 · 60m)' }],
  outing_convenience: [{ kind: 'part_time', label: '便利店兼职 (+400币 · -25体力 · 60m)' }],
  school_store: [{ kind: 'part_time', label: '小卖部帮忙 (+400币 · -25体力 · 60m)' }],
  outing_burger: [{ kind: 'part_time', label: '快餐店打工 (+400币 · -25体力 · 60m)' }],
});

function renderActivityBar(presentIdolIds) {
  const bar = $('freeActivityBar');
  if (!bar) return;
  bar.replaceChildren();
  if (state.currentLocationId === 'outing_flagship') {
    const shopBtn = document.createElement('button');
    shopBtn.type = 'button';
    shopBtn.className = 'free-activity-btn';
    shopBtn.style.background = '#ff6b2b';
    shopBtn.style.borderColor = '#ff6b2b';
    shopBtn.textContent = '🛍️ 逛服饰店（买衣服 / 换装）';
    shopBtn.addEventListener('click', () => openClothingShop({ mode: 'shop' }));
    bar.append(shopBtn);
  }
  const actions = FACILITY_ACTIVITIES[state.currentLocationId] || [];
  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'free-activity-btn';
    btn.textContent = act.label;
    btn.addEventListener('click', () => {
      const res = performLocationActivity(state, act.kind, { presentIdolIds });
      if (!res.ok) {
        app.setChatStatus(res.reason, 'error');
        return;
      }
      state = writeFreeSandboxSave(pinPresentActors(res.state, res.state.currentLocationId, { l1Resolver: resolveRealL1 }));
      app.setChatStatus(res.summary);
      if (String(act.kind).startsWith('train_') && state.settings?.startMode === 'picked') guideTick('bond', { quiet: true });
      renderHud();
    });
    bar.append(btn);
  }
}

let activeLiveIdolId = '';
let shopMode = 'shop';
let shopIdolName = '';
let shopGroupFilter = 'all';

function openClothingShop({ mode = 'shop', idolName = '' } = {}) {
  shopMode = mode === 'wardrobe' ? 'wardrobe' : 'shop';
  const present = peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  shopIdolName = idolName || present[0]?.name || FREE_SANDBOX_CAST[0].name;
  shopGroupFilter = shopMode === 'wardrobe' ? 'owned' : 'all';
  $('freeClothingTitle').innerHTML = shopMode === 'shop'
    ? '服饰店<small>买下喜欢的衣服，首次换穿好感 +8，并会立刻穿着出现在 3D 舞台上</small>'
    : '衣柜换装<small>随时更换已购买的服装；想买新衣服请前往商场的「服饰店」</small>';
  $('freeClothingDialog').hidden = false;
  renderClothingShopModal();
}

function renderClothingShopModal() {
  const idolBar = $('freeShopIdolTabs');
  const groupBar = $('freeShopGroupTabs');
  const grid = $('freeShopGrid');
  if (!idolBar || !groupBar || !grid || !state) return;

  const presentNames = new Set(peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 }).map((p) => p.name));
  idolBar.replaceChildren();
  for (const idol of FREE_SANDBOX_CAST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `free-pill-btn${idol.name === shopIdolName ? ' is-active' : ''}`;
    btn.textContent = presentNames.has(idol.name) ? `${idol.short} · 在场` : idol.short;
    btn.addEventListener('click', () => {
      shopIdolName = idol.name;
      renderClothingShopModal();
    });
    idolBar.append(btn);
  }
  const coinPill = document.createElement('span');
  coinPill.className = 'free-shop-coins';
  coinPill.textContent = `初星币：${state.coins}`;
  idolBar.append(coinPill);

  const allOutfits = shopItemsFor(shopIdolName, 'outfit');
  const wardrobe = state.wardrobe || { owned: {}, wearing: {}, worn: [] };
  const isOwned = (item) => Boolean(item.owned || wardrobe.owned?.[item.id]);
  const wearingId = wardrobe.wearing?.[shopIdolName] || allOutfits.find((i) => i.owned)?.id || '';

  const availableGroups = new Set(allOutfits.map((i) => i.group).filter(Boolean));
  const tabs = [
    { id: 'all', label: `全部 (${allOutfits.length})` },
    { id: 'owned', label: `已拥有 (${allOutfits.filter(isOwned).length})` },
    ...OUTFIT_GROUPS.filter((g) => availableGroups.has(g.id)).map((g) => ({ id: g.id, label: g.label })),
  ];
  groupBar.replaceChildren();
  for (const t of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `free-pill-btn${shopGroupFilter === t.id ? ' is-active' : ''}`;
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      shopGroupFilter = t.id;
      renderClothingShopModal();
    });
    groupBar.append(btn);
  }

  const filtered = allOutfits.filter((item) => {
    if (shopGroupFilter === 'owned') return isOwned(item);
    if (shopGroupFilter !== 'all') return item.group === shopGroupFilter;
    return shopMode === 'wardrobe' ? isOwned(item) : true;
  });

  grid.replaceChildren();
  if (!filtered.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;color:#7a6457;font-size:13px;padding:12px;">当前分类下暂无可显示的服装。</div>';
    return;
  }

  for (const item of filtered) {
    const owned = isOwned(item);
    const wearing = wearingId === item.id;
    const card = document.createElement('div');
    card.className = `free-shop-card${wearing ? ' is-wearing' : ''}`;
    card.innerHTML = `
      <div class="free-shop-card-head">
        <strong>${escapeXml(item.name)}</strong>
        <span class="free-shop-price">${owned ? (wearing ? '穿着中' : '已拥有') : `${item.price} 币`}</span>
      </div>
      <p>${escapeXml(item.desc || '精致的演出与日常服装。')}</p>
    `;
    const btn = document.createElement('button');
    btn.type = 'button';
    if (wearing) {
      btn.textContent = '正在穿着';
      btn.disabled = true;
    } else if (owned) {
      btn.className = 'is-wear';
      btn.textContent = `给${shopIdolName.slice(-2)}换上`;
      btn.addEventListener('click', () => {
        const res = equipFreeOutfit(state, shopIdolName, item);
        if (!res.ok) {
          app.setChatStatus(res.reason, 'error');
          return;
        }
        state = writeFreeSandboxSave(res.state);
        renderHud();
        renderClothingShopModal();
        const bonus = res.firstWear && res.affectionGain > 0 ? `（首次换装好感 +${res.affectionGain}！）` : '';
        app.setChatStatus(`已为 ${shopIdolName} 换上「${item.name}」${bonus}`);
        if (presentNames.has(shopIdolName)) {
          $('freeClothingDialog').hidden = true;
          void triggerOutfitReactionScene({ action: 'equip', idolName: shopIdolName, item, firstWear: res.firstWear });
        }
      });
    } else {
      const canAfford = state.coins >= item.price && shopMode === 'shop';
      btn.textContent = shopMode === 'shop' ? `购买（${item.price} 初星币）` : '需前往服饰店购买';
      btn.disabled = !canAfford;
      btn.addEventListener('click', () => {
        const res = buyFreeOutfit(state, item);
        if (!res.ok) {
          app.setChatStatus(res.reason, 'error');
          return;
        }
        state = writeFreeSandboxSave(res.state);
        renderHud();
        renderClothingShopModal();
        $('freeClothingDialog').hidden = true;
        app.setChatStatus(`已买下「${item.name}」！`);
        void triggerOutfitReactionScene({ action: 'buy', idolName: shopIdolName, item });
      });
    }
    card.append(btn);
    grid.append(card);
  }
}

async function triggerOutfitReactionScene({ action = 'buy', idolName = '', item = null, firstWear = false } = {}) {
  if (!state || !item) return;
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const present = peopleAtFreeLocation(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  const targetHere = present.some((p) => p.name === idolName);
  const settings = collectChatSettings();
  const transport = { ready: aiReady() };
  const desc = item.desc ? `（${item.desc}）` : '';
  let script = '';

  if (transport.ready) {
    await worldbookReady;
    app.setChatStatus(action === 'equip' ? `${idolName}正在试穿「${item.name}」…` : `正在生成购买「${item.name}」后的现场回应…`, 'busy');
    const leadName = targetHere ? idolName : (present[0]?.name || '旁白');
    const situation = action === 'equip'
      ? `【服饰店/换装现场回应】${idolName}刚刚换上了「${item.name}」${desc}${firstWear ? '（这是制作人刚送给她、她第一次穿上的新衣服）' : ''}，现在正穿着这身新衣服站在制作人面前。请演出她照镜子或转个身展示新衣服的自然神态、符合角色性格的反应，以及对制作人的回应。`
      : targetHere
        ? `【服饰店买衣服回应】制作人刚刚在${loc.label}花了 ${item.price} 初星币，给在场的 ${idolName} 买下了「${item.name}」${desc}！请演出 ${idolName} 看到制作人买下这件衣服给她的惊喜/害羞/开心反应（如果现场还有其他在场偶像，也可以自然插话夸赞或起哄）。`
        : present.length
          ? `【服饰店买衣服回应】制作人在${loc.label}花了 ${item.price} 初星币，挑了一件准备送给 ${idolName} 的「${item.name}」${desc}（${idolName}本人此刻不在场）。请演出在场同行偶像（${present.map((p) => p.name).join('、')}）看到制作人给 ${idolName} 买衣服时的自然反应、评价或打趣。`
          : `【服饰店购物】制作人独自在${loc.label}花了 ${item.price} 初星币买下了一件准备送给 ${idolName} 的「${item.name}」${desc}。用 2 个简短 Beat（制作人/旁白）写出提着购物袋的心情与期待。`;

    const prompt = [
      '[HATSU_OUTPUT_MODE:BEAT_CHAT]',
      buildFreeSandboxContext(state, { l1Resolver: resolveRealL1 }),
      '',
      situation,
      beatStageHint(),
      `【强格式约束】严禁输出普通小说段落！必须全部由 3 到 5 个 <beat ...>...</beat> 标签组成，background 固定为 "${bg}"。偶像说话时 speaker 必须写偶像全名，且同时写 <display lang="zh">中文台词</display><tts lang="ja">日语台词</tts>；严禁让不在场的角色出场。`,
      targetHere || present.length
        ? `格式样例：<beat speaker="${leadName}" cue="talk" face="happy" look="camera" position="center" background="${bg}" shot="medium"><display lang="zh">诶，这件真的要买给我吗？谢谢制作人！</display><tts lang="ja">えっ、本当にこれ買ってくれるんですか？ありがとうございます、プロデューサー！</tts></beat>`
        : `格式样例：<beat speaker="制作人" cue="idle" look="camera" position="center" background="${bg}" shot="medium"><display lang="zh">这件「${item.name}」应该很适合${idolName}，下次见她时送给她吧。</display></beat>`,
      '本次买衣服/换装互动无需额外扣除大量时间（time_cost_mins 填 5 即可）。',
      suggestedActionPrompt(),
    ].join('\n');

    try {
      const reply = await localBridge.send(prompt, { useHistory: false, timeoutMs: 0, maxTokens: 4000 });
      const raw = reply?.rawText || reply?.text || '';
      const parsed = parseWorldDelta(raw);
      if (parsed.ok && parsed.delta) {
        state = applyWorldDelta(state, parsed.delta, { defaultMinutes: 5 });
        state = ensureBondBreakthroughQuests(state).state;
        state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
        state = writeFreeSandboxSave(state);
        renderHud();
      }
      const clean = stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, '');
      const norm = normalizeChatReply(clean, { background: bg, preserveStaging: true });
      if (norm.ok && norm.script) {
        script = norm.script;
        rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
        recordStoryTurn({
          kind: 'shop',
          playerText: action === 'equip' ? `让${idolName}换上了「${item.name}」` : `在${loc.label}给${idolName}买下了「${item.name}」`,
          rawReply: raw,
        });
      }
    } catch (err) {
      showRetryBar({
        text: `服饰店回应生成失败：${err?.message || err}`,
        retry: () => triggerOutfitReactionScene({ action, idolName, item, firstWear }),
      });
    }
  }

  if (!script) {
    const fallbackLine = action === 'equip'
      ? `怎么样，制作人？这件「${item.name}」合身吗？`
      : (targetHere
        ? `诶、制作人把这件「${item.name}」买给我了吗？好开心，一会儿就想试试看！`
        : `在${loc.label}买下了准备送给${idolName}的「${item.name}」。`);
    const speaker = targetHere ? idolName : '旁白';
    script = `<beat speaker="${escapeXml(speaker)}" cue="talk" face="happy" look="camera" position="center" background="${escapeXml(bg)}" shot="medium"><display lang="zh">${escapeXml(fallbackLine)}</display></beat>`;
  }

  app.stop();
  app.elements.script.value = script;
  app.compile({ silent: true });
  const preload = app.preloadPromise;
  preload?.then((ok) => {
    if (ok && app.preloadPromise === preload) return app.goTo(0, { autoplay: true });
    return undefined;
  }).catch(() => {});
  app.setChatStatus('');
}

function openFirstLiveModal(idolId) {
  const entry = state.roster?.[idolId];
  if (!entry) return;
  const spec = debutLiveLaunchSpec(idolId, activeCostumeFor(entry.name));
  activeLiveIdolId = idolId;
  $('freeLiveTitle').textContent = `${entry.name} · ${spec.title || '初次公演 3D Live'}`;
  $('freeLiveFrame').src = spec.url;
  $('freeLiveDialog').hidden = false;
}

async function runConfessionScene(idolId) {
  const res = attemptConfession(state, idolId);
  if (!res.ok) {
    app.setChatStatus(res.reason, 'error');
    return;
  }
  state = writeFreeSandboxSave(res.state);
  renderHud();
  const entry = state.roster[idolId];
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const settings = collectChatSettings();
  const transport = { ready: aiReady() };
  let script = '';

  if (transport.ready) {
    await worldbookReady;
    app.setChatStatus(`正在演出告白剧情…`, 'busy');
    try {
      const prompt = buildConfessionScenePrompt({
        entry,
        outcome: res.outcome,
        background: bg,
        placeLabel: loc.label,
        clockText: formatFreeClock(state.clockMinutes),
      });
      const reply = await localBridge.send(prompt, { useHistory: false, timeoutMs: 0, maxTokens: 4000 });
      const raw = reply?.rawText || reply?.text || '';
      const norm = normalizeChatReply(stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, ''), { background: bg, preserveStaging: true });
      if (norm.ok && norm.script) {
        script = norm.script;
        rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
        recordStoryTurn({ kind: 'confession', playerText: `向${entry.name}告白`, rawReply: raw });
      }
    } catch (err) {
      app.setChatStatus(`告白演出回退到简短版：${err?.message || err}`, 'error');
    }
  }
  if (!script) {
    const line = res.outcome === 'accepted'
      ? `……制作人，这句话我其实也等了好久。以后也请一直陪在我身边。`
      : `诶、突然说这个太犯规了啦……我很开心，不过请再多给我一点相处的时间吧。`;
    script = `<beat speaker="${escapeXml(entry.name)}" cue="talk" face="shy" look="camera" position="center" background="${escapeXml(bg)}" shot="close" camera-motion="push_in_slow"><display lang="zh">${escapeXml(line)}</display></beat>`;
  }
  app.stop();
  app.elements.script.value = script;
  app.compile({ silent: true });
  app.preloadPromise?.then((ok) => ok && app.goTo(0, { autoplay: true })).catch(() => {});
  app.setChatStatus(res.reason);
}

async function runCohabitationProposalScene(idolId) {
  const started = startCohabitationQuest(state, idolId);
  if (!started.ok) return;
  state = writeFreeSandboxSave(started.state);
  renderHud();

  const entry = state.roster?.[idolId];
  if (!entry) return;
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const settings = collectChatSettings();
  const transport = { ready: aiReady() };
  let script = '';

  if (transport.ready) {
    await worldbookReady;
    clearRetryBar();
    app.setChatStatus(`正在和${entry.name}商量同居…`, 'busy');
    const prompt = [
      '[HATSU_OUTPUT_MODE:BEAT_CHAT]',
      buildFreeSandboxContext(state, { l1Resolver: resolveRealL1 }),
      '',
      `【商量同居演出】制作人刚刚鼓起勇气向恋人 ${entry.name} 提出“要不要搬到制作人公寓一起住（同居）”的提议。`,
      `她内心其实既害羞又满怀期待，同意一起开始筹备同居生活，并自然聊起接下来要一起去「商店街」挑选成对的日用品（漱口杯、拖鞋、抱枕）以及在校园里保密的小约定。`,
      beatStageHint(),
      `【强格式约束】严禁输出普通小说段落！必须全部由 4 到 6 个 <beat ...>...</beat> 标签组成，background 固定为 "${bg}"，关键心动处可用 shot="close" 与 camera-motion="push_in_slow"。偶像说话时 speaker 必须写「${entry.name}」，且同时写 <display lang="zh">中文台词</display><tts lang="ja">日语台词</tts>。`,
      `格式样例：<beat speaker="${entry.name}" cue="talk" face="shy" look="camera" position="center" background="${bg}" shot="close" camera-motion="push_in_slow"><display lang="zh">诶……一起住吗？突然这么认真地说，心跳都要加快了啦……好呀，那我们先去商店街挑一对杯子吧。</display><tts lang="ja">えっ……一緒に住むんですか？急にそんな真剣に言われたら、ドキドキしちゃいますよ……いいですよ、まずは商店街でお揃いのマグカップでも選びに行きましょうか。</tts></beat>`,
      '本次为商量同居的现场演出，time_cost_mins 填 10 即可。',
      suggestedActionPrompt(),
    ].join('\n');

    try {
      const reply = await localBridge.send(prompt, { useHistory: false, timeoutMs: 0, maxTokens: 4000 });
      const raw = reply?.rawText || reply?.text || '';
      const parsed = parseWorldDelta(raw);
      if (parsed.ok && parsed.delta) {
        state = applyWorldDelta(state, parsed.delta, { defaultMinutes: 10 });
        state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
        state = writeFreeSandboxSave(state);
        renderHud();
      }
      const clean = stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, '');
      const norm = normalizeChatReply(clean, { background: bg, preserveStaging: true });
      if (norm.ok && norm.script) {
        script = norm.script;
        rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
        recordStoryTurn({ kind: 'cohabit', playerText: `向${entry.name}提出同居并商量筹备`, rawReply: raw });
      }
    } catch (err) {
      showRetryBar({
        text: `商量同居剧情生成失败：${err?.message || err}`,
        retry: () => runCohabitationProposalScene(idolId),
      });
    }
  }

  if (!script) {
    script = `<beat speaker="${escapeXml(entry.name)}" cue="talk" face="shy" look="camera" position="center" background="${escapeXml(bg)}" shot="close" camera-motion="push_in_slow"><display lang="zh">……一起住吗？那我们先去商店街挑一对日用品吧，可不能在学校里被大家发现哦。</display></beat>`;
  }

  app.stop();
  app.elements.script.value = script;
  app.compile({ silent: true });
  const preload = app.preloadPromise;
  preload?.then((ok) => {
    if (ok && app.preloadPromise === preload) return app.goTo(0, { autoplay: true });
    return undefined;
  }).catch(() => {});
  app.setChatStatus(`已开启「${started.quest.title}」，可以带她一起去商店街挑日用品！`);
}

async function triggerCohabitationMorningScene(cohabitingEntries, fallbackNote) {
  const settings = collectChatSettings();
  if (!aiReady() || !cohabitingEntries?.length) {
    presentLocationScene(fallbackNote);
    return;
  }
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const names = cohabitingEntries.map((e) => e.name).join('、');
  const lead = cohabitingEntries[0];
  await worldbookReady;
  app.setChatStatus(`正在展开与${names}同居的清晨日常…`, 'busy');
  const prompt = [
    '[HATSU_OUTPUT_MODE:BEAT_CHAT]',
    buildFreeSandboxContext(state, { l1Resolver: resolveRealL1 }),
    '',
    `【同居清晨演出】第 ${state.day} 日上午 08:00，制作人在「${loc.label}」醒来，同居恋人 ${names} 也在公寓里准备开始新的一天。请演出温馨自然的同居早安互动（如叫醒、做早饭、提醒出门去学园等），最后把话头留给制作人。`,
    beatStageHint(),
    `【强格式约束】严禁输出普通小说段落！必须全部由 3 到 5 个 <beat ...>...</beat> 标签组成，background 固定为 "${bg}"。偶像说话时 speaker 必须写偶像全名，且同时写 <display lang="zh">中文台词</display><tts lang="ja">日语台词</tts>。`,
    `格式样例：<beat speaker="${lead.name}" cue="talk" face="happy" look="camera" position="center" background="${bg}" shot="medium"><display lang="zh">早安，制作人。早饭刚热好，今天也一起去学园吧。</display><tts lang="ja">おはようございます、プロデューサー。朝ごはん温まったので、今日も一緒に学園へ行きましょう。</tts></beat>`,
    '本次为清晨醒来开场，time_cost_mins 填 0 即可。若剧情里已经约好一起出门上学，请在 <world_delta> 的 companion_join 中写入对应偶像名。',
    suggestedActionPrompt(),
  ].join('\n');
  try {
    const reply = await localBridge.send(prompt, { useHistory: false, timeoutMs: 0, maxTokens: 4000 });
    const raw = reply?.rawText || reply?.text || '';
    const parsed = parseWorldDelta(raw);
    if (parsed.ok && parsed.delta) {
      state = applyWorldDelta(state, { ...parsed.delta, move_with: null, move_intent: null }, { defaultMinutes: 0 });
    }
    state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
    state = writeFreeSandboxSave(state);
    renderHud();
    const clean = stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, '');
    const norm = normalizeChatReply(clean, { background: bg, preserveStaging: true });
    if (norm.ok && norm.script) {
      rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
      recordStoryTurn({ kind: 'cohabit_morning', playerText: `第${state.day}日清晨在公寓醒来`, rawReply: raw });
      app.stop();
      app.elements.script.value = norm.script;
      app.compile({ silent: true });
      const preload = app.preloadPromise;
      preload?.then((ok) => ok && app.preloadPromise === preload && app.goTo(0, { autoplay: true })).catch(() => {});
      app.setChatStatus('');
      return;
    }
  } catch { /* fall back below */ }
  presentLocationScene(fallbackNote);
  app.setChatStatus('');
}

function renderQuestActionBar(presentIdolIds) {
  const bar = $('freeQuestActionBar');
  bar.replaceChildren();
  const ready = readyQuestStepsHere(state, { presentIdolIds });
  for (const { quest, step, earlyResolve, targetStepIndex } of ready) {
    // Bond breakthroughs progress naturally through normal dialogue (via <world_delta> quest_resolve),
    // rather than cluttering the stage with a manual choice card.
    if (quest.type === 'bond') continue;
    const card = document.createElement('div');
    card.className = 'free-quest-hook-card';
    const typeLabel = earlyResolve
      ? '提前交付'
      : (quest.type === 'bond' ? '羁绊突破' : quest.type === 'scout' ? '担当劝诱' : '任务触发');
    const heading = String(quest.title || '').startsWith(typeLabel) ? quest.title : `${typeLabel} · ${quest.title}`;
    card.innerHTML = `
      <strong>${escapeXml(heading)}</strong>
      <div>${escapeXml(earlyResolve ? `正好遇到了当事人，可直接：${step.summary}` : step.summary)}</div>
    `;
    const choices = Array.isArray(step.choicePivot) && step.choicePivot.length ? step.choicePivot : ['推进任务剧情'];
    for (const option of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `▸ ${option}`;
      btn.addEventListener('click', () => void runQuestStepScene(quest, step, option, { targetStepIndex }));
      card.append(btn);
    }
    bar.append(card);
  }
}

async function runQuestStepScene(quest, step, chosenOption, { targetStepIndex = null } = {}) {
  const loc = getSandboxLocation(state.currentLocationId);
  const bg = locationBackgroundNow(loc.id);
  const settings = collectChatSettings();
  const transport = { ready: aiReady() };
  let playedScript = '';

  if (transport.ready) {
    await worldbookReady;
    app.setChatStatus(`正在演出任务「${quest.title}」…`, 'busy');
    try {
      const prompt = buildQuestScenePrompt({
        quest,
        step,
        background: bg,
        placeLabel: loc.label,
        clockText: formatFreeClock(state.clockMinutes),
        chosenOption,
      });
      const res = await localBridge.send(prompt, { useHistory: false, timeoutMs: 0, maxTokens: 4000 });
      const raw = res?.rawText || res?.text || '';
      const norm = normalizeChatReply(stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, ''), { background: bg, preserveStaging: true });
      if (norm.ok && norm.script) {
        playedScript = norm.script;
        rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
        recordStoryTurn({ kind: 'quest', playerText: `【任务：${quest.title}】${chosenOption}`, rawReply: raw });
      }
    } catch (err) {
      app.setChatStatus(`任务演出回退到简短版：${err?.message || err}`, 'error');
    }
  }

  if (!playedScript) {
    const leadId = quest.keyActors?.[0];
    const leadName = state.roster?.[leadId]?.name || '旁白';
    playedScript = [
      `<beat speaker="制作人" cue="talk" look="camera" background="${escapeXml(bg)}" shot="medium"><display lang="zh">${escapeXml(chosenOption)}</display></beat>`,
      `<beat speaker="${escapeXml(leadName)}" cue="greet" face="happy" look="camera" background="${escapeXml(bg)}" shot="medium"><display lang="zh">${escapeXml(`（围绕「${quest.title}」展开了交流——${quest.hiddenTruth}）`)}</display></beat>`,
    ].join('\n');
  }

  const res = completeQuestStep(state, quest.id, { chosenOption, targetStepIndex });
  state = advanceFreeMinutes(res.state, 20);
  const bondCheck = ensureBondBreakthroughQuests(state);
  state = bondCheck.state;
  state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  state = writeFreeSandboxSave(state);

  app.stop();
  app.elements.script.value = playedScript;
  app.compile({ silent: true });
  app.preloadPromise?.then((ok) => ok && app.goTo(0, { autoplay: true })).catch(() => {});

  const note = res.completed
    ? `任务「${quest.title}」已完成！${quest.rewards?.gameplay?.note || ''}`
    : `任务「${quest.title}」已推进至下一步！`;
  app.setChatStatus(note);
  renderHud();
}

function renderQuestModal() {
  const keyEl = $('freeKeyItems');
  const items = state.keyItems || [];
  keyEl.textContent = items.length ? `关键道具：${items.map((i) => `【${i.name}】`).join(' ')}` : '关键道具：暂无（探索校园或触发任务时获得）';

  const list = $('freeQuestList');
  list.replaceChildren();
  const hiddenCount = (state.quests || []).filter((q) => q.status === 'hidden').length;
  const quests = (state.quests || [])
    .filter((q) => q.status !== 'hidden')
    .sort((a, b) => (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1));
  if (!quests.length) {
    list.innerHTML = `<div class="free-roster-card">当前没有已接取的公开任务。去手机「初星圈」看看线索，或四处逛逛触发隐藏支线${hiddenCount ? `（校园里目前藏着 ${hiddenCount} 个隐藏支线）` : ''}。</div>`;
    return;
  }
  if (hiddenCount > 0) {
    const hint = document.createElement('div');
    hint.className = 'free-roster-meta';
    hint.style.gridColumn = '1 / -1';
    hint.textContent = `校园各处还藏着 ${hiddenCount} 个未发现的隐藏支线，四处逛逛可能会偶遇它们（未完成的任务会一直保留，完成后次日补满至 ${DAILY_SIDE_QUEST_TARGET} 个）。`;
    list.append(hint);
  }
  for (const q of quests) {
    const step = q.steps?.[q.currentStepIndex];
    const card = document.createElement('div');
    card.className = 'free-roster-card';
    card.innerHTML = `
      <div class="free-roster-badges">
        <strong>${escapeXml(q.title)}</strong>
        <span class="free-badge ${q.status === 'completed' ? '' : 'is-produced'}">${q.status === 'completed' ? '已完成' : (q.type === 'bond' ? '羁绊突破' : '进行中')}</span>
        ${(q.mechanisms || []).map((m) => `<span class="free-badge is-l2">${escapeXml(m)}</span>`).join('')}
      </div>
      <div class="free-roster-meta">表面目标：${escapeXml(q.surfaceGoal)}</div>
      ${step && q.status === 'active' ? `<div><strong>当前步骤：</strong>${escapeXml(step.summary)}</div>` : ''}
      ${q.rewards?.gameplay?.note ? `<div class="free-roster-meta">回报：${escapeXml(q.rewards.gameplay.note)}</div>` : ''}
    `;
    if (q.status === 'active') {
      const btnRow = document.createElement('div');
      btnRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;';
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'free-top-btn is-accent';
      syncBtn.textContent = '📍 安排当事人到场';
      syncBtn.addEventListener('click', () => {
        const res = relocateQuestActors(state, q.id);
        if (res.ok) {
          state = writeFreeSandboxSave(res.state);
          renderHud();
          renderQuestModal();
          app.setChatStatus(`已将任务「${q.title}」的关键角色安排到目标地点，去现场就能遇到她！`);
        }
      });
      btnRow.append(syncBtn);
      if (q.type !== 'bond') {
        const dropBtn = document.createElement('button');
        dropBtn.type = 'button';
        dropBtn.className = 'free-top-btn';
        dropBtn.textContent = '放弃任务';
        dropBtn.addEventListener('click', () => {
          if (!window.confirm(`确定放弃任务「${q.title}」吗？`)) return;
          const res = abandonQuest(state, q.id);
          if (res.ok) {
            state = writeFreeSandboxSave(res.state);
            renderHud();
            renderQuestModal();
            app.setChatStatus(`已放弃任务「${q.title}」。`);
          }
        });
        btnRow.append(dropBtn);
      }
      card.append(btnRow);
    }
    list.append(card);
  }
}

async function generateAiQuestBlueprint() {
  if (!aiReady()) {
    app.setChatStatus('请先连接 SillyTavern 或在设置里配置 AI 接口。', 'error');
    return;
  }
  const btn = $('freeGenQuestBtn');
  btn.disabled = true;
  btn.textContent = '构思蓝图中…';
  try {
    const rawText = await callQuietAiText({
      system: '你是初星学园自由沙盒的任务蓝图架构师，只输出严格 JSON。',
      user: buildQuestArchitectPrompt(state),
      temperature: 0.85,
    });
    const raw = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    const parsed = start >= 0 && end > start ? JSON.parse(raw.slice(start, end + 1)) : null;
    const checked = validateQuestBlueprint(parsed);
    if (!checked.ok) {
      app.setChatStatus(`AI 任务未通过质量闸门：${checked.errors.join('；')}`, 'error');
      return;
    }
    state = writeFreeSandboxSave(activateQuest(state, checked.quest));
    app.setChatStatus(`新支线任务「${checked.quest.title}」已加入任务栏！`);
    renderHud();
    renderQuestModal();
  } catch (err) {
    app.setChatStatus(`生成任务失败：${err?.message || err}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'AI 构思新支线';
  }
}

function toggleCompanion(idolId) {
  const existing = (state.companions || []).some((c) => c.idolId === idolId);
  if (existing) {
    // Keep the idol pinned at the current location in L2 stays instead of letting her
    // instantly teleport back to her L1 routine location!
    const now = state.clockMinutes;
    const until = Math.min(23 * 60 + 55, now + 90);
    const stays = {
      ...(state.worldOverrides?.stays || {}),
      [idolId]: {
        locationId: state.currentLocationId,
        activity: '刚结束同行，留在此处',
        pinned: true,
        lastSeenAt: now,
        leaveAfterMins: 90,
      },
    };
    const schedules = [
      ...(state.worldOverrides?.schedules || []).filter((s) => !(s.idolId === idolId && s.fromMinutes < until && now < s.untilMinutes)),
      {
        id: `ov-leave-${state.day}-${idolId}-${now}`,
        idolId,
        locationId: state.currentLocationId,
        activity: '刚结束同行，留在此处',
        fromMinutes: now,
        untilMinutes: until,
        source: 'stay_here',
      },
    ].slice(-32);
    state = writeFreeSandboxSave({
      ...state,
      companions: state.companions.filter((c) => c.idolId !== idolId),
      worldOverrides: {
        stays,
        schedules,
      },
    });
    state = writeFreeSandboxSave(pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 }));
    app.setChatStatus(`已结束与 ${state.roster[idolId]?.name || idolId} 的同行，她暂时留在这里。`);
  } else {
    if ((state.companions || []).length >= MAX_COMPANIONS) {
      app.setChatStatus(`最多同时带 ${MAX_COMPANIONS} 位偶像同行。`, 'error');
      return;
    }
    state = writeFreeSandboxSave({
      ...state,
      companions: [...(state.companions || []), { idolId, purpose: '受邀同行', sinceMinutes: state.clockMinutes }],
    });
    app.setChatStatus(`已邀请 ${state.roster[idolId]?.name || idolId} 同行！`);
  }
  renderHud();
}

let arrivalToken = 0;

async function triggerArrivalScene({
  loc,
  prevLoc = null,
  prevBg = '',
  prevLocals = [],
  newlyUnlocked = [],
  travelMins = 0,
  fallbackNote = '',
} = {}) {
  const token = ++arrivalToken;
  const present = peopleAtFreeLocation(state, loc.id, { l1Resolver: resolveRealL1 });
  const settings = collectChatSettings();
  const transport = { ready: aiReady() };
  const movedAcross = Boolean(prevLoc && prevLoc.id !== loc.id);
  const shouldGenerate = transport.ready && (present.length || newlyUnlocked.length || (movedAcross && prevLocals.length));
  if (!shouldGenerate) {
    presentLocationScene(fallbackNote);
    return;
  }

  const bg = locationBackgroundNow(loc.id);
  const compIds = new Set((state.companions || []).map((c) => c.idolId));
  const companionsHere = present.filter((p) => compIds.has(p.idolId));
  const localsHere = present.filter((p) => !compIds.has(p.idolId));
  const questHint = newlyUnlocked.length
    ? `刚到达这里时，制作人注意到了新支线契机「${newlyUnlocked[0].title}」：${newlyUnlocked[0].steps?.[0]?.summary || newlyUnlocked[0].surfaceGoal}。请把这个发现自然演出来，不要直接报系统名。`
    : '';

  const leadName = present[0]?.name || '藤田琴音';
  const prevLeadName = prevLocals[0]?.name || companionsHere[0]?.name || '';
  const hasTwoScenes = movedAcross && prevBg && prevBg !== bg;

  const transitionLines = movedAcross
    ? [
        `【跨地点转场演出 · 两段式连续剧本】`,
        `第一段（离开前地点「${prevLoc.label}」，1 到 2 个 <beat>，background 必须写 "${prevBg || bg}"）：`,
        prevLocals.length
          ? `- 刚才留在「${prevLoc.label}」的偶像有：${prevLocals.map((p) => p.name).join('、')}。先写出制作人${companionsHere.length ? `与同行伙伴（${companionsHere.map((c) => c.name).join('、')}）` : ''}向她们简单道别/结束刚才话题准备动身去「${loc.label}」的画面，以及她们的自然目送或回应（第一段严禁让新地点的角色提前出现）。`
          : `- 刚才「${prevLoc.label}」没有需要道别的其他偶像。用 1 个简短 Beat 写出制作人${companionsHere.length ? `与同行伙伴（${companionsHere.map((c) => c.name).join('、')}）` : ''}起身离开「${prevLoc.label}」、动身前往「${loc.label}」的过渡。`,
        `第二段（抵达新地点「${loc.label}」，3 到 5 个 <beat>，background 必须切换为 "${bg}"）：`,
        localsHere.length
          ? `- ${travelMins ? `步行 ${travelMins} 分钟后` : ''}抵达「${loc.label}」。这里有 ${localsHere.map((p) => `${p.name}（正在：${p.activity}）`).join('、')} 在场。写出推门/走近时眼前正在发生的小画面，以及她们注意到制作人后的自然反应或招呼（第二段严禁让留在旧地点的角色跟着出现）。`
          : companionsHere.length
            ? `- ${travelMins ? `步行 ${travelMins} 分钟后` : ''}抵达「${loc.label}」。这里没有其他路人偶像，写出同行伙伴（${companionsHere.map((c) => c.name).join('、')}）刚到这里的自然反应与开场话题。`
            : `- ${travelMins ? `步行 ${travelMins} 分钟后` : ''}抵达「${loc.label}」。此刻这里很安静，没有其他偶像；用旁白与制作人自语写出到达后的环境氛围。`,
      ]
    : [
        `【到场触发剧情】制作人${companionsHere.length ? `带着同行伙伴（${companionsHere.map((c) => c.name).join('、')}）` : '独自一人'}${travelMins ? `走了 ${travelMins} 分钟` : ''}刚来到「${loc.label}」。`,
        localsHere.length
          ? `这里原本就有 ${localsHere.map((p) => `${p.name}（正在：${p.activity}）`).join('、')} 在场。请写出制作人走近时眼前正在发生的小画面，以及她们注意到制作人后的自然反应或招呼。`
          : `这里没有其他路人偶像，请写出同行伙伴刚到「${loc.label}」时的自然反应与开场话题。`,
      ];

  const exampleBeats = hasTwoScenes
    ? [
        prevLeadName
          ? `<beat speaker="${prevLeadName}" cue="talk" face="happy" look="camera" position="center" background="${prevBg}" shot="medium"><display lang="zh">嗯，那制作人路上小心，回头见啦。</display><tts lang="ja">うん、プロデューサー気をつけてね、またあとで。</tts></beat>`
          : `<beat speaker="旁白" cue="idle" look="camera" position="center" background="${prevBg}" shot="wide"><display lang="zh">收拾好东西后，起身离开了${prevLoc.label}。</display></beat>`,
        present.length
          ? `<beat speaker="${leadName}" cue="talk" face="neutral" look="camera" position="center" background="${bg}" shot="medium"><display lang="zh">啊，制作人，你也来这里啦。</display><tts lang="ja">あ、プロデューサー、ここに来てたんですね。</tts></beat>`
          : `<beat speaker="旁白" cue="idle" look="camera" position="center" background="${bg}" shot="wide"><display lang="zh">来到了${loc.label}，四周安静得能听见风声。</display></beat>`,
      ].join('\n')
    : `<beat speaker="${leadName}" cue="talk" face="neutral" look="camera" position="center" background="${bg}" shot="medium"><display lang="zh">啊，制作人，你也来这里啦。</display><tts lang="ja">あ、プロデューサー、ここに来てたんですね。</tts></beat>`;

  const arrivalPrompt = [
    '[HATSU_OUTPUT_MODE:BEAT_CHAT]',
    buildFreeSandboxContext(state, { l1Resolver: resolveRealL1 }),
    '',
    ...transitionLines,
    questHint,
    beatStageHint(),
    hasTwoScenes
      ? `【强格式约束】严禁输出普通小说段落！必须全部由 4 到 7 个 <beat ...>...</beat> 标签组成：前 1~2 个 Beat 的 background 固定为 "${prevBg}"（离开旧地点），后 3~5 个 Beat 的 background 固定为 "${bg}"（进入新地点），最后把话头自然留给制作人回应。偶像说话时 speaker 必须写偶像全名，且同时写 <display lang="zh">中文台词</display><tts lang="ja">日语台词</tts>。`
      : `【强格式约束】严禁输出普通小说段落！必须全部由 3 到 5 个 <beat ...>...</beat> 标签组成，background 固定为 "${bg}"，最后把话头自然留给制作人回应（不要替制作人做决定）。偶像说话时 speaker 必须写偶像全名，且同时写 <display lang="zh">中文台词</display><tts lang="ja">日语台词</tts>。`,
    `格式样例：\n${exampleBeats}`,
    '本次为移动转场演出，无需在 <world_delta> 里额外扣时间（time_cost_mins 填 0 即可）。',
    suggestedActionPrompt(),
  ].filter(Boolean).join('\n');

  await worldbookReady;
  if (token !== arrivalToken) return;

  app.setChatStatus(
    movedAcross ? `正在演出离开「${prevLoc.label}」前往「${loc.label}」的转场剧情…` : `正在展开「${loc.label}」的现场剧情…`,
    'busy',
  );
  try {
    const payload = await localBridge.send(arrivalPrompt, {
      useHistory: false,
      timeoutMs: 0,
      maxTokens: 4500,
    });
    if (token !== arrivalToken) return;
    const raw = payload?.rawText || payload?.text || '';
    const parsed = parseWorldDelta(raw);
    if (parsed.ok && parsed.delta) {
      state = applyWorldDelta(state, { ...parsed.delta, time_cost_mins: 0 }, { defaultMinutes: 0 });
      state = applyDeltaQuestProgress(state, parsed.delta).state;
      state = ensureBondBreakthroughQuests(state).state;
      state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
      state = writeFreeSandboxSave(state);
      renderHud();
    }
    const clean = stripWorldDelta(raw).replace(/<options\b[^>]*>[\s\S]*?<\/options>/gi, '');
    const norm = normalizeChatReply(clean, {
      background: bg,
      preserveStaging: true,
      preserveBackground: hasTwoScenes,
    });
    if (norm.ok && norm.script) {
      rememberSuggestedActions(norm.options?.length ? norm.options : extractLooseOptions(raw));
      recordStoryTurn({
        kind: 'travel',
        playerText: movedAcross ? `离开${prevLoc.label}，前往${loc.label}` : `来到${loc.label}`,
        rawReply: raw,
      });
      app.stop();
      app.elements.script.value = norm.script;
      app.compile({ silent: true });
      const preload = app.preloadPromise;
      preload?.then((ok) => {
        if (ok && token === arrivalToken && app.preloadPromise === preload) return app.goTo(0, { autoplay: true });
        return undefined;
      }).catch(() => {});
      app.setChatStatus('');
    } else {
      showRetryBar({
        text: '转场剧情格式异常，可以重试或直接进入场景。',
        retry: () => triggerArrivalScene({ loc, prevLoc, prevBg, prevLocals, newlyUnlocked, travelMins, fallbackNote }),
        fallback: () => presentLocationScene(fallbackNote),
      });
      app.setChatStatus('');
    }
  } catch (err) {
    if (token === arrivalToken) {
      showRetryBar({
        text: `转场剧情生成失败：${err?.message || err}`,
        retry: () => triggerArrivalScene({ loc, prevLoc, prevBg, prevLocals, newlyUnlocked, travelMins, fallbackNote }),
        fallback: () => presentLocationScene(fallbackNote),
      });
      app.setChatStatus(`转场剧情生成失败：${err?.message || err}`, 'error');
    }
  }
}

function moveToLocation(locationId, { skipDeparture = false } = {}) {
  const targetId = canonicalFreeLocationId(locationId);
  if (!targetId) return;
  const prevLoc = skipDeparture ? null : getSandboxLocation(state.currentLocationId);
  const prevBg = prevLoc ? locationBackgroundNow(prevLoc.id) : '';
  const compIds = new Set((state.companions || []).map((c) => c.idolId));
  const prevLocals = prevLoc && prevLoc.id !== targetId
    ? peopleAtFreeLocation(state, prevLoc.id, { l1Resolver: resolveRealL1 }).filter((p) => !compIds.has(p.idolId))
    : [];

  const mins = travelMinutesBetween(state.currentLocationId, targetId);
  state = advanceFreeMinutes({ ...state, currentLocationId: targetId }, mins);
  const disc = discoverQuestsAtLocation(state, targetId);
  state = disc.state;
  state = pinPresentActors(state, targetId, { l1Resolver: resolveRealL1 });
  state = writeFreeSandboxSave(state);
  $('freeMapDialog').hidden = true;
  clearMovePicker();
  rememberSuggestedActions([]);
  guideTick('move', { quiet: true });
  renderHud();
  const loc = getSandboxLocation(targetId);
  const note = disc.newlyUnlocked.length
    ? `来到${loc.label}时触发了新任务「${disc.newlyUnlocked[0].title}」！（打开右侧「任务」，或手机里的「初星圈」看看）`
    : (mins ? `步行 ${mins} 分钟来到了${loc.label}。` : `停留在${loc.label}。`);
  void triggerArrivalScene({
    loc,
    prevLoc,
    prevBg,
    prevLocals,
    newlyUnlocked: disc.newlyUnlocked,
    travelMins: mins,
    fallbackNote: note,
  });
}

function areaPlacesForLocation(locationId) {
  if (!locationId) return { area: null, places: [] };
  const area = locationAreaFor(locationId);
  const places = locationAreaPlaces(area);
  return { area: places.length > 1 ? area : null, places: places.length > 1 ? places : [] };
}

function renderMapSubplaces(area) {
  const box = $('freeMapSubplaces');
  if (!box) return;
  const places = locationAreaPlaces(area);
  if (!area || places.length <= 1) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  box.hidden = false;
  box.replaceChildren();

  const head = document.createElement('div');
  head.className = 'free-map-subplaces-head';
  const title = document.createElement('strong');
  title.innerHTML = `${escapeXml(area.label)}<small>${escapeXml(area.prompt || '选择要进入的子地点')}</small>`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'free-top-btn';
  closeBtn.textContent = '收起';
  closeBtn.addEventListener('click', () => {
    box.hidden = true;
    box.replaceChildren();
  });
  head.append(title, closeBtn);

  const list = document.createElement('div');
  list.className = 'free-map-subplaces-list';
  for (const place of places) {
    const isCurrent = place.locationId === state.currentLocationId;
    const people = peopleAtFreeLocation(state, place.locationId, { l1Resolver: resolveRealL1 });
    const mins = travelMinutesBetween(state.currentLocationId, place.locationId);
    const btn = document.createElement('button');
    btn.type = 'button';
    if (isCurrent) {
      btn.className = 'is-current';
      btn.disabled = true;
    }
    const who = people.length ? `（${people.map((p) => `${p.entry.short}${p.source === 'l2_schedule' ? '(约)' : ''}`).join('、')}）` : '';
    const suffix = isCurrent ? ' · 当前' : (mins ? ` · ${mins}m` : '');
    btn.textContent = `${place.label}${who}${suffix}`;
    btn.addEventListener('click', () => moveToLocation(place.locationId));
    list.append(btn);
  }
  box.append(head, list);
  box.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
}

function renderMapModal() {
  const surface = $('freeMapSurface');
  const city = mapMode === 'city';
  mapView?.dispose?.();
  mapView = renderSandboxMap(surface, {
    ...(city ? CITY_MAP_VIEW : {}),
    activeLocationId: state.currentLocationId,
    describePresence: (region) => {
      const { places } = areaPlacesForLocation(region?.locationId);
      const locIds = places.length ? places.map((p) => p.locationId) : (region?.locationId ? [region.locationId] : []);
      const seen = new Set();
      const labels = [];
      for (const locId of locIds) {
        const rows = peopleAtFreeLocation(state, locId, { l1Resolver: resolveRealL1 });
        for (const r of rows) {
          if (seen.has(r.idolId)) continue;
          seen.add(r.idolId);
          labels.push(`${r.entry.short}${r.source === 'l2_schedule' ? '(约)' : ''}`);
        }
      }
      return labels.join('、');
    },
    onSelect: (_regionId, region) => {
      if (region.switchTo) {
        mapMode = region.switchTo;
        syncMapTabs();
        renderMapModal();
        return;
      }
      if (!region.locationId) return;
      const { area } = areaPlacesForLocation(region.locationId);
      if (area) {
        renderMapSubplaces(area);
        return;
      }
      moveToLocation(region.locationId);
    },
  });

  // If the player is already inside an area with sub-locations on this map tab, show its rooms right away.
  const currentArea = areaPlacesForLocation(state.currentLocationId).area;
  const areaMatchesTab = currentArea && (city ? !currentArea.campus : Boolean(currentArea.campus));
  renderMapSubplaces(areaMatchesTab ? currentArea : null);

  const quick = $('freeQuickPlaces');
  quick.replaceChildren();
  const featured = [
    'home_classroom', 'school_cafeteria', 'dance_room', 'vocal_room', 'visual_room',
    'student_council', 'inner_garden', 'dorm_terrace', 'outing_shopping_street', APARTMENT_LOCATION_ID,
  ];
  for (const id of featured) {
    const loc = getSandboxLocation(id);
    const people = peopleAtFreeLocation(state, id, { l1Resolver: resolveRealL1 });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = people.length ? `${loc.label}（${people.map((p) => p.entry.short).join('、')}）` : loc.label;
    btn.addEventListener('click', () => moveToLocation(id));
    quick.append(btn);
  }
}

function syncMapTabs() {
  document.querySelectorAll('[data-map-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.mapTab === mapMode);
  });
}

// ---- Idol roster and relation network (avatars from assets/ui/avatar, theme colours) -----
function idolLook(name) {
  const profile = PHONE_IDOL_PROFILES[String(name || '').trim()];
  return { avatar: profile?.avatar || '', color: profile?.color || '#c9a98c' };
}

/** Round avatar with the idol's colour ring; `dim` for idols not met yet. */
function idolAvatarHtml(name, { size = 56, dim = false, cls = '' } = {}) {
  const look = idolLook(name);
  const initial = Array.from(String(name || '?').trim())[0] || '?';
  const inner = look.avatar
    ? `<img src="${escapeXml(look.avatar)}" alt="" loading="lazy" draggable="false">`
    : `<span>${escapeXml(initial)}</span>`;
  return `<span class="free-avatar${dim ? ' is-dim' : ''}${cls ? ` ${cls}` : ''}" style="--idol:${look.color};--size:${size}px">${inner}</span>`;
}

function rosterSourceLabel(locInfo) {
  switch (locInfo?.source) {
    case 'companion': return '和你同行';
    case 'l2_stay': return '还在那里';
    case 'l2_schedule': return '有约在先';
    case 'cohabiting': return '在家';
    default: return '日常作息';
  }
}

function meterHtml(label, value, max, color) {
  const pct = Math.max(0, Math.min(100, Math.round((Number(value) || 0) / Math.max(1, Number(max) || 1) * 100)));
  return `<div class="free-meter"><span>${escapeXml(label)}</span><i><b style="width:${pct}%;background:${color}"></b></i><em>${escapeXml(String(value))}${max ? `<small>/${escapeXml(String(max))}</small>` : ''}</em></div>`;
}

/** Affection out of 100, with a notch where the current relationship stage caps it. */
function affectionMeterHtml(e, color) {
  const value = Math.max(0, Math.min(100, Number(e.affection) || 0));
  const cap = Math.max(0, Math.min(100, Number(e.unlockedCap) || 20));
  const showCap = cap < 100 && cap >= value;
  const notch = showCap ? `<u style="left:${cap}%" title="当前关系阶段的上限 ${cap}"></u>` : '';
  return `<div class="free-meter is-affection"><span>好感</span><i><b style="width:${value}%;background:${color}"></b>${notch}</i><em>${value}<small>${showCap ? ` / 上限${cap}` : ''}</small></em></div>`;
}

function rosterCard(e, locInfo) {
  const tier = relationTierFor(e);
  const look = idolLook(e.name);
  const card = document.createElement('article');
  card.className = `free-idol-card${e.met || e.isProduced ? '' : ' is-unmet'}${e.isProduced ? ' is-produced' : ''}`;
  card.style.setProperty('--idol', look.color);
  const place = locInfo ? getSandboxLocation(locInfo.locationId)?.label : '';
  const ribbons = [
    e.isProduced ? '<span class="free-ribbon is-produced">担当</span>' : '',
    (e.isLover || e.cohabiting) ? `<span class="free-ribbon is-lover">${e.cohabiting ? '同居' : '恋人'}</span>` : '',
  ].join('');
  const live = e.isProduced ? evaluateFirstLiveReadiness(e) : null;
  const known = e.met || e.isProduced;
  const memories = (e.memoryHooks || []).slice(-2).reverse();
  card.innerHTML = `
    <header class="free-idol-head">
      <div class="free-idol-portrait">${idolAvatarHtml(e.name, { size: 58, dim: !known })}${ribbons}</div>
      <div class="free-idol-title">
        <strong>${escapeXml(e.name)}</strong>
        <div class="free-idol-chips">
          <span class="free-chip is-tier">${escapeXml(tier.label)}</span>
          ${known ? `<span class="free-chip is-where">${escapeXml(rosterSourceLabel(locInfo))}</span>` : ''}
        </div>
        ${affectionMeterHtml(e, look.color)}
      </div>
    </header>
    <p class="free-idol-place">${known
      ? `<b>此刻</b>${escapeXml(place || '未知')}${locInfo?.activity ? `<span>${escapeXml(locInfo.activity)}</span>` : ''}`
      : `<b>常出没</b>${escapeXml(getSandboxLocation(SCOUT_PROFILES[e.idolId]?.locationId || 'toschool').label)}<span>还没有结识她</span>`}</p>
    ${e.isProduced ? `<div class="free-idol-stats">
      ${meterHtml('Vo', e.stats.Vo, 0, '#ff5d8f')}
      ${meterHtml('Da', e.stats.Da, 0, '#3fa7ff')}
      ${meterHtml('Vi', e.stats.Vi, 0, '#ffb531')}
      ${meterHtml('羁绊', e.bond ?? 0, e.bondCap ?? e.unlockedCap ?? 20, '#ff6b2b')}
      <p class="free-idol-live${live?.cleared ? ' is-cleared' : live?.ready ? ' is-ready' : ''}">初 Live · ${escapeXml(live?.cleared ? '已圆满通关' : live?.reason || '')}</p>
    </div>` : ''}
    ${memories.length ? `<ul class="free-idol-memories">${memories.map((m) => `<li>${escapeXml(m)}</li>`).join('')}</ul>` : ''}
    <footer class="free-idol-actions"></footer>
  `;
  // Stat meters have no maximum: scale them against the first-Live line of 240 total.
  card.querySelectorAll('.free-idol-stats .free-meter').forEach((meter, index) => {
    if (index > 2) return;
    const value = [e.stats.Vo, e.stats.Da, e.stats.Vi][index];
    const fill = meter.querySelector('b');
    if (fill) fill.style.width = `${Math.max(4, Math.min(100, Math.round((Number(value) || 0) / 120 * 100)))}%`;
  });
  const actions = card.querySelector('.free-idol-actions');
  if (live?.ready && !live.cleared) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'free-idol-btn is-accent';
    btn.textContent = '开启 3D 初 Live 舞台';
    btn.addEventListener('click', () => {
      $('freeRosterDialog').hidden = true;
      openFirstLiveModal(e.idolId);
    });
    actions.append(btn);
  }
  const ownedCountForIdol = shopItemsFor(e.name, 'outfit').filter((i) => i.owned || state.wardrobe?.owned?.[i.id]).length;
  if (ownedCountForIdol > 1) {
    const wearBtn = document.createElement('button');
    wearBtn.type = 'button';
    wearBtn.className = 'free-idol-btn';
    wearBtn.textContent = `衣柜换装（${ownedCountForIdol}套）`;
    wearBtn.addEventListener('click', () => {
      $('freeRosterDialog').hidden = true;
      openClothingShop({ mode: 'wardrobe', idolName: e.name });
    });
    actions.append(wearBtn);
  }
  if (!actions.children.length) actions.remove();
  return card;
}

function relationStrokeColor(edge) {
  if (edge.tension >= 45) return '#7c5cff'; // 竞争 / 心结
  if (edge.affinity >= 65) return '#ff6b2b'; // 亲密挚友
  if (edge.affinity >= 35) return '#f59e0b'; // 友好搭档
  return '#c4b5aa'; // 普通同学
}

function relationPairHtml(idA, idB, tagIcon = '↔') {
  const nameA = relationIdolLabel(idA);
  const nameB = relationIdolLabel(idB);
  return `<span class="free-rel-pair">${idolAvatarHtml(nameA, { size: 30 })}<i>${tagIcon}</i>${idolAvatarHtml(nameB, { size: 30 })}</span>`;
}

function renderRelationsView() {
  const host = $('freeRelationsView');
  if (!host) return;
  host.replaceChildren();
  const { nodes, edges } = listRelationsForGraph(state);

  const news = (state.dailyRelationNews || []).slice(0, 3);
  if (news.length) {
    const newsBox = document.createElement('div');
    newsBox.className = 'free-rel-news';
    newsBox.innerHTML = `<strong>近期校园关系小闻</strong>${news.map((n) => `<div><em>第 ${n.day} 日</em>${escapeXml(n.text)}</div>`).join('')}`;
    host.append(newsBox);
  }

  const layout = document.createElement('div');
  layout.className = 'free-rel-layout';
  const graphBox = document.createElement('div');
  graphBox.className = 'free-rel-graph-box';

  const size = 460;
  const cx = size / 2;
  const cy = size / 2;
  const ring = 176;
  const posById = new Map();
  nodes.forEach((n, idx) => {
    const angle = (-Math.PI / 2) + (idx / nodes.length) * Math.PI * 2;
    posById.set(n.id, { x: cx + Math.cos(angle) * ring, y: cy + Math.sin(angle) * ring });
  });
  const touches = (edge, id) => edge.idA === id || edge.idB === id;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'free-rel-svg');
  const defs = document.createElementNS(svgNS, 'defs');
  defs.innerHTML = `
    <radialGradient id="freeRelBg" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff6ec"/><stop offset="70%" stop-color="#fffaf5"/><stop offset="100%" stop-color="#fffaf5" stop-opacity="0"/>
    </radialGradient>
    <filter id="freeRelGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>`;
  svg.append(defs);
  const bg = document.createElementNS(svgNS, 'circle');
  bg.setAttribute('cx', String(cx));
  bg.setAttribute('cy', String(cy));
  bg.setAttribute('r', String(ring + 40));
  bg.setAttribute('fill', 'url(#freeRelBg)');
  svg.append(bg);
  const guide = document.createElementNS(svgNS, 'circle');
  guide.setAttribute('cx', String(cx));
  guide.setAttribute('cy', String(cy));
  guide.setAttribute('r', String(ring));
  guide.setAttribute('class', 'free-rel-orbit');
  svg.append(guide);

  // Links bow towards the centre, so neighbours' links do not run along the ring.
  const linkPath = (pA, pB) => {
    const mx = (pA.x + pB.x) / 2;
    const my = (pA.y + pB.y) / 2;
    const bend = 0.28;
    const qx = mx + (cx - mx) * bend;
    const qy = my + (cy - my) * bend;
    return `M${pA.x.toFixed(1)},${pA.y.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${pB.x.toFixed(1)},${pB.y.toFixed(1)}`;
  };
  const ordered = [...edges].sort((a, b) => (a.key === relSelectedKey) - (b.key === relSelectedKey));
  for (const edge of ordered) {
    const pA = posById.get(edge.idA);
    const pB = posById.get(edge.idB);
    if (!pA || !pB) continue;
    const touchesFocus = !relFocusIdolId || touches(edge, relFocusIdolId);
    const isSelected = edge.key === relSelectedKey;
    const color = relationStrokeColor(edge);
    const width = Math.max(1.6, Math.min(5, 1.3 + Math.max(0, edge.affinity) / 26));
    const d = linkPath(pA, pB);
    if (isSelected) {
      const glow = document.createElementNS(svgNS, 'path');
      glow.setAttribute('d', d);
      glow.setAttribute('class', 'free-rel-glow');
      glow.setAttribute('stroke', color);
      glow.setAttribute('stroke-width', String(width + 6));
      glow.setAttribute('filter', 'url(#freeRelGlow)');
      svg.append(glow);
    }
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'free-rel-link');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', String(isSelected ? width + 1.5 : width));
    path.setAttribute('stroke-opacity', isSelected ? '1' : (touchesFocus ? '0.72' : '0.1'));
    if (edge.tension >= 45) path.setAttribute('stroke-dasharray', '7 5');
    // A wide invisible twin makes thin links easy to click.
    const hit = document.createElementNS(svgNS, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'free-rel-hit');
    const select = () => { relSelectedKey = edge.key; renderRelationsView(); };
    hit.addEventListener('click', select);
    const title = document.createElementNS(svgNS, 'title');
    title.textContent = `${relationIdolShort(edge.idA)} ↔ ${relationIdolShort(edge.idB)} · ${edge.tag}`;
    hit.append(title);
    svg.append(path, hit);
  }

  const nodeR = 24;
  for (const node of nodes) {
    const p = posById.get(node.id);
    if (!p) continue;
    const name = relationIdolLabel(node.id);
    const look = idolLook(name);
    const isFocus = relFocusIdolId === node.id;
    const connected = !relFocusIdolId || isFocus || edges.some((e) => touches(e, relFocusIdolId) && touches(e, node.id));
    const g = document.createElementNS(svgNS, 'g');
    g.setAttribute('class', `free-rel-node${isFocus ? ' is-focus' : ''}`);
    g.setAttribute('opacity', connected ? '1' : '0.3');
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', `${name}的关系`);
    const r = isFocus ? nodeR + 5 : nodeR;
    const clipId = `freeRelClip-${node.id}`;
    const clip = document.createElementNS(svgNS, 'clipPath');
    clip.setAttribute('id', clipId);
    const clipCircle = document.createElementNS(svgNS, 'circle');
    clipCircle.setAttribute('cx', p.x.toFixed(1));
    clipCircle.setAttribute('cy', p.y.toFixed(1));
    clipCircle.setAttribute('r', String(r - 2));
    clip.append(clipCircle);
    defs.append(clip);
    const halo = document.createElementNS(svgNS, 'circle');
    halo.setAttribute('cx', p.x.toFixed(1));
    halo.setAttribute('cy', p.y.toFixed(1));
    halo.setAttribute('r', String(r + (isFocus ? 5 : 2.5)));
    halo.setAttribute('fill', isFocus ? look.color : '#ffffff');
    halo.setAttribute('class', 'free-rel-halo');
    const face = document.createElementNS(svgNS, 'circle');
    face.setAttribute('cx', p.x.toFixed(1));
    face.setAttribute('cy', p.y.toFixed(1));
    face.setAttribute('r', String(r));
    face.setAttribute('fill', look.color);
    face.setAttribute('stroke', look.color);
    face.setAttribute('stroke-width', '2.5');
    g.append(halo, face);
    if (look.avatar) {
      const img = document.createElementNS(svgNS, 'image');
      img.setAttribute('href', look.avatar);
      img.setAttribute('x', (p.x - r).toFixed(1));
      img.setAttribute('y', (p.y - r).toFixed(1));
      img.setAttribute('width', String(r * 2));
      img.setAttribute('height', String(r * 2));
      img.setAttribute('clip-path', `url(#${clipId})`);
      img.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      g.append(img);
    }
    if (state.roster?.[node.id]?.isProduced) {
      const star = document.createElementNS(svgNS, 'text');
      star.setAttribute('x', (p.x + r * 0.72).toFixed(1));
      star.setAttribute('y', (p.y - r * 0.62).toFixed(1));
      star.setAttribute('class', 'free-rel-star');
      star.textContent = '★';
      g.append(star);
    }
    const label = document.createElementNS(svgNS, 'text');
    label.setAttribute('x', p.x.toFixed(1));
    label.setAttribute('y', (p.y + r + 15).toFixed(1));
    label.setAttribute('class', 'free-rel-label');
    label.textContent = node.short;
    g.append(label);
    const focus = () => {
      relFocusIdolId = relFocusIdolId === node.id ? '' : node.id;
      const firstMatch = edges.find((e) => !relFocusIdolId || touches(e, relFocusIdolId));
      relSelectedKey = firstMatch?.key || '';
      renderRelationsView();
    };
    g.addEventListener('click', focus);
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focus(); }
    });
    svg.append(g);
  }

  const legend = document.createElement('div');
  legend.className = 'free-rel-legend';
  legend.innerHTML = [
    '<span><i style="background:#ff6b2b"></i>亲密挚友</span>',
    '<span><i style="background:#f59e0b"></i>友好搭档</span>',
    '<span><i class="is-dash" style="color:#7c5cff"></i>竞争 / 心结</span>',
    '<span class="is-hint">点头像聚焦，点连线看详情</span>',
  ].join('');
  graphBox.append(svg, legend);

  const panel = document.createElement('div');
  panel.className = 'free-rel-panel';
  const visibleEdges = relFocusIdolId ? edges.filter((e) => touches(e, relFocusIdolId)) : edges;
  const activeEdge = visibleEdges.find((e) => e.key === relSelectedKey) || visibleEdges[0] || null;
  if (relFocusIdolId) {
    const focusName = relationIdolLabel(relFocusIdolId);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'free-rel-focus-chip';
    chip.innerHTML = `${idolAvatarHtml(focusName, { size: 26 })}<span>只看${escapeXml(focusName)}的关系</span><b>×</b>`;
    chip.addEventListener('click', () => { relFocusIdolId = ''; renderRelationsView(); });
    panel.append(chip);
  }
  if (activeEdge) {
    relSelectedKey = activeEdge.key;
    const detail = document.createElement('div');
    detail.className = 'free-rel-detail';
    const affPct = Math.max(0, Math.min(100, Math.round((activeEdge.affinity + 100) / 2)));
    const tenPct = Math.max(0, Math.min(100, activeEdge.tension));
    const icon = activeEdge.tension >= 45 ? '⚡' : activeEdge.affinity >= 65 ? '♥' : '↔';
    const histHtml = activeEdge.history?.length
      ? `<ul class="free-rel-history">${activeEdge.history.slice().reverse().map((h) => `<li>${escapeXml(h)}</li>`).join('')}</ul>`
      : '<p class="free-rel-empty">还没有特别的记录。带她们多同场相处，就会留下共同的回忆。</p>';
    const nameA = relationIdolLabel(activeEdge.idA);
    const nameB = relationIdolLabel(activeEdge.idB);
    detail.innerHTML = `
      <div class="free-rel-duo">
        <figure>${idolAvatarHtml(nameA, { size: 60 })}<figcaption>${escapeXml(nameA)}</figcaption></figure>
        <span class="free-rel-duo-icon" style="color:${relationStrokeColor(activeEdge)}">${icon}</span>
        <figure>${idolAvatarHtml(nameB, { size: 60 })}<figcaption>${escapeXml(nameB)}</figcaption></figure>
      </div>
      <span class="free-rel-tag">${escapeXml(activeEdge.tag)}</span>
      <div class="free-rel-bars">
        ${meterHtml('亲密默契', activeEdge.affinity, 0, '#ff6b2b').replace(/width:\d+%/, `width:${affPct}%`)}
        ${meterHtml('竞争张力', activeEdge.tension, 0, '#7c5cff').replace(/width:\d+%/, `width:${tenPct}%`)}
      </div>
      ${histHtml}
    `;
    panel.append(detail);
  }
  const list = document.createElement('div');
  list.className = 'free-rel-list';
  for (const edge of visibleEdges) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `free-rel-item${edge.key === relSelectedKey ? ' is-active' : ''}`;
    item.style.setProperty('--link', relationStrokeColor(edge));
    item.innerHTML = `
      ${relationPairHtml(edge.idA, edge.idB)}
      <span class="free-rel-item-text"><strong>${escapeXml(relationIdolShort(edge.idA))} · ${escapeXml(relationIdolShort(edge.idB))}</strong><small>${escapeXml(edge.tag)}</small></span>
      <span class="free-rel-item-nums"><b>亲密 ${edge.affinity}</b><b>张力 ${edge.tension}</b></span>
    `;
    item.addEventListener('click', () => { relSelectedKey = edge.key; renderRelationsView(); });
    list.append(item);
  }
  panel.append(list);
  layout.append(graphBox, panel);
  host.append(layout);
}

function renderRosterModal() {
  const grid = $('freeRosterGrid');
  const relView = $('freeRelationsView');
  if (rosterFilter === 'relations') {
    grid.hidden = true;
    if (relView) relView.hidden = false;
    renderRelationsView();
    return;
  }
  grid.hidden = false;
  if (relView) relView.hidden = true;
  const allLocs = resolveFreeWorldLocations(state, { l1Resolver: resolveRealL1 });
  grid.replaceChildren();
  grid.classList.add('free-idol-grid');
  const entries = Object.values(state.roster || {}).filter((e) => {
    if (rosterFilter === 'produced') return e.isProduced;
    if (rosterFilter === 'met') return e.met;
    if (rosterFilter === 'lover') return e.isLover || e.cohabiting;
    return true;
  });
  // 担当 first, then by affection; idols not met yet last.
  entries.sort((a, b) => (Number(b.isProduced) - Number(a.isProduced))
    || (Number(b.met || b.isProduced) - Number(a.met || a.isProduced))
    || ((Number(b.affection) || 0) - (Number(a.affection) || 0)));
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'free-idol-empty';
    empty.textContent = rosterFilter === 'produced' ? '还没有担当。结识偶像后，在她名字旁点「劝诱」。'
      : rosterFilter === 'lover' ? '还没有恋人。' : '还没有结识任何偶像，去学园里走走吧。';
    grid.append(empty);
    return;
  }
  for (const e of entries) grid.append(rosterCard(e, allLocs[e.idolId]));
}

function renderSetupScreen() {
  const idolsEl = $('freeStartIdols');
  idolsEl.replaceChildren();
  for (const idol of FREE_SANDBOX_CAST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `free-pill-btn${setupPickedIdol === idol.id ? ' is-active' : ''}`;
    btn.textContent = idol.name;
    btn.addEventListener('click', () => {
      setupPickedIdol = idol.id;
      renderSetupScreen();
    });
    idolsEl.append(btn);
  }
  idolsEl.hidden = setupStartMode !== 'picked';
  $('freeStartModeNote').textContent = setupStartMode === 'picked'
    ? '直接选一位偶像当你的第一位担当，从家教室和她一起开始。之后仍可以结识、邀请更多偶像。'
    : '从上学路出发，还没有担当。在学园里结识偶像、熟悉起来后，再邀请她成为你的担当。';
  $('freeRomanceNote').textContent = setupRomanceMode === 'poly'
    ? '可以同时和多位偶像发展亲密关系，撞见时会有吃醋和修罗场。'
    : '同一存档只能和一位偶像成为恋人，其他人最多是挚友。';
}

let dailyQuestBusy = false;

/**
 * Top up the daily 5-quest side pool (SNS-clue + hidden location-trigger).
 * Preserves all unfinished quests; uses a 1-shot AI batch call when API is ready
 * and fills any remaining slots with varied procedural templates so the pool is always 5.
 */
async function ensureDailySideQuests({ quiet = false } = {}) {
  if (dailyQuestBusy || !state) return;
  const missing = Math.max(0, DAILY_SIDE_QUEST_TARGET - countOpenSideQuests(state));
  if (missing === 0) return;
  dailyQuestBusy = true;
  try {
    let aiQuests = [];
    if (aiReady()) {
      await worldbookReady;
      try {
        const prompt = buildDailyQuestBatchPrompt(state, missing);
        const rawBatch = await callQuietAiText({
          system: '你是初星自由沙盒的每日支线架构师，只输出合法 JSON 数组，严禁输出程序术语或 Markdown 围栏。',
          user: prompt,
          temperature: 0.85,
        });
        aiQuests = parseDailyQuestBatch(rawBatch);
      } catch {
        aiQuests = [];
      }
    }
    const filled = replenishDailySideQuests(state, { aiQuests, target: DAILY_SIDE_QUEST_TARGET });
    if (filled.added.length) {
      state = writeFreeSandboxSave(syncAllActiveQuestSchedules(filled.state));
      renderHud();
      if (!$('freeQuestDialog')?.hidden) renderQuestModal();
      if (!quiet) {
        app.setChatStatus(`今日补充了 ${filled.added.length} 个新支线（${filled.snsAdded} 条在初星圈有线索，${filled.hiddenAdded} 个藏在校园各处等你偶遇）！`);
      }
    }
  } finally {
    dailyQuestBusy = false;
  }
}

function enterSandbox(initialState) {
  state = syncAllActiveQuestSchedules(ensureBondBreakthroughQuests(initialState).state);
  state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  state = writeFreeSandboxSave(state);
  $('freeStart').hidden = true;
  renderHud();
  renderGuide();
  if (countOpenSideQuests(state) < DAILY_SIDE_QUEST_TARGET) {
    void ensureDailySideQuests({ quiet: true });
  }
  if (!state.guide?.introSeen) playOpening();
  else presentLocationScene();
}

function setBadge(id, count) {
  const el = $(id);
  if (!el) return;
  el.hidden = !count;
  el.textContent = count ? String(count) : '';
}

// ---- Opening scene and starter checklist (sandbox-free-guide.js) ------------------
function currentWhereabouts() {
  // Full resolution (companions, stays, appointments over the timetable): a picked 担当 walks with
  // the producer, so she is here, not at her timetable spot.
  return idolWhereabouts(state, resolveFreeWorldLocations(state, { l1Resolver: resolveRealL1 }), (id) => getSandboxLocation(id)?.label || '', {
    excludeLocationId: state.currentLocationId,
    limit: 3,
  });
}

function guideOptions() {
  return { stHost: Boolean(stBridge) };
}

function playOpening() {
  const lead = Object.values(state.roster || {}).find((entry) => entry.isProduced) || null;
  const classroomBg = locationBackgroundNow('home_classroom');
  const script = openingScript(state, {
    background: classroomBg,
    lead: lead ? { name: lead.name } : null,
    whereabouts: currentWhereabouts(),
    stHost: Boolean(stBridge),
  });
  state = writeFreeSandboxSave(markIntroSeen(state));
  void playScript(script, { autoplay: true });
  renderGuide();
}

let guideCollapsed = false;

function guideHint(step) {
  if (step.key === 'move') {
    const seen = currentWhereabouts();
    if (seen.length) return `${step.hint} 此刻${seen.map((w) => `${w.short}在${w.place}`).join('，')}。`;
  }
  if (step.key === 'talk' && !aiReady()) {
    return '和偶像对话需要 AI：先在右下角「设置」里填好 AI 接口。暂时没有的话可以先跳过这一步。';
  }
  return step.hint;
}

function guideButton(step) {
  const go = document.createElement('button');
  go.type = 'button';
  if (step.action === 'profile') {
    go.textContent = '打开个人档案';
    go.addEventListener('click', openProfileDialog);
  } else if (step.action === 'settings') {
    go.textContent = '打开设置';
    go.addEventListener('click', openSettingsDialog);
  } else if (step.action === 'map') {
    go.textContent = '打开学园地图';
    go.addEventListener('click', openMap);
  } else if (step.action === 'roster') {
    go.textContent = '打开名录';
    go.addEventListener('click', openRoster);
  } else if (step.key === 'talk' && !aiReady()) {
    go.textContent = '跳过这一步';
    go.addEventListener('click', () => guideTick('talk'));
  } else if (step.key === 'talk') {
    go.textContent = '去输入框';
    go.addEventListener('click', () => $('chatInput')?.focus());
  } else {
    return null;
  }
  return go;
}

/** Keep the checklist just under the present-idol chips, which wrap to more rows with more idols. */
function placeGuideCard() {
  const card = $('freeGuideCard');
  const bar = $('freePresentBar');
  if (!card || !bar) return;
  const minTop = window.matchMedia?.('(max-width: 767px)').matches ? 184 : 232;
  card.style.top = `${Math.max(minTop, bar.offsetTop + bar.offsetHeight + 10)}px`;
}

function renderGuide() {
  const card = $('freeGuideCard');
  if (!card) return;
  const opts = guideOptions();
  if (!state || !guideActive(state, opts)) {
    card.hidden = true;
    return;
  }
  const steps = guideSteps(state, opts);
  const current = nextGuideStep(state, opts);
  card.hidden = false;
  card.classList.toggle('is-collapsed', guideCollapsed);
  placeGuideCard();
  const toggle = $('freeGuideToggle');
  toggle.textContent = guideCollapsed ? '+' : '−';
  toggle.setAttribute('aria-expanded', String(!guideCollapsed));
  toggle.setAttribute('aria-label', guideCollapsed ? '展开开局引导' : '收起开局引导');
  $('freeGuideProgress').textContent = `${steps.filter((step) => step.done).length} / ${steps.length}`;
  const list = $('freeGuideList');
  list.replaceChildren();
  for (const step of steps) {
    const li = document.createElement('li');
    const isCurrent = current?.key === step.key;
    li.className = step.done ? 'is-done' : isCurrent ? 'is-current' : '';
    const title = document.createElement('strong');
    title.textContent = step.title;
    li.append(title);
    if (isCurrent) {
      const hint = document.createElement('p');
      hint.textContent = guideHint(step);
      li.append(hint);
      const go = guideButton(step);
      if (go) li.append(go);
    }
    list.append(li);
  }
}

/** Tick off a guide step; announces the next one unless `quiet` (the caller has its own status). */
function guideTick(key, { quiet = false } = {}) {
  if (!state) return;
  const opts = guideOptions();
  const res = markGuide(state, key, opts);
  if (!res.changed) return;
  state = writeFreeSandboxSave(res.state);
  if (res.completed) {
    app.setChatStatus(`开局引导完成！奖励 ${res.rewardCoins} 初星币。接下来就按你的节奏过学园生活吧。`);
  } else if (!quiet) {
    const next = nextGuideStep(state, opts);
    if (next) app.setChatStatus(`引导：${next.title}`);
  }
  renderHud();
  renderGuide();
}

function closeMenu() {
  $('freeMenu').hidden = true;
  $('freeMenuBtn').setAttribute('aria-expanded', 'false');
}

$('freeMenuBtn').addEventListener('click', (event) => {
  event.stopPropagation();
  const open = $('freeMenu').hidden;
  $('freeMenu').hidden = !open;
  $('freeMenuBtn').setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', (event) => {
  if (!$('freeMenu').hidden && !event.target.closest('#freeMenu')) closeMenu();
});
$('freeReplayIntroBtn').addEventListener('click', () => {
  closeMenu();
  if (state) playOpening();
});
$('freeShowGuideBtn').addEventListener('click', () => {
  closeMenu();
  if (!state?.guide) return;
  state = writeFreeSandboxSave({ ...state, guide: { ...state.guide, dismissed: false } });
  guideCollapsed = false;
  renderGuide();
  if (!guideActive(state)) app.setChatStatus('开局引导的步骤都已完成。');
});
$('freeGuideToggle').addEventListener('click', () => {
  guideCollapsed = !guideCollapsed;
  renderGuide();
});
$('freeGuideDismiss').addEventListener('click', () => {
  state = writeFreeSandboxSave(dismissGuide(state));
  renderGuide();
  app.setChatStatus('已关闭开局引导，可以在左下角菜单里重新打开。');
});

// ---- Phone: LINE, 初星圈 (quest clues), Hatsuboshi Today (whereabouts), music ----------
const FREE_PHONE_APPS = ['line', 'sns', 'today', 'music'];
let lineUnread = false;

function phoneLead() {
  const roster = Object.values(state?.roster || {});
  return roster.find((entry) => entry.isProduced) || roster.find((entry) => entry.met) || null;
}

/** The save's phone, with every idol the producer has met already in LINE. */
function freePhoneState() {
  let phone = normalizePhoneState(state?.phone, { defaultIdol: phoneLead()?.name || '藤田琴音' });
  for (const entry of Object.values(state?.roster || {})) {
    if (entry.met || entry.isProduced) phone = addPhoneFriend(phone, entry.name).phone;
  }
  return phone;
}

/** Unrecorded clue posts (with the record button), then the recorded ones, newest first. */
function freeSnsFeedPosts() {
  const clock = formatFreeClock(state.clockMinutes).replace(/^\S+\s/, '');
  const open = questSnsPosts(state).map((post) => ({
    key: `quest:${post.questId}:${post.stepId}`,
    id: post.questId,
    author: post.author,
    text: post.text,
    time: clock,
    note: post.questTitle,
    clueNote: '记下这条线索，任务会推进到下一步。',
    actionLabel: '记下这条线索',
    canLike: false,
  }));
  const openKeys = new Set(open.map((post) => post.key));
  const recorded = [...(state.snsArchive || [])].reverse()
    .filter((item) => !openKeys.has(item.key))
    .map((item) => ({
      key: item.key,
      id: item.questId,
      author: item.author,
      text: item.text,
      time: item.day === state.day ? item.time : `第${item.day}日`,
      note: item.questTitle,
      clueNote: `已记下${item.day === state.day ? '' : `（第${item.day}日）`}，进度看右侧「任务」。`,
      canLike: false,
    }));
  return [...open, ...recorded];
}

function freeTodayFeed() {
  const clock = formatFreeClock(state.clockMinutes).replace(/^\S+\s/, '');
  const weather = weatherForDay(state.day);
  const items = [{ key: `today:${state.day}`, time: `第${state.day}日`, text: `${weekdayForDay(state.day).label}，${weather.label}。`, note: '天气' }];
  const locations = resolveFreeWorldLocations(state, { l1Resolver: resolveRealL1 });
  for (const [idolId, info] of Object.entries(locations)) {
    const entry = state.roster?.[idolId];
    if (!entry?.met && !entry?.isProduced) continue;
    const place = getSandboxLocation(info.locationId)?.label || '';
    items.push({ key: `today:${idolId}`, time: clock, text: `${entry.name}在${place}${info.activity ? `，${info.activity}` : ''}。`, note: '去向' });
  }
  if (items.length === 1) {
    items.push({ key: 'today:hint', time: clock, text: '结识偶像后，这里会显示她们此刻在哪里、在做什么。', note: '提示' });
  }
  for (const quest of (state.quests || []).filter((q) => q.status === 'active')) {
    const step = quest.steps?.[quest.currentStepIndex];
    if (step) items.push({ key: `today:quest:${quest.id}`, time: '任务', text: `${quest.title}：${step.summary}`, note: '进行中' });
  }
  return items;
}

function unseenSnsCount() {
  const seen = new Set(state?.snsSeen || []);
  return freeSnsFeedPosts().filter((post) => post.actionLabel && !seen.has(post.key)).length;
}

function renderPhoneBadge() {
  if (!state) return;
  const count = unseenSnsCount() + (lineUnread ? 1 : 0);
  setBadge('freePhoneBadge', count);
}

function lineContextFor(name) {
  const idolId = canonicalFreeIdolId(name);
  const entry = state?.roster?.[idolId];
  const here = getSandboxLocation(state.currentLocationId)?.label || '';
  const where = idolId ? resolveFreeWorldLocations(state, { l1Resolver: resolveRealL1 })[idolId] : null;
  const profile = activeProducerProfile();
  return [
    `【自由沙盒现状】第${state.day}日 ${formatFreeClock(state.clockMinutes)}，制作人在${here}。`,
    profile.name ? `制作人名称：${profile.name}。` : '',
    profile.bio ? `制作人额外设定：${profile.bio}` : '',
    entry ? `她与制作人的关系：${relationTierFor(entry).label}，好感 ${entry.affection}${entry.isProduced ? '；她是制作人的担当' : '；她还不是制作人的担当'}。` : '',
    where ? `她此刻在${getSandboxLocation(where.locationId)?.label || ''}${where.activity ? `（${where.activity}）` : ''}。` : '',
    '【手机约见面规则】如果制作人在消息里约你去某个具体地点见面（例如图书馆、声乐练习室、食堂、咖啡馆等），且你答应前往，请在回复里自然写出那个地点的名字（例如“好呀，我现在就去图书馆等你”），系统会自动把你安排过去。',
  ].filter(Boolean).join('\n');
}

const PHONE_REFUSE_RE = /不去|没空|没时间|不行|改天|下次吧|太忙|去不了|不了吧/;

function maybeScheduleFromPhoneLine(idolName, replyText) {
  if (!state || !idolName) return;
  const reply = String(replyText || '').trim();
  if (!reply || PHONE_REFUSE_RE.test(reply)) return;
  const thread = state.phone?.messages?.[idolName] || [];
  const lastUser = [...thread].reverse().find((m) => m.role === 'user')?.text || '';

  // Check destination in idol's reply first, then fall back to producer's invitation message.
  let intent = resolveLocationIntent(reply);
  if (intent.kind !== 'exact' && /来|去|见|等|到|过来|汇合|碰面/.test(lastUser)) {
    intent = resolveLocationIntent(lastUser);
  }
  if (intent.kind !== 'exact') return;
  // Require movement/meeting cue in either user invite or idol reply so casual mentions don't relocate her.
  if (!/来|去|见|等|过来|汇合|碰面|出发|过去|这就/.test(`${lastUser} ${reply}`)) return;

  const res = scheduleIdolMeeting(state, idolName, intent.locationId, {
    activity: `应制作人手机消息来到${intent.label}等你`,
  });
  if (!res.ok) return;
  state = writeFreeSandboxSave(res.state);
  renderHud();
  app.setChatStatus(`📱 ${idolName}已答应前往「${res.locationLabel}」等你！`);
}

const freePhone = mountSandboxPhone({
  apps: FREE_PHONE_APPS,
  getClockLabel: () => (state ? formatFreeClock(state.clockMinutes).replace(/^\S+\s/, '') : ''),
  getDayLabel: () => (state ? `第${state.day}日 · ${weekdayForDay(state.day).label}` : ''),
  getSideFeed: () => (state ? { today: freeTodayFeed(), posts: freeSnsFeedPosts() } : { today: [], posts: [] }),
  onSideFeedSeen: (keys) => {
    if (!state || !keys?.length) return;
    const seen = new Set(state.snsSeen || []);
    const fresh = keys.filter((key) => key && String(key).startsWith('quest:') && !seen.has(key));
    if (!fresh.length) return;
    state = writeFreeSandboxSave({ ...state, snsSeen: [...seen, ...fresh] });
    renderPhoneBadge();
  },
  onPostAction: (questId) => {
    const post = questSnsPosts(state).find((item) => item.questId === questId);
    if (!post) return;
    // Keep the post in 初星圈 after the step moves on.
    state = archiveSnsPost(state, post, { time: formatFreeClock(state.clockMinutes).replace(/^\S+\s/, '') });
    const done = completeQuestStep(state, questId);
    state = writeFreeSandboxSave(done.state);
    app.setChatStatus(`从初星圈记下了线索，任务「${post.questTitle}」推进了！`);
    renderHud();
  },
  getPhone: () => freePhoneState(),
  setPhone: (nextPhone) => {
    if (!state) return;
    state = writeFreeSandboxSave({ ...state, phone: normalizePhoneState(nextPhone, { defaultIdol: phoneLead()?.name || '藤田琴音' }) });
  },
  getExtraContext: (name) => (state ? lineContextFor(name) : ''),
  getWorldbookEntries: async () => {
    await worldbookReady;
    return tavernBook;
  },
  onIncomingMessage: ({ idol, text }) => {
    maybeScheduleFromPhoneLine(idol, text);
    if (!freePhone?.isViewingThread?.(idol)) {
      lineUnread = true;
      renderPhoneBadge();
    }
    try {
      freePhoneNotifier?.notify({ idol, text, time: formatFreeClock(state.clockMinutes).replace(/^\S+\s/, '') });
    } catch (error) {
      console.warn('[free-sandbox] 手机通知横幅显示失败', error);
    }
  },
  onThreadOpen: (idol) => {
    lineUnread = false;
    freePhoneNotifier?.drop(idol);
    renderPhoneBadge();
  },
});

const freePhoneNotifier = mountPhoneNotifier({
  container: document.querySelector('.sandbox-home-app') || document.body,
  isSuppressed: (idol) => Boolean(freePhone?.isViewingThread?.(idol)),
  onOpen: (idol) => {
    lineUnread = false;
    freePhone.openThread(idol);
    renderPhoneBadge();
  },
});

$('freePhoneBtn').addEventListener('click', () => {
  if (!state) return;
  // Unseen clues: open straight into 初星圈; otherwise the home screen.
  freePhone.open(unseenSnsCount() ? 'sns' : '');
});

// Wire UI events
document.querySelectorAll('[data-start-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setupStartMode = btn.dataset.startMode;
    document.querySelectorAll('[data-start-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderSetupScreen();
  });
});

document.querySelectorAll('[data-romance-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setupRomanceMode = btn.dataset.romanceMode;
    document.querySelectorAll('[data-romance-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderSetupScreen();
  });
});

$('freeStartBtn').addEventListener('click', () => {
  const fresh = createFreeSandboxState({
    startMode: setupStartMode,
    initialIdolId: setupPickedIdol,
    romanceMode: setupRomanceMode,
  });
  enterSandbox(fresh);
});

function openMap() {
  $('freeMapDialog').hidden = false;
  syncMapTabs();
  renderMapModal();
}

$('freeMapBtn').addEventListener('click', openMap);
$('freePlaceChip').addEventListener('click', openMap);

$('freeQuestBtn').addEventListener('click', () => {
  $('freeQuestDialog').hidden = false;
  renderQuestModal();
});

$('freeGenQuestBtn').addEventListener('click', () => void generateAiQuestBlueprint());

$('freeLiveCloseBtn').addEventListener('click', () => {
  $('freeLiveDialog').hidden = true;
  $('freeLiveFrame').src = 'about:blank';
  activeLiveIdolId = '';
});

$('freeLiveFinishBtn').addEventListener('click', () => {
  const id = activeLiveIdolId;
  $('freeLiveDialog').hidden = true;
  $('freeLiveFrame').src = 'about:blank';
  activeLiveIdolId = '';
  if (!id) return;
  state = writeFreeSandboxSave(markFirstLiveCleared(state, id));
  const name = state.roster?.[id]?.name || id;
  app.setChatStatus(`恭喜！${name}的初次公演 3D Live 圆满成功！（初星币 +800，好感 +15）`);
  renderHud();
});

function openRoster() {
  $('freeRosterDialog').hidden = false;
  renderRosterModal();
  guideTick('roster');
}

$('sandboxSuggestBtn')?.addEventListener('click', () => {
  const panel = $('sandboxSuggestPanel');
  if (!panel) return;
  panel.hidden = !panel.hidden;
  $('sandboxSuggestBtn')?.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
});

$('freeRosterBtn').addEventListener('click', openRoster);

$('freeSleepBtn').addEventListener('click', () => {
  state = sleepToNextDay(state);
  state = syncAllActiveQuestSchedules(state);
  state = pinPresentActors(state, state.currentLocationId, { l1Resolver: resolveRealL1 });
  state = writeFreeSandboxSave(state);
  guideTick('sleep', { quiet: true });
  renderHud();
  const latestNews = (state.dailyRelationNews || []).find((n) => n.day === state.day);
  const newsNote = latestNews ? `（校园小闻：${latestNews.text}）` : '';
  const morningNote = `第 ${state.day} 日清晨，在制作人公寓醒来，体力已恢复满值。准备出门去初星学园吧！${newsNote}`;
  const cohabitingHere = Object.values(state.roster || {}).filter((e) => e.cohabiting);
  if (cohabitingHere.length && state.currentLocationId === APARTMENT_LOCATION_ID) {
    void triggerCohabitationMorningScene(cohabitingHere, morningNote);
  } else {
    presentLocationScene(morningNote);
  }
  void ensureDailySideQuests({ quiet: false });
});

$('freeResetBtn').addEventListener('click', () => {
  if (!window.confirm('确定清空自由沙盒存档并重新开局吗？（不会影响育成模式存档）')) return;
  clearFreeSandboxSave();
  state = null;
  closeMenu();
  $('freeGuideCard').hidden = true;
  renderSetupScreen();
  $('freeStart').hidden = false;
});

document.querySelectorAll('[data-map-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    mapMode = btn.dataset.mapTab;
    syncMapTabs();
    renderMapModal();
  });
});

document.querySelectorAll('[data-roster-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    rosterFilter = btn.dataset.rosterFilter;
    document.querySelectorAll('[data-roster-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderRosterModal();
  });
});

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const el = $(btn.dataset.closeModal);
    if (el) el.hidden = true;
  });
});

function readSandboxPicture() {
  try {
    return normalizeSandboxPicture(JSON.parse(localStorage.getItem(SANDBOX_PICTURE_KEY) || '{}'));
  } catch {
    return normalizeSandboxPicture(null);
  }
}

function applySandboxDialogueFontSize(source) {
  const picture = normalizeSandboxPicture(source);
  const root = document.querySelector('.sandbox-home-app');
  const cssSize = `${picture.dialogueFontSize}px`;
  root?.style.setProperty('--sandbox-dialogue-font-size', cssSize);
  const isDesktop = root?.classList.contains('is-desktop-layout');
  document.querySelectorAll('.sandbox-dialogue-card p').forEach((node) => {
    if (isDesktop) node.style.setProperty('font-size', cssSize, 'important');
    else node.style.removeProperty('font-size');
  });
  const input = $('sandboxDialogueFontSize');
  const output = $('sandboxDialogueFontSizeValue');
  if (input) input.value = String(picture.dialogueFontSize);
  if (output) output.textContent = cssSize;
}

function syncApiTransportFields() {
  const tavern = $('sandboxApiTransport')?.value === 'tavern';
  if ($('sandboxApiDirect')) $('sandboxApiDirect').hidden = tavern;
  if ($('sandboxApiTavern')) $('sandboxApiTavern').hidden = !tavern;
}

function fillSandboxSettings() {
  const stored = readStoredFreeChatSettings();
  if ($('sandboxApiBase')) $('sandboxApiBase').value = stored.baseUrl || '';
  if ($('sandboxApiModel')) $('sandboxApiModel').value = stored.model || '';
  if ($('sandboxApiKey')) $('sandboxApiKey').value = stored.apiKey || '';
  const source = $('sandboxTavernSource');
  if (source && !source.options.length) {
    TAVERN_SOURCES.forEach(({ id, label }) => source.add(new Option(label, id)));
  }
  if ($('sandboxApiTransport')) $('sandboxApiTransport').value = normalizeChatTransport(stored.transport);
  if (source) source.value = normalizeTavernSource(stored.tavernSource);
  if ($('sandboxTavernProxy')) $('sandboxTavernProxy').value = stored.tavernProxy || '';
  if ($('sandboxTavernPassword')) $('sandboxTavernPassword').value = stored.tavernPassword || '';
  syncApiTransportFields();
  const voice = resolveFishTtsSettings();
  if ($('sandboxTtsEnabled')) $('sandboxTtsEnabled').checked = Boolean(voice.enabled);
  if ($('sandboxTtsProxy')) $('sandboxTtsProxy').value = voice.proxyUrl || '';
  if ($('sandboxTtsModel')) $('sandboxTtsModel').value = voice.model || '';
  if ($('sandboxTtsKey')) $('sandboxTtsKey').value = voice.apiKey || '';
  const picture = readSandboxPicture();
  if ($('sandboxTaaEnabled')) $('sandboxTaaEnabled').checked = picture.taa;
  if ($('sandboxPlateSharpen')) $('sandboxPlateSharpen').checked = picture.plateSharpen;
  applySandboxDialogueFontSize(picture);
}

function saveSandboxPicture() {
  const picture = normalizeSandboxPicture({
    ...applyPictureTaaToggle(readSandboxPicture(), Boolean($('sandboxTaaEnabled')?.checked)),
    plateSharpen: Boolean($('sandboxPlateSharpen')?.checked),
    dialogueFontSize: $('sandboxDialogueFontSize')?.value,
  });
  localStorage.setItem(SANDBOX_PICTURE_KEY, JSON.stringify(picture));
  setLivePictureOptions(picture);
  applySandboxDialogueFontSize(picture);
  if ($('sandboxSettingsStatus')) $('sandboxSettingsStatus').textContent = '画面设置已保存在本机。';
}

function saveSandboxSettings() {
  saveSandboxPicture();
  const stored = readStoredFreeChatSettings();
  const next = mergeStoredChatSettings(stored, {
    baseUrl: $('sandboxApiBase')?.value,
    model: $('sandboxApiModel')?.value,
    apiKey: $('sandboxApiKey')?.value,
  }, { allowEmpty: true });
  next.transport = normalizeChatTransport($('sandboxApiTransport')?.value);
  next.tavernSource = normalizeTavernSource($('sandboxTavernSource')?.value);
  next.tavernProxy = normalizeTavernProxy($('sandboxTavernProxy')?.value);
  next.tavernPassword = String($('sandboxTavernPassword')?.value || '').trim();
  localStorage.setItem(SANDBOX_CHAT_SETTINGS_KEY, JSON.stringify(next));
  const voice = applyFishTtsSettings({
    enabled: Boolean($('sandboxTtsEnabled')?.checked),
    proxyUrl: $('sandboxTtsProxy')?.value || '',
    model: $('sandboxTtsModel')?.value || '',
    apiKey: $('sandboxTtsKey')?.value || '',
  }, {
    persist: true,
    onError: (message) => app.setChatStatus(String(message || '角色语音播放失败'), 'error'),
  });
  if ($('sandboxSettingsStatus')) {
    const proxyTyped = String($('sandboxTavernProxy')?.value || '').trim();
    const chatText = next.transport === 'tavern'
      ? (proxyTyped && !next.tavernProxy ? '反代地址要以 http:// 或 https:// 开头。' : next.model ? '经由 SillyTavern 转发。' : '还没填模型名。')
      : (next.baseUrl && next.model ? `API 与模型（${next.model}）已保存。` : 'API 或模型名未填写。');
    $('sandboxSettingsStatus').textContent = `设置已保存在本机。${chatText}${fishTtsStatus(voice)}`;
  }
  if (aiReady()) guideTick('api', { quiet: true });
}

function openSettingsDialog() {
  closeMenu();
  fillSandboxSettings();
  if ($('sandboxSettingsStatus')) $('sandboxSettingsStatus').textContent = '';
  $('freeSettingsDialog').hidden = false;
}

function updateProfileCount() {
  const bio = String($('freeProfileBio')?.value || '');
  if ($('freeProfileCount')) $('freeProfileCount').textContent = `${bio.length} / 1200 字`;
}

function openProfileDialog() {
  closeMenu();
  const profile = activeProducerProfile();
  if ($('freeProfileName')) $('freeProfileName').value = profile.name;
  if ($('freeProfileBio')) $('freeProfileBio').value = profile.bio;
  updateProfileCount();
  if ($('freeProfileStatus')) $('freeProfileStatus').textContent = '';
  $('freeProfileDialog').hidden = false;
}

function saveProducerProfile() {
  const name = String($('freeProfileName')?.value || '').trim().slice(0, 32);
  const bio = String($('freeProfileBio')?.value || '').trim().slice(0, 1200);
  if (state) {
    state = writeFreeSandboxSave(updateProducerProfile(state, { name, bio }));
  }
  try {
    const stored = readStoredFreeChatSettings();
    const next = {
      ...stored,
      userName: name || '制作人',
      producerProfile: bio,
    };
    localStorage.setItem(SANDBOX_CHAT_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  updateProfileCount();
  if ($('freeProfileStatus')) {
    $('freeProfileStatus').textContent = `已保存个人档案（${name || '制作人'}${bio ? ` · 额外设定 ${bio.length} 字` : ' · 暂无额外设定'}），后续 AI 对话、剧情与私聊会立刻生效。`;
  }
  guideTick('profile', { quiet: true });
}

function formatSaveTimestamp(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function applyLoadedSandboxState(loadedState, label = '存档') {
  const saved = writeFreeSandboxSave(loadedState);
  $('freeSavesDialog').hidden = true;
  $('freeStart').hidden = true;
  enterSandbox(saved);
  app.setChatStatus(`已读取${label}：第 ${saved.day} 日 ${formatFreeClock(saved.clockMinutes)} · ${getSandboxLocation(saved.currentLocationId).label}`);
}

function renderSavesModal() {
  const grid = $('freeSaveSlotGrid');
  if (!grid) return;
  const slots = listFreeSaveSlots();
  const canSaveNow = Boolean(state && state.started);
  if ($('freeExportSaveBtn')) $('freeExportSaveBtn').disabled = !canSaveNow;
  grid.replaceChildren();

  for (const slot of slots) {
    const card = document.createElement('div');
    card.className = 'free-roster-card';
    if (slot.empty) {
      card.innerHTML = `
        <div class="free-roster-badges">
          <strong>槽位 ${slot.slotId}</strong>
          <span class="free-badge">空槽位</span>
        </div>
        <div class="free-roster-meta">尚未存入存档。</div>
      `;
    } else {
      const m = slot.meta || {};
      const produced = (m.producedNames || []).length ? `担当：${m.producedNames.join('、')}` : '暂无担当';
      const lovers = (m.loverNames || []).length ? `｜恋人：${m.loverNames.join('、')}` : '';
      const timeStr = formatSaveTimestamp(slot.savedAt);
      card.innerHTML = `
        <div class="free-roster-badges">
          <strong>槽位 ${slot.slotId}</strong>
          <span class="free-badge is-produced">第 ${m.day || 1} 日（${escapeXml(m.weekday || '')}）${escapeXml(m.clock || '')}</span>
          <span class="free-badge is-l2">${escapeXml(m.locationLabel || '')}</span>
        </div>
        ${slot.note ? `<div style="font-weight:700;color:#2f2419;">${escapeXml(slot.note)}</div>` : ''}
        <div class="free-roster-meta">${escapeXml(m.producerName || '制作人')}｜${escapeXml(produced)}${escapeXml(lovers)}｜${m.coins ?? 0} 币${m.totalTurns ? `｜已演出 ${m.totalTurns} 幕` : ''}</div>
        ${timeStr ? `<div class="free-roster-meta">保存于：${escapeXml(timeStr)}</div>` : ''}
      `;
    }

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;';

    if (canSaveNow) {
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'free-top-btn is-accent';
      saveBtn.textContent = slot.empty ? '存入此槽位' : '覆盖存档';
      saveBtn.addEventListener('click', () => {
        if (!slot.empty && !window.confirm(`确定覆盖「槽位 ${slot.slotId}」的现有存档吗？`)) return;
        const note = String($('freeSaveNoteInput')?.value || '').trim();
        const res = saveFreeSandboxToSlot(slot.slotId, state, { note });
        if (!res.ok) {
          if ($('freeSavesStatus')) $('freeSavesStatus').textContent = res.reason;
          return;
        }
        if ($('freeSaveNoteInput')) $('freeSaveNoteInput').value = '';
        if ($('freeSavesStatus')) $('freeSavesStatus').textContent = `已保存到「槽位 ${slot.slotId}」（第 ${res.meta.day} 日 ${res.meta.clock} · ${res.meta.locationLabel}）。`;
        renderSavesModal();
      });
      row.append(saveBtn);
    }

    if (!slot.empty) {
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'free-top-btn';
      loadBtn.textContent = '读取';
      loadBtn.addEventListener('click', () => {
        if (canSaveNow && !window.confirm(`确定读取「槽位 ${slot.slotId}」？当前未手动存入槽位的进度将被替换。`)) return;
        const res = loadFreeSandboxFromSlot(slot.slotId);
        if (!res.ok || !res.state) {
          if ($('freeSavesStatus')) $('freeSavesStatus').textContent = res.reason || '读档失败';
          return;
        }
        applyLoadedSandboxState(res.state, `槽位 ${slot.slotId}`);
      });
      row.append(loadBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'free-top-btn';
      delBtn.textContent = '删除';
      delBtn.addEventListener('click', () => {
        if (!window.confirm(`确定删除「槽位 ${slot.slotId}」的存档吗？`)) return;
        deleteFreeSaveSlot(slot.slotId);
        if ($('freeSavesStatus')) $('freeSavesStatus').textContent = `已删除「槽位 ${slot.slotId}」。`;
        renderSavesModal();
      });
      row.append(delBtn);
    }

    card.append(row);
    grid.append(card);
  }
}

function openSavesDialog() {
  closeMenu();
  if ($('freeSavesStatus')) $('freeSavesStatus').textContent = '';
  renderSavesModal();
  $('freeSavesDialog').hidden = false;
}

$('freeSavesBtn')?.addEventListener('click', openSavesDialog);
$('freeMenuSavesBtn')?.addEventListener('click', openSavesDialog);
$('freeStartLoadBtn')?.addEventListener('click', openSavesDialog);

$('freeExportSaveBtn')?.addEventListener('click', () => {
  if (!state || !state.started) return;
  const jsonText = serializeFreeSandboxExport(state);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  a.href = url;
  a.download = `hatsu-free-sandbox-day${state.day}-${stamp}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  if ($('freeSavesStatus')) $('freeSavesStatus').textContent = `已导出存档文件：${a.download}`;
});

$('freeImportSaveBtn')?.addEventListener('click', () => {
  const input = $('freeImportSaveInput');
  if (!input) return;
  input.value = '';
  input.click();
});

$('freeImportSaveInput')?.addEventListener('change', async (ev) => {
  const file = ev.target?.files?.[0];
  if (!file) return;
  try {
    const raw = await file.text();
    const res = parseFreeSandboxImport(raw);
    if (!res.ok || !res.state) {
      if ($('freeSavesStatus')) $('freeSavesStatus').textContent = res.reason || '导入失败';
      return;
    }
    const summary = `第 ${res.meta.day} 日 ${res.meta.clock} · ${res.meta.locationLabel}`;
    if (state?.started && !window.confirm(`确定导入「${file.name}」（${summary}）并替换当前进度吗？`)) return;
    applyLoadedSandboxState(res.state, `导入存档（${file.name}）`);
  } catch (err) {
    if ($('freeSavesStatus')) $('freeSavesStatus').textContent = `读取文件失败：${err?.message || err}`;
  }
});

$('freeProfileBtn')?.addEventListener('click', openProfileDialog);
$('freeMenuProfileBtn')?.addEventListener('click', openProfileDialog);
$('freeProfileSaveBtn')?.addEventListener('click', saveProducerProfile);
$('freeProfileBio')?.addEventListener('input', updateProfileCount);

$('freeSettingsBtn')?.addEventListener('click', openSettingsDialog);
$('freeMenuSettingsBtn')?.addEventListener('click', openSettingsDialog);
$('sandboxSaveSettingsBtn')?.addEventListener('click', saveSandboxSettings);
$('sandboxApiTransport')?.addEventListener('change', syncApiTransportFields);
['sandboxApiTransport', 'sandboxTavernSource', 'sandboxTavernProxy', 'sandboxTavernPassword', 'sandboxApiBase', 'sandboxApiModel', 'sandboxApiKey', 'sandboxTtsEnabled', 'sandboxTtsProxy', 'sandboxTtsModel', 'sandboxTtsKey'].forEach((id) => {
  $(id)?.addEventListener('change', saveSandboxSettings);
});
['sandboxTaaEnabled', 'sandboxPlateSharpen'].forEach((id) => {
  $(id)?.addEventListener('change', saveSandboxPicture);
});
$('sandboxDialogueFontSize')?.addEventListener('input', () => {
  applySandboxDialogueFontSize({ ...readSandboxPicture(), dialogueFontSize: $('sandboxDialogueFontSize')?.value });
});
$('sandboxDialogueFontSize')?.addEventListener('change', saveSandboxPicture);

setLivePictureOptions(readSandboxPicture());
fillSandboxSettings();

// Debug handle, like window.hatsuSandboxHome on the produce page.
window.hatsuFreeSandbox = { app, get state() { return state; } };

// Boot
if (state && state.started) {
  enterSandbox(state);
} else {
  renderSetupScreen();
  $('freeStart').hidden = false;
}
