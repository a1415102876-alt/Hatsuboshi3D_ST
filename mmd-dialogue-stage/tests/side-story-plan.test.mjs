import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySideStoryClueText,
  pickSideStorySeeds,
  planSideStoryBoard,
  sideStoryCompanionBonus,
  sideStoryFeedKeys,
  sideStoryPhoneFeed,
} from '../sandbox/sandbox-side-story-plan.js';
import { refreshSideStoryClock } from '../sandbox/sandbox-side-story.js';

const story = (idols, locationId, start, end) => ({ idols, locationId, start, end, premise: `${idols[0]}在${locationId}。`, brief: `${idols[0]}在${locationId}的小事。` });
const guide = {
  day: 2,
  stories: [
    story(['月村手毬', '秦谷美铃'], 'idol_rooftop', 510, 540),
    story(['花海咲季', '仓本千奈'], 'dance_room', 600, 645),
    story(['十王星南', '雨夜燕'], 'dance_room', 720, 780),
    story(['葛城莉莉娅', '紫云清夏'], 'outing_cafe', 930, 1020),
    story(['有村麻央', '姬崎莉波'], 'courtyard', 945, 990),
  ],
};

test('挑选种子：来得及赶去、地点不重复、时间不重叠，并且结果固定', () => {
  const seeds = pickSideStorySeeds(guide, { day: 2, now: 480, producedIdolId: '藤田琴音' });
  assert.equal(seeds.length, 2);
  assert.ok(seeds.every(({ story: item }) => item.start >= 540), '08:30 那件来不及');
  assert.notEqual(seeds[0].story.locationId, seeds[1].story.locationId);
  assert.ok(seeds[0].story.end <= seeds[1].story.start);
  assert.deepEqual(pickSideStorySeeds(guide, { day: 2, now: 480 }), pickSideStorySeeds(guide, { day: 2, now: 480 }));
  assert.equal(pickSideStorySeeds({ ...guide, day: 1 }, { day: 2 }).length, 0, '不是今天的故事指导不用');
});

test('模板支线可以直接上线：线索、窗口、好感都来自故事指导', () => {
  const board = planSideStoryBoard(guide, { day: 2, now: 480 });
  assert.equal(board.items.length, 2);
  const first = board.items[0];
  assert.equal(first.kind, 'meetup');
  assert.deepEqual(Object.keys(first.rewards.bond), first.cast);
  assert.equal(first.clues[0].channel, 'today');
  assert.equal(first.clues[1].author, first.cast[0]);
  const feed = sideStoryPhoneFeed({ day: 2, time: { clockMinutes: 480 }, sideStories: refreshSideStoryClock(board, 480).board });
  assert.equal(feed.today.length, 2);
  assert.deepEqual(sideStoryFeedKeys({ day: 2, time: { clockMinutes: 480 }, sideStories: board }).slice(0, 2), feed.today.map((item) => item.key));
});

test('AI 文案只改文字；作者不在名单里或支线已经触发时保持原样', () => {
  const board = planSideStoryBoard(guide, { day: 2, now: 480 });
  const [a, b] = board.items;
  const reply = JSON.stringify({ items: [
    { id: a.id, title: '新标题', today: '新的播报', post: { author: a.cast[1], text: '新的动态' }, reply: { author: a.cast[0], text: '来！' }, missed: '余波' },
    { id: b.id, title: '不该生效', post: { author: '月村手毬', text: '冒名动态' } },
  ] });
  const dressed = applySideStoryClueText(board, reply);
  const first = dressed.board.items[0];
  assert.equal(first.title, '新标题');
  assert.equal(first.clues[1].author, a.cast[1]);
  assert.deepEqual(first.clues[1].replies, [{ author: a.cast[0], text: '来！' }]);
  assert.deepEqual(first.trigger, a.trigger, '机制字段不变');
  assert.equal(dressed.board.items[1].clues[1].author, b.cast[0], '冒名作者被拒绝');
  const locked = { ...board, items: [{ ...a, status: 'triggered' }, b] };
  assert.equal(applySideStoryClueText(locked, reply).board.items[0].title, a.title);
  assert.equal(applySideStoryClueText(board, 'not json').changed, 0);
});

test('担当同行加成按地点给能力', () => {
  assert.deepEqual(sideStoryCompanionBonus({ trigger: { locationId: 'dance_room' } }), { produced: { Da: 6 } });
  assert.deepEqual(sideStoryCompanionBonus({ trigger: { locationId: 'outing_cafe' } }), { produced: { Vi: 6 } });
});
