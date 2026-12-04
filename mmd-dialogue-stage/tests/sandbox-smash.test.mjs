import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FIGHTER_LIST,
  IDOL_SMASH_PROFILES,
  SMASH_FIGHTERS,
  SMASH_STAGES,
  SMASH_WORLD,
  STAGE_LIST,
  computeKnockbackSpeed,
  computeSmashAiInput,
  createSmashMatch,
  stepSmashMatch,
} from '../sandbox/sandbox-smash-engine.js';
import { createSandboxState } from '../sandbox/sandbox-core.js';
import { applyGameResult } from '../sandbox/sandbox-shop.js';

test('4 fighters, 2 classic stages, and all 13 idol AI profiles are configured', () => {
  assert.equal(FIGHTER_LIST.length, 4);
  assert.deepEqual(FIGHTER_LIST.map((f) => f.id).sort(), ['devil', 'hamster', 'hatsumi', 'pinya']);
  assert.equal(STAGE_LIST.length, 2);
  assert.equal(SMASH_STAGES.final.platforms.length, 0);
  assert.equal(SMASH_STAGES.battlefield.platforms.length, 2);
  assert.equal(Object.keys(IDOL_SMASH_PROFILES).length, 13);
  assert.equal(IDOL_SMASH_PROFILES['花海咲季'].rank, '大象段位');
  assert.equal(IDOL_SMASH_PROFILES['葛城莉莉娅'].rank, '传奇猛犸');
  assert.ok(IDOL_SMASH_PROFILES['葛城莉莉娅'].edgeGuard > IDOL_SMASH_PROFILES['花海咲季'].edgeGuard);
});

test('simplified knockback formula scales linearly with damage percent and triggers hitstop', () => {
  const move = SMASH_FIGHTERS.hatsumi.moves.smash;
  const kb0 = computeKnockbackSpeed(0, move, 1.0);
  const kb100 = computeKnockbackSpeed(100, move, 1.0);
  assert.equal(kb0, move.baseKb);
  assert.equal(kb100, move.baseKb + 100 * move.kbScale);
  assert.ok(kb100 > kb0 * 2);

  const match = createSmashMatch({ playerFighter: 'hatsumi', aiFighter: 'hamster', stageId: 'final' });
  match.fighters[0].x = 450;
  match.fighters[1].x = 490;
  match.fighters[0].facing = 1;
  // Trigger horizontal smash (right + attack)
  stepSmashMatch(match, { right: true, attack: true }, SMASH_WORLD.fixedDt, {});
  for (let i = 0; i < 16; i += 1) {
    stepSmashMatch(match, {}, SMASH_WORLD.fixedDt, {});
  }
  assert.ok(match.fighters[1].damage > 0, 'opponent should take damage');
  assert.ok(match.fighters[1].vx > 200, 'opponent should be launched horizontally');
});

test('Pinya special B super armor absorbs hits without knockback or hitstun', () => {
  const match = createSmashMatch({ playerFighter: 'pinya', aiFighter: 'hatsumi', stageId: 'final' });
  match.fighters[0].x = 460;
  match.fighters[1].x = 505;
  match.fighters[0].facing = 1;
  match.fighters[1].facing = -1;
  // Pinya starts special B (super armor) and opponent jabs simultaneously
  stepSmashMatch(match, { special: true }, SMASH_WORLD.fixedDt, { attack: true });
  for (let i = 0; i < 12; i += 1) {
    stepSmashMatch(match, {}, SMASH_WORLD.fixedDt, {});
  }
  assert.notEqual(match.fighters[0].state, 'hitstun', 'armored Pinya should not enter hitstun');
});

test('Hatsumi special B fires a star projectile that damages the opponent', () => {
  const match = createSmashMatch({ playerFighter: 'hatsumi', aiFighter: 'pinya', stageId: 'final' });
  match.fighters[0].x = 320;
  match.fighters[1].x = 520;
  match.fighters[0].facing = 1;
  stepSmashMatch(match, { special: true }, SMASH_WORLD.fixedDt, {});
  let sawProj = false;
  for (let i = 0; i < 40; i += 1) {
    stepSmashMatch(match, {}, SMASH_WORLD.fixedDt, {});
    if (match.projectiles.length > 0) sawProj = true;
  }
  assert.equal(sawProj, true);
  assert.ok(match.fighters[1].damage > 0);
});

test('anti-suicide AI immediately prioritizes double-jump and Up+B recovery when offstage', () => {
  const match = createSmashMatch({ playerFighter: 'hatsumi', aiFighter: 'pinya', idolId: '花海咲季', stageId: 'final' });
  const ai = match.fighters[1];
  const stage = SMASH_STAGES.final;
  // Drop AI off the right edge, falling below stage height
  ai.x = stage.main.x + stage.main.w + 68;
  ai.y = stage.main.y + 30;
  ai.vx = 90;
  ai.vy = 140;
  ai.onGround = false;
  ai.jumpsLeft = 1;
  ai.upBUsed = false;

  const firstInput = computeSmashAiInput(match, 1, SMASH_WORLD.fixedDt);
  assert.equal(firstInput.left, true, 'AI off right edge must steer left toward center');
  assert.equal(firstInput.jump, true, 'AI must trigger remaining jump first');

  // Step 150 frames (~2.5s): AI should land back safely on the main stage with all stocks intact
  for (let i = 0; i < 150; i += 1) {
    stepSmashMatch(match, {}, SMASH_WORLD.fixedDt);
  }
  assert.equal(ai.stocks, 2, 'AI must not self-destruct');
  assert.ok(ai.x >= stage.main.x && ai.x <= stage.main.x + stage.main.w, 'AI should recover onto main stage');
});

test('2-stock KO ends match and integrates cleanly with sandbox applyGameResult', () => {
  const match = createSmashMatch({ playerFighter: 'hatsumi', aiFighter: 'hamster', idolId: '藤田琴音', stocks: 2 });
  // Force 2 KOs on AI
  for (let ko = 0; ko < 2; ko += 1) {
    match.fighters[1].state = 'jump';
    match.fighters[1].x = SMASH_WORLD.blastRight + 50;
    stepSmashMatch(match, {}, SMASH_WORLD.fixedDt, {});
    for (let i = 0; i < 70 && !match.done; i += 1) {
      stepSmashMatch(match, {}, SMASH_WORLD.fixedDt, {});
    }
  }
  assert.equal(match.done, true);
  assert.equal(match.winner, 'player');
  assert.equal(match.koRounds.length, 2);

  const state = createSandboxState({ idolId: '藤田琴音' });
  const settled = applyGameResult(state, match.koRounds.map(({ player, idol, result }) => ({ player, idol, result })));
  assert.equal(settled.game.result, 'win');
  assert.equal(settled.game.score, '2:0');
});
