import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeSideStoryDay,
  combineRewards,
  normalizeSideStory,
  normalizeSideStoryBoard,
  refreshSideStoryClock,
  settleSideStory,
  sideStoryAt,
  triggerSideStory,
  visibleClues,
} from '../sandbox/sandbox-side-story.js';

const at = (h, m = 0) => h * 60 + m;

// 示例一：琴音和星南的玩具店支线（直接赴约，无触发物）
const toyShop = () => ({
  id: 'ss-3-1',
  day: 3,
  kind: 'meetup',
  title: '玩具店的捧场',
  cast: ['琴音', '星南'],
  premise: '琴音在商店街玩具店打工办活动，星南说一定会来。',
  clues: [
    { channel: 'today', text: '下午三点左右，商店街的玩具店似乎有偶像出没。', revealAt: '08:00' },
    {
      channel: 'feed', author: '藤田琴音', text: '下午在商店街玩具店打工，有活动！求捧场～', revealAt: '09:00',
      replies: [{ author: '十王星南', text: '我一定会来的！！！' }],
    },
  ],
  trigger: { type: 'arrive', locationId: 'outing_shopping_street', window: { start: '15:00', end: '16:30' } },
  rewards: { produced: { Vi: 12 }, bond: { 藤田琴音: 3, 十王星南: 4 } },
  missedBrief: '琴音晚上发了合照：今天谢谢大家来捧场！',
});

// 示例二：莉莉娅的钥匙扣支线（触发物 + 分支）
const keychain = () => ({
  id: 'ss-3-2',
  day: 3,
  kind: 'item',
  title: '希尔维斯塔钥匙扣',
  cast: ['莉莉娅'],
  clues: [{ channel: 'board', text: '谁捡到希尔维斯塔钥匙扣，请送到宿舍 2 号楼保安处，拜托了。', revealAt: '10:00' }],
  trigger: { type: 'pickup', locationId: 'inner_garden', window: { start: '10:00', end: '14:00' } },
  item: { name: '希尔维斯塔钥匙扣', description: '新买的动画同人钥匙扣。', owner: '葛城莉莉娅' },
  settle: { locationId: 'dorm_terrace', window: { start: '12:00', end: '18:00' } },
  choices: [
    { id: 'leave', label: '把钥匙扣放在保安亭后离开', rewards: { bond: { 葛城莉莉娅: 2 } } },
    { id: 'wait', label: '等等看是谁来拿钥匙扣', rewards: { bond: { 葛城莉莉娅: 6 } } },
  ],
  rewards: { bond: { 葛城莉莉娅: 2 }, coins: 0 },
});

const baseState = () => ({
  day: 3,
  idolId: '藤田琴音',
  time: { clockMinutes: at(8) },
  stats: { stamina: 80, stress: 0, trust: 10, Vo: 0, Da: 0, Vi: 0 },
  wallet: { coins: 0, fame: 0 },
  idolAffinity: {},
  inventory: [],
  sideStories: normalizeSideStoryBoard({ day: 3, items: [toyShop(), keychain()] }),
});

test('两个示例都能通过校验，别名统一成正式名', () => {
  const meetup = normalizeSideStory(toyShop());
  assert.deepEqual(meetup.cast, ['藤田琴音', '十王星南']);
  assert.deepEqual(meetup.trigger.window, { start: at(15), end: at(16, 30) });
  assert.equal(meetup.clues[0].author, 'Hatsuboshi Today');
  assert.equal(meetup.settle, null);
  const item = normalizeSideStory(keychain());
  assert.equal(item.clues[0].author, '匿名');
  assert.equal(item.settle.requiresItem, true);
  assert.equal(item.choices.length, 2);
});

test('机制字段不合法时整条丢弃', () => {
  const broken = [
    { ...toyShop(), trigger: { ...toyShop().trigger, locationId: '玩具店' } },
    { ...toyShop(), trigger: { ...toyShop().trigger, window: { start: '15:10', end: '16:00' } } },
    { ...toyShop(), trigger: { ...toyShop().trigger, window: { start: '15:00', end: '15:15' } } },
    { ...toyShop(), clues: [] },
    { ...toyShop(), kind: 'item' },
    { ...keychain(), item: null },
    { ...keychain(), settle: null },
    { ...keychain(), settle: { locationId: 'dorm_terrace', window: { start: '08:00', end: '10:00' } } },
    { ...toyShop(), clues: [{ channel: 'feed', author: '月村手毬', text: '不在名单里的人发帖' }] },
  ];
  for (const raw of broken) assert.equal(normalizeSideStory(raw), null, JSON.stringify(raw).slice(0, 80));
});

