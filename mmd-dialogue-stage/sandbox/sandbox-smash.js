/**
 * 初星大乱斗（Hatsuboshi Smash）——Canvas 渲染、音效与交互外壳。
 * 可作为沙盒内置主机小游戏挂载到 #sandboxGameDialog，也可在 sandbox-smash.html 独立试玩。
 */
import {
  FIGHTER_LIST,
  IDOL_SMASH_PROFILES,
  SMASH_FIGHTERS,
  SMASH_STAGES,
  SMASH_WORLD,
  STAGE_LIST,
  createSmashMatch,
  getIdolSmashProfile,
  stepSmashMatch,
} from './sandbox-smash-engine.js?v=20261204-smash-v1';

const CELL_W = 192;
const CELL_H = 128;

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createSmashAudio() {
  let ctx = null;
  const ensure = () => {
    if (ctx) return ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    try { ctx = new AudioCtx(); } catch { return null; }
    return ctx;
  };
  const beep = ({ freq = 240, endFreq = 120, duration = 0.08, type = 'square', gain = 0.08 } = {}) => {
    const c = ensure();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  };
  return {
    unlock: () => { ensure()?.resume?.().catch(() => {}); },
    playEvent(ev) {
      if (!ev) return;
      if (ev.type === 'jump') beep({ freq: ev.upB ? 340 : 260, endFreq: ev.upB ? 780 : 520, duration: 0.11, type: 'triangle', gain: 0.07 });
      else if (ev.type === 'hit') beep({ freq: 210, endFreq: 72, duration: 0.08, type: 'sawtooth', gain: 0.10 });
      else if (ev.type === 'smash') {
        beep({ freq: 180, endFreq: 48, duration: 0.16, type: 'sawtooth', gain: 0.14 });
        beep({ freq: 520, endFreq: 190, duration: 0.11, type: 'square', gain: 0.07 });
      } else if (ev.type === 'proj') beep({ freq: 620, endFreq: 320, duration: 0.08, type: 'sine', gain: 0.06 });
      else if (ev.type === 'armor') beep({ freq: 440, endFreq: 310, duration: 0.09, type: 'square', gain: 0.07 });
      else if (ev.type === 'dodge') beep({ freq: 480, endFreq: 760, duration: 0.07, type: 'sine', gain: 0.05 });
      else if (ev.type === 'ko') {
        beep({ freq: 240, endFreq: 42, duration: 0.32, type: 'sawtooth', gain: 0.16 });
        beep({ freq: 660, endFreq: 110, duration: 0.24, type: 'triangle', gain: 0.10 });
      }
    },
  };
}

function loadSpriteSheets(assetBase) {
  const map = new Map();
  for (const fighter of FIGHTER_LIST) {
    const img = new Image();
    img.src = `${assetBase}${fighter.sprite}`;
    map.set(fighter.id, img);
  }
  return map;
}

function drawPreviewIcon(canvas, img) {
  if (!canvas || !img?.complete || !img.naturalWidth) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, CELL_W, CELL_H, -12, -8, canvas.width + 24, canvas.height + 16);
}

function resolveSpriteFrame(fighter) {
  // 5 行：0=IDLE, 1=RUN, 2=ATTACK A, 3=SPECIAL B, 4=UP+B
  if (fighter.state === 'attack') {
    const def = SMASH_FIGHTERS[fighter.fighterId];
    const move = def?.moves?.[fighter.moveId];
    const row = move?.row ?? 2;
    const total = Math.max(0.12, (move?.startup || 0.1) + (move?.active || 0.1) + (move?.recovery || 0.1));
    const col = Math.min(3, Math.floor((fighter.moveElapsed / total) * 4));
    return { row, col };
  }
  if (fighter.state === 'hitstun') return { row: 4, col: 0 };
  if (fighter.state === 'run') return { row: 1, col: Math.floor(fighter.animTime * 11) % 4 };
  if (fighter.state === 'jump') return { row: fighter.vy < 0 ? 4 : 1, col: fighter.vy < 0 ? 1 : 2 };
  return { row: 0, col: Math.floor(fighter.animTime * 5) % 4 };
}