test('奖励按上限截断，分支奖励叠加在基础奖励上', () => {
  const story = normalizeSideStory({ ...toyShop(), rewards: { produced: { Vi: 99 }, bond: { 琴音: 50, 不存在: 3 }, coins: 9999 } });
  assert.deepEqual(story.rewards, { produced: { Vi: 30 }, bond: { 藤田琴音: 10 }, coins: 300, fame: 0 });
  assert.deepEqual(combineRewards({ bond: { 莉莉娅: 2 } }, { bond: { 葛城莉莉娅: 6 } }).bond, { 葛城莉莉娅: 8 });
});

test('线索到点公开，窗口过了标记为错过', () => {
  let board = baseState().sideStories;
  let result = refreshSideStoryClock(board, at(8));
  assert.deepEqual(result.hinted, ['ss-3-1']);
  assert.equal(visibleClues(result.board, at(8)).feed.length, 0);
  assert.equal(visibleClues(result.board, at(9)).feed[0].replies[0].author, '十王星南');
  result = refreshSideStoryClock(result.board, at(16, 30));
  assert.deepEqual(result.missed.sort(), ['ss-3-1', 'ss-3-2']);
  board = result.board;
  assert.equal(sideStoryAt(board, { locationId: 'outing_shopping_street', minutes: at(15) }), null);
});

test('直接赴约：在窗口内到场触发，当场结算，奖励写进存档', () => {
  const state = baseState();
  const found = sideStoryAt(state.sideStories, { locationId: 'outing_shopping_street', minutes: at(15, 15) });
  assert.equal(found.phase, 'trigger');
  assert.equal(sideStoryAt(state.sideStories, { locationId: 'outing_shopping_street', minutes: at(14, 45) }), null);
  const triggered = triggerSideStory(state.sideStories, found.story.id, { day: 3, minutes: at(15, 15) });
  assert.equal(triggered.ok, true);
  const settled = settleSideStory({ ...state, sideStories: triggered.board }, 'ss-3-1', { minutes: at(16), outcome: '星南带来了一大群粉丝。' });
  assert.equal(settled.ok, true);
  assert.equal(settled.state.stats.Vi, 12);
  assert.equal(settled.state.stats.trust, 13, '担当的好感写进 stats.trust');
  assert.equal(settled.state.idolAffinity['十王星南'], 4, '其他偶像写进 idolAffinity');
  assert.equal(settled.state.sideStories.items[0].status, 'settled');
  assert.equal(settleSideStory(settled.state, 'ss-3-1').ok, false, '不能重复结算');
});

test('触发物：捡到进背包，带着它到结算地点，必须选分支', () => {
  const state = baseState();
  const pick = sideStoryAt(state.sideStories, { locationId: 'inner_garden', minutes: at(11) });
  assert.equal(pick.phase, 'trigger');
  const picked = triggerSideStory(state.sideStories, 'ss-3-2', { day: 3, minutes: at(11), inventory: [] });
  assert.equal(picked.inventory[0].status, 'held');
  assert.equal(sideStoryAt(picked.board, { locationId: 'dorm_terrace', minutes: at(13), inventory: [] }), null, '没带触发物不能结算');
  const settle = sideStoryAt(picked.board, { locationId: 'dorm_terrace', minutes: at(13), inventory: picked.inventory });
  assert.equal(settle.phase, 'settle');
  const next = { ...state, sideStories: picked.board, inventory: picked.inventory };
  assert.equal(settleSideStory(next, 'ss-3-2').reason, 'choice_required');
  const done = settleSideStory(next, 'ss-3-2', { choiceId: 'wait', minutes: at(13) });
  assert.equal(done.state.idolAffinity['葛城莉莉娅'], 8);
  assert.equal(done.state.inventory[0].status, 'delivered');
});

test('一天结束：未结算的进存档，持有的触发物作废，换成新的空支线板', () => {
  const state = baseState();
  const picked = triggerSideStory(state.sideStories, 'ss-3-2', { day: 3, minutes: at(11) });
  const closed = closeSideStoryDay({ ...state, sideStories: picked.board, inventory: picked.inventory }, 4);
  assert.deepEqual(closed.sideStories, { day: 4, items: [] });
  assert.deepEqual(closed.archived.map((item) => [item.id, item.status]), [['ss-3-1', 'expired'], ['ss-3-2', 'expired']]);
  assert.equal(closed.archived[0].outcome, '琴音晚上发了合照：今天谢谢大家来捧场！');
  assert.equal(closed.inventory[0].status, 'expired');
});