function damageColor(pct) {
  if (pct >= 110) return '#ff3b5c';
  if (pct >= 70) return '#ff8a2a';
  if (pct >= 35) return '#ffe047';
  return '#f8fafc';
}

function drawStar(ctx, x, y, r, rot, fill, glow) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.shadowColor = glow;
  ctx.shadowBlur = 14;
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderMatchFrame(ctx, match, sprites) {
  const W = SMASH_WORLD.width;
  const H = SMASH_WORLD.height;
  const stage = SMASH_STAGES[match.stageId];

  ctx.save();
  // 屏幕微震
  if (match.shakeTime > 0 && match.shakePower > 0) {
    const sx = (Math.random() - 0.5) * 2 * match.shakePower;
    const sy = (Math.random() - 0.5) * 2 * match.shakePower;
    ctx.translate(sx, sy);
  }

  // 舞台背景
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  if (stage.theme === 'starlight') {
    grad.addColorStop(0, '#0c1029');
    grad.addColorStop(0.55, '#1f1645');
    grad.addColorStop(1, '#3b1d5e');
  } else {
    grad.addColorStop(0, '#1e3a6d');
    grad.addColorStop(0.55, '#4c4688');
    grad.addColorStop(1, '#b85a7c');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  // 背景星点/光斑
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 28; i += 1) {
    const px = ((i * 173 + match.time * (i % 3 === 0 ? 8 : 3)) % (W + 40)) - 20;
    const py = (i * 89) % (H * 0.72);
    const sz = (i % 3) + 1.5;
    ctx.fillRect(px, py, sz, sz);
  }

  // 远景大舞台聚光灯
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.moveTo(W * 0.22, 0);
  ctx.lineTo(W * 0.42, H);
  ctx.lineTo(W * 0.12, H);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W * 0.78, 0);
  ctx.lineTo(W * 0.88, H);
  ctx.lineTo(W * 0.58, H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 浮空小平台
  for (const plat of stage.platforms) {
    const pg = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + plat.h);
    pg.addColorStop(0, '#ff9cd2');
    pg.addColorStop(1, '#7c3aed');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.roundRect(plat.x, plat.y, plat.w, plat.h, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(plat.x + 8, plat.y + 2, plat.w - 16, 3);
  }

  // 主舞台
  const m = stage.main;
  const mg = ctx.createLinearGradient(m.x, m.y, m.x, m.y + m.h + 44);
  mg.addColorStop(0, '#334155');
  mg.addColorStop(0.45, '#1e293b');
  mg.addColorStop(1, '#0f172a');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  ctx.lineTo(m.x + m.w, m.y);
  ctx.lineTo(m.x + m.w - 28, m.y + m.h + 36);
  ctx.lineTo(m.x + 28, m.y + m.h + 36);
  ctx.closePath();
  ctx.fill();

  // 主舞台霓虹台面边缘
  const topGrad = ctx.createLinearGradient(m.x, m.y, m.x + m.w, m.y);
  topGrad.addColorStop(0, '#ff5e9c');
  topGrad.addColorStop(0.5, '#ffe047');
  topGrad.addColorStop(1, '#38bdf8');
  ctx.fillStyle = topGrad;
  ctx.fillRect(m.x, m.y, m.w, 6);

  // 粒子
  for (const p of match.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 角色渲染
  ctx.imageSmoothingEnabled = false;
  for (const fighter of match.fighters) {
    if (fighter.state === 'dead') continue;
    const def = SMASH_FIGHTERS[fighter.fighterId];
    const sheet = sprites.get(fighter.fighterId);

    // 地面投影
    if (fighter.x >= m.x - 10 && fighter.x <= m.x + m.w + 10 && fighter.y <= m.y + 4) {
      const hDist = Math.max(0, m.y - fighter.y);
      const shadowW = Math.max(12, 34 - hDist * 0.08);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(fighter.x, m.y + 3, shadowW, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 霸体金光圈
    const activeMove = fighter.state === 'attack' ? def.moves[fighter.moveId] : null;
    const armored = Boolean(
      activeMove?.superArmor
      && fighter.moveElapsed >= 0.04
      && fighter.moveElapsed <= activeMove.startup + activeMove.active,
    );

    ctx.save();
    ctx.translate(fighter.x, fighter.y);
    if (fighter.invuln > 0 && Math.floor(match.time * 18) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    if (armored) {
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#ff9c3b';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(0, -34, 42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    if (fighter.state === 'dodge') {
      ctx.globalAlpha = 0.55;
    }
    if (fighter.facing < 0) ctx.scale(-1, 1);

    if (sheet?.complete && sheet.naturalWidth > 0) {
      const { row, col } = resolveSpriteFrame(fighter);
      const drawW = 132;
      const drawH = 88;
      ctx.drawImage(
        sheet,
        col * CELL_W,
        row * CELL_H,
        CELL_W,
        CELL_H,
        -drawW / 2,
        -drawH + 6,
        drawW,
        drawH,
      );
      if (fighter.flashTimer > 0) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(-drawW / 2, -drawH, drawW, drawH + 10);
      }
    } else {
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.arc(0, -32, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 头顶 P1 / CPU 标记
    ctx.save();
    const tagY = fighter.y - 78;
    const tagColor = fighter.slot === 0 ? '#38bdf8' : '#ff5e9c';
    ctx.fillStyle = tagColor;
    ctx.beginPath();
    ctx.moveTo(fighter.x, tagY + 10);
    ctx.lineTo(fighter.x - 7, tagY);
    ctx.lineTo(fighter.x + 7, tagY);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(fighter.slot === 0 ? 'P1' : 'CPU', fighter.x, tagY - 4);
    ctx.restore();

    // 场外放大镜提示气泡（出屏但未出界时）
    if (fighter.x < 18 || fighter.x > W - 18 || fighter.y < 18 || fighter.y > H - 18) {
      const bx = Math.max(26, Math.min(W - 26, fighter.x));
      const by = Math.max(26, Math.min(H - 26, fighter.y));
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = fighter.slot === 0 ? '#38bdf8' : '#ff5e9c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bx, by, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(fighter.damage)}%`, bx, by + 4);
      ctx.restore();
    }
  }

  // 弹幕渲染
  for (const p of match.projectiles) {
    if (p.kind === 'star') {
      drawStar(ctx, p.x, p.y, p.radius + 3, p.rot, p.color, p.glow);
    } else {
      ctx.save();
      ctx.shadowColor = p.glow;
      ctx.shadowBlur = 16;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // KO 全屏闪光
  if (match.koFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.65, match.koFlash * 2.4)})`;
    ctx.fillRect(-20, -20, W + 40, H + 40);
  }

  ctx.restore();

  // HUD（底部百分比与生命 Stock，不随震动偏移）
  for (let i = 0; i < 2; i += 1) {
    const f = match.fighters[i];
    const def = SMASH_FIGHTERS[f.fighterId];
    const cardW = 248;
    const cardH = 74;
    const cx = i === 0 ? 156 : W - 156 - cardW;
    const cy = H - cardH - 12;

    ctx.save();
    ctx.fillStyle = 'rgba(12, 16, 36, 0.84)';
    ctx.strokeStyle = i === 0 ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255, 94, 156, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cardW, cardH, 12);
    ctx.fill();
    ctx.stroke();

    // 名字 & 角色名
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 13px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${f.label} · ${def.name}`, cx + 14, cy + 23);

    // 剩余 Stock 点
    for (let s = 0; s < f.maxStocks; s += 1) {
      ctx.beginPath();
      ctx.arc(cx + 22 + s * 20, cy + 48, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = s < f.stocks ? def.color : 'rgba(255,255,255,0.16)';
      ctx.fill();
    }

    // 百分比数字（受击抖动）
    const jx = f.flashTimer > 0 ? (Math.random() - 0.5) * 6 : 0;
    const jy = f.flashTimer > 0 ? (Math.random() - 0.5) * 6 : 0;
    ctx.fillStyle = damageColor(f.damage);
    ctx.font = '900 34px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(f.damage)}%`, cx + cardW - 14 + jx, cy + 56 + jy);
    ctx.restore();
  }

  // 中央横幅（READY / K.O. / GAME!）
  if (match.banner?.timer > 0 && match.banner.text) {
    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 30, 0.62)';
    ctx.fillRect(0, H * 0.36, W, 72);
    ctx.fillStyle = '#ffe047';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.font = '900 40px "Noto Sans SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeText(match.banner.text, W / 2, H * 0.36 + 50);
    ctx.fillText(match.banner.text, W / 2, H * 0.36 + 50);
    ctx.restore();
  }
}

export function mountSmashGame(container, {
  idolId = '藤田琴音',
  idolLabel = '',
  stocks = 2,
  assetBase = './assets/smash/',
  allowIdolSelect = false,
  onFinish = null,
} = {}) {
  const sprites = loadSpriteSheets(assetBase);
  const audio = createSmashAudio();

  let currentIdolId = idolId;
  let selectedFighter = 'hatsumi';
  let selectedStage = 'battlefield';
  let match = null;
  let rafId = 0;
  let lastTs = 0;
  let accum = 0;
  let destroyed = false;
  let finishedNotified = false;

  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    attack: false,
    special: false,
    dodge: false,
  };
  const touch = { ...keys };

  const readInput = () => ({
    left: keys.left || touch.left,
    right: keys.right || touch.right,
    up: keys.up || touch.up,
    down: keys.down || touch.down,
    jump: keys.jump || touch.jump,
    attack: keys.attack || touch.attack,
    special: keys.special || touch.special,
    dodge: keys.dodge || touch.dodge,
  });

  const onKey = (down) => (event) => {
    if (!match || match.done) return;
    const code = event.code;
    let handled = true;
    if (code === 'KeyA' || code === 'ArrowLeft') keys.left = down;
    else if (code === 'KeyD' || code === 'ArrowRight') keys.right = down;
    else if (code === 'KeyW' || code === 'ArrowUp') {
      keys.up = down;
      keys.jump = down;
    } else if (code === 'Space') keys.jump = down;
    else if (code === 'KeyS' || code === 'ArrowDown') keys.down = down;
    else if (code === 'KeyJ' || code === 'KeyZ') keys.attack = down;
    else if (code === 'KeyK' || code === 'KeyX') keys.special = down;
    else if (code === 'KeyL' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyC') keys.dodge = down;
    else handled = false;
    if (handled) {
      event.preventDefault();
      if (down) audio.unlock();
    }
  };

  const handleKeyDown = onKey(true);
  const handleKeyUp = onKey(false);
  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp, { passive: false });

  function renderSetup() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    match = null;
    finishedNotified = false;
    const profile = getIdolSmashProfile(currentIdolId);
    const opponentName = idolLabel && !allowIdolSelect ? idolLabel : currentIdolId;
    const aiDef = SMASH_FIGHTERS[profile.preferredFighter] || SMASH_FIGHTERS.hatsumi;

    const idolPickerHtml = allowIdolSelect
      ? `<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#cbd5e1;">
           对手偶像：
           <select data-smash-idol style="background:#1e293b;color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:8px;padding:4px 8px;">
             ${Object.keys(IDOL_SMASH_PROFILES).map((name) => `<option value="${escapeHtml(name)}" ${name === currentIdolId ? 'selected' : ''}>${escapeHtml(name)}（${escapeHtml(IDOL_SMASH_PROFILES[name].rank)}）</option>`).join('')}
           </select>
         </label>`
      : '';

    container.innerHTML = `
      <div class="smash-shell">
        <div class="smash-topbar">
          <div class="smash-title">初星大乱斗 <small>2 STOCK</small></div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${idolPickerHtml}
            <span class="smash-rank-pill">${escapeHtml(opponentName)} · ${escapeHtml(profile.rank)}（${escapeHtml(profile.styleLabel)} · 常用${escapeHtml(aiDef.name)}）</span>
          </div>
        </div>
        <div class="smash-setup">
          <p class="smash-setup-intro">${escapeHtml(opponentName)}：${escapeHtml(profile.intro)}</p>
          <div>
            <div class="smash-section-label">选择你的出战角色</div>
            <div class="smash-fighter-grid">
              ${FIGHTER_LIST.map((f) => `
                <button type="button" class="smash-fighter-card${f.id === selectedFighter ? ' is-selected' : ''}" data-smash-fighter="${f.id}">
                  <canvas class="smash-fighter-preview" width="96" height="72" data-preview="${f.id}"></canvas>
                  <strong>${escapeHtml(f.name)}</strong>
                  <small>${escapeHtml(f.title)}</small>
                  <small>${escapeHtml(f.specialDesc)}</small>
                </button>
              `).join('')}
            </div>
          </div>
          <div>
            <div class="smash-section-label">选择对战场地</div>
            <div class="smash-stage-row">
              ${STAGE_LIST.map((s) => `
                <button type="button" class="smash-stage-btn${s.id === selectedStage ? ' is-selected' : ''}" data-smash-stage="${s.id}">
                  <strong>${escapeHtml(s.name)}</strong>
                  <small>${escapeHtml(s.desc)}</small>
                </button>
              `).join('')}
            </div>
          </div>
          <div class="smash-setup-footer">
            <div class="smash-key-legend">
              移动 <kbd>A</kbd><kbd>D</kbd>/<kbd>←</kbd><kbd>→</kbd> · 二段跳 <kbd>W</kbd>/<kbd>Space</kbd> · 普攻/横击/空攻 <kbd>J</kbd>/<kbd>Z</kbd><br>
              招牌必杀 <kbd>K</kbd>/<kbd>X</kbd> · 返场技 <kbd>W</kbd>+<kbd>K</kbd> · 闪避 <kbd>L</kbd>/<kbd>Shift</kbd>
            </div>
            <button type="button" class="smash-primary-btn" data-smash-start>开始对战！</button>
          </div>
        </div>
      </div>
    `;

    // 绘制 4 个角色预览图标
    container.querySelectorAll('canvas[data-preview]').forEach((cvs) => {
      const id = cvs.dataset.preview;
      const img = sprites.get(id);
      if (img?.complete) drawPreviewIcon(cvs, img);
      else img?.addEventListener('load', () => drawPreviewIcon(cvs, img), { once: true });
    });
  }

  function startBattle() {
    audio.unlock();
    const profile = getIdolSmashProfile(currentIdolId);
    const opponentName = idolLabel && !allowIdolSelect ? idolLabel : currentIdolId;
    match = createSmashMatch({
      playerFighter: selectedFighter,
      aiFighter: profile.preferredFighter,
      idolId: currentIdolId,
      idolLabel: opponentName,
      stageId: selectedStage,
      stocks,
    });
    finishedNotified = false;
    Object.keys(keys).forEach((k) => { keys[k] = false; touch[k] = false; });

    container.innerHTML = `
      <div class="smash-shell">
        <div class="smash-topbar">
          <div class="smash-title">初星大乱斗 <small>${escapeHtml(SMASH_STAGES[selectedStage].name)}</small></div>
          <span class="smash-rank-pill">${escapeHtml(opponentName)} · ${escapeHtml(profile.rank)}（${escapeHtml(profile.styleLabel)}）</span>
        </div>
        <div class="smash-stage-wrap">
          <canvas class="smash-canvas" width="${SMASH_WORLD.width}" height="${SMASH_WORLD.height}"></canvas>
          <div class="smash-result-overlay" hidden>
            <h3 data-smash-win-title></h3>
            <p data-smash-win-detail></p>
            <div class="smash-result-actions">
              ${allowIdolSelect ? '<button type="button" class="smash-secondary-btn" data-smash-back>换人 / 换图</button>' : ''}
              ${allowIdolSelect ? '<button type="button" class="smash-primary-btn" data-smash-rematch>再来一局</button>' : '<button type="button" class="smash-primary-btn" data-smash-done>结束对战</button>'}
            </div>
          </div>
        </div>
        <div class="smash-controls">
          <div class="smash-pad">
            <button type="button" class="smash-btn" data-pad="left">◀</button>
            <button type="button" class="smash-btn" data-pad="right">▶</button>
            <button type="button" class="smash-btn" data-pad="down">▼下台</button>
            <button type="button" class="smash-btn" data-pad="jump">▲跳</button>
          </div>
          <div class="smash-pad">
            <button type="button" class="smash-btn is-attack" data-pad="attack">A 攻击</button>
            <button type="button" class="smash-btn is-special" data-pad="special">B 必杀</button>
            <button type="button" class="smash-btn is-special" data-pad="upB">上+B 返场</button>
            <button type="button" class="smash-btn" data-pad="dodge">闪避</button>
          </div>
        </div>
      </div>
    `;

    // 绑定触控/鼠标按键
    container.querySelectorAll('[data-pad]').forEach((btn) => {
      const kind = btn.dataset.pad;
      const setPad = (active) => {
        btn.classList.toggle('is-down', active);
        if (kind === 'upB') {
          touch.up = active;
          touch.special = active;
        } else {
          touch[kind] = active;
        }
        if (active) audio.unlock();
      };
      btn.addEventListener('pointerdown', (e) => { e.preventDefault(); setPad(true); });
      btn.addEventListener('pointerup', () => setPad(false));
      btn.addEventListener('pointerleave', () => setPad(false));
      btn.addEventListener('pointercancel', () => setPad(false));
    });

    const canvas = container.querySelector('.smash-canvas');
    const ctx = canvas.getContext('2d');
    const overlay = container.querySelector('.smash-result-overlay');
    const winTitle = container.querySelector('[data-smash-win-title]');
    const winDetail = container.querySelector('[data-smash-win-detail]');

    lastTs = performance.now();
    accum = 0;

    const loop = (ts) => {
      if (destroyed || !match) return;
      const frameDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;
      accum += frameDt;
      while (accum >= SMASH_WORLD.fixedDt) {
        stepSmashMatch(match, readInput(), SMASH_WORLD.fixedDt);
        for (const ev of match.events) audio.playEvent(ev);
        accum -= SMASH_WORLD.fixedDt;
      }
      renderMatchFrame(ctx, match, sprites);

      if (match.done && !finishedNotified) {
        finishedNotified = true;
        const pWins = match.koRounds.filter((r) => r.result === 'win').length;
        const iWins = match.koRounds.filter((r) => r.result === 'lose').length;
        winTitle.textContent = match.winner === 'player' ? 'VICTORY! 制作人获胜！' : `${opponentName} 获胜！`;
        winDetail.textContent = `最终击飞比分 ${pWins} : ${iWins}（${match.koRounds.map((r) => r.detail).join('；')}）`;
        overlay.hidden = false;
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  const onClick = (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.dataset.smashFighter) {
      selectedFighter = btn.dataset.smashFighter;
      renderSetup();
    } else if (btn.dataset.smashStage) {
      selectedStage = btn.dataset.smashStage;
      renderSetup();
    } else if (btn.dataset.smashStart !== undefined || btn.dataset.smashRematch !== undefined) {
      startBattle();
    } else if (btn.dataset.smashBack !== undefined) {
      renderSetup();
    } else if (btn.dataset.smashDone !== undefined) {
      const rounds = match?.koRounds?.length
        ? match.koRounds.map(({ player, idol, result }) => ({ player, idol, result }))
        : [{ player: 'attack', idol: 'throw', result: 'win' }, { player: 'attack', idol: 'throw', result: 'win' }];
      destroy();
      onFinish?.(rounds, match);
    }
  };

  const onChange = (event) => {
    if (event.target?.matches?.('[data-smash-idol]')) {
      currentIdolId = event.target.value;
      renderSetup();
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  renderSetup();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
  }

  return { destroy };
}
