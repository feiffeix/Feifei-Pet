'use strict';

/* ============================================================
 * 桌宠渲染层
 * - 图片模式：衣服层 imgA/imgB，姿态层 imgPose（表情、害羞、抱吉他、
 *   比心、睡觉、坐垫听歌、跳舞、被拎起、忧郁、生闷气、打哈欠、发呆、眨眼）
 * - 所有姿态图同一画布 620x1100、脚底对齐，切图不会忽大忽小
 * ============================================================ */

const canvas = document.getElementById('pet');
const ctx = canvas.getContext('2d');
const bubbleEl = document.getElementById('bubble');
const bubbleTextEl = document.getElementById('bubble-text');
const layerA = document.getElementById('imgA');
const layerB = document.getElementById('imgB');
const poseEl = document.getElementById('imgPose');
const cushionEl = document.getElementById('imgCushion');

const VIEW_W = window.innerWidth || 200;
const VIEW_H = window.innerHeight || 392;
const ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
canvas.width = VIEW_W * ratio;
canvas.height = VIEW_H * ratio;
canvas.style.width = VIEW_W + 'px';
canvas.style.height = VIEW_H + 'px';
ctx.scale(ratio, ratio);

// 像素格尺寸与角色原点（图片加载不出来时的兜底形象）
const P = 6;
const CHARACTER_W = 20 * P;
const CHARACTER_H = 29.4 * P;
const OX = Math.round((VIEW_W - CHARACTER_W) / 2);
const OY = Math.round(VIEW_H - CHARACTER_H - 18);
const HIT = { x0: OX - 6, y0: OY - 10, x1: OX + CHARACTER_W + 6, y1: VIEW_H - 2 };

const INK = '#27313d';
const SHELL = '#f2f8ff';
const SHELL_SHADE = '#d3e2f2';
const BODY = '#6fd3c0';
const BODY_SHADE = '#4bb3a0';
const SCREEN = '#17222e';
const GLOW = '#8ef3dc';
const LAMP = '#ff7070';
const ARM = '#a9bccd';
const RUDY = '#ffb3c1';

const LINES = [
  '在呢，有事点我就行。',
  '今天也慢慢来。',
  '别久坐，站起来走两步。',
  '水喝了吗？',
  '我看着你写代码呢。',
  '有点困，但我不说。',
  '要不要摸一下我的天线？',
  '这会儿脑子还清楚吗？',
  '卡住了就先放一放。'
];

const state = {
  time: 0,
  eyeX: 0,
  eyeY: 0,
  blinking: false,
  blinkLeft: 0,
  nextBlink: 2.2,
  mood: 'idle',
  moodLeft: 0,
  dragging: false,
  speed: 0,
  hop: 0,
  hopVel: 0,
  followMode: false
};

let offsetX = 0;
let offsetY = 0;

function dot(x, y, w, h, color, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(OX + x * P + offsetX), Math.round(OY + y * P + offsetY), w * P, h * P);
  ctx.globalAlpha = 1;
}

function panel(x, y, w, h, color, alpha = 1) {
  dot(x + 1, y, w - 2, h, color, alpha);
  dot(x, y + 1, 2, h - 2, color, alpha);
  dot(x + w - 2, y + 1, 2, h - 2, color, alpha);
}

function randomLine() {
  return LINES[Math.floor(Math.random() * LINES.length)];
}

let bubbleTimer = null;

/* 图里头顶那块透明留白占整图的比例，用来把气泡贴到真正的头顶上 */
const topBlankCache = new Map();

function measureTopBlank(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(0.03);
    if (topBlankCache.has(src)) return resolve(topBlankCache.get(src));
    topBlankCache.set(src, 0.03);
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth;
        c.height = im.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let top = 0;
        for (let y = 0; y < c.height; y++) {
          let hit = false;
          for (let x = 0; x < c.width; x += 4) {
            if (d[(y * c.width + x) * 4 + 3] > 20) {
              hit = true;
              break;
            }
          }
          if (hit) {
            top = y;
            break;
          }
        }
        topBlankCache.set(src, top / c.height);
      } catch (e) {
        topBlankCache.set(src, 0.03);
      }
      resolve(topBlankCache.get(src));
    };
    im.onerror = () => resolve(topBlankCache.get(src));
    im.src = src;
  });
}

/* 当前真正露在外面的那个人物图层 */
function visiblePetImg() {
  const list = [poseEl, layerB, layerA];
  for (const el of list) {
    if (!el || !el.getAttribute('src')) continue;
    if (el.offsetWidth < 8 || el.offsetHeight < 8) continue;
    if (el.classList.contains('show') || el.id === 'imgPose') {
      const r = el.getBoundingClientRect();
      if (r.height > 8) return el;
    }
  }
  return layerA;
}

/* 气泡底边 = 视觉头顶再往上 12px */
function anchorBubble() {
  const el = visiblePetImg();
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.height < 8) return;
  const blank = topBlankCache.get(el.src) || 0.03;
  const headTop = r.top + r.height * blank;
  const bottom = Math.max(26, Math.round(window.innerHeight - headTop + 12));
  bubbleEl.style.setProperty('--bubble-bottom', bottom + 'px');
  try {
    measureTopBlank(el.src);
  } catch (e) {}
}

function say(text, ms = 3400) {
  bubbleTextEl.textContent = text;
  anchorBubble();
  bubbleEl.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleEl.classList.remove('show'), ms);
}

function hideBubble() {
  clearTimeout(bubbleTimer);
  bubbleEl.classList.remove('show');
}

function drawShadow() {
  const scale = state.dragging ? 0.45 : Math.max(0.55, 1 - state.hop / 26);
  ctx.beginPath();
  ctx.fillStyle = 'rgba(20, 30, 45, 0.14)';
  ctx.ellipse(OX + 9.5 * P + offsetX, OY + 29.4 * P, 7 * P * scale, 1.5 * P * scale, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLegs(gait) {
  const liftLeft = state.dragging ? Math.max(0, gait) : 0;
  const liftRight = state.dragging ? Math.max(0, -gait) : 0;
  const walkLeft = !state.dragging && state.speed > 2 ? Math.max(0, gait) : 0;
  const walkRight = !state.dragging && state.speed > 2 ? Math.max(0, -gait) : 0;

  dot(5, 25 + liftLeft - walkLeft, 3, 4, INK);
  dot(11, 25 + liftRight - walkRight, 3, 4, INK);
  dot(5, 28 + liftLeft - walkLeft, 3, 1, '#1d2630');
  dot(11, 28 + liftRight - walkRight, 3, 1, '#1d2630');
}

function drawArms(gait) {
  if (state.dragging) {
    dot(1, 13, 3, 6, INK);
    dot(16, 13, 3, 6, INK);
    dot(1, 18, 3, 2, ARM);
    dot(16, 18, 3, 2, ARM);
    return;
  }
  const swing = state.speed > 2 ? gait : 0;
  dot(1, 17 + swing, 3, 6, INK);
  dot(16, 17 - swing, 3, 6, INK);
  dot(1, 22 + swing, 3, 2, ARM);
  dot(16, 22 - swing, 3, 2, ARM);
}

function drawBody(t) {
  panel(4, 17, 12, 9, INK);
  panel(5, 18, 10, 7, BODY);
  dot(5, 24, 10, 1, BODY_SHADE);

  dot(7, 19, 6, 4, SCREEN);
  for (let i = 0; i < 3; i += 1) {
    const on = Math.sin(t * 3.4 + i * 0.9) > -0.25;
    dot(8 + i, 20, 1, 2, on ? GLOW : '#2d3f4f', on ? 1 : 0.8);
  }
}

function drawHead(t) {
  panel(2, 3, 15, 12, INK);
  panel(3, 4, 13, 10, SHELL);
  dot(4, 5, 5, 1, '#ffffff', 0.95);
  dot(3, 13, 13, 1, SHELL_SHADE, 0.85);

  const lampAlpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 3));
  dot(9, 2, 1, 2, INK);
  dot(8, 0, 3, 2, LAMP, lampAlpha);
  dot(8, 0, 1, 1, '#ffd6d6', lampAlpha);

  dot(4, 11, 2, 1, RUDY, 0.75);
  dot(12, 11, 2, 1, RUDY, 0.75);

  if (state.mood === 'happy') {
    dot(5, 8, 1, 1, INK);
    dot(6, 7, 1, 1, INK);
    dot(7, 8, 1, 1, INK);
    dot(11, 8, 1, 1, INK);
    dot(12, 7, 1, 1, INK);
    dot(13, 8, 1, 1, INK);
  } else if (state.blinking) {
    dot(6, 8, 2, 1, INK);
    dot(11, 8, 2, 1, INK);
  } else {
    const ex = state.eyeX;
    const ey = state.eyeY;
    dot(6 + ex, 7 + ey, 2, 3, INK);
    dot(11 + ex, 7 + ey, 2, 3, INK);
    dot(6 + ex, 7 + ey, 1, 1, '#a6dfff', 0.95);
    dot(11 + ex, 7 + ey, 1, 1, '#a6dfff', 0.95);
  }

  if (state.mood === 'happy') {
    dot(9, 11, 3, 2, INK);
    dot(10, 11, 1, 1, '#ff96a0');
  } else {
    dot(8, 10, 1, 1, INK);
    dot(9, 11, 2, 1, INK);
    dot(11, 10, 1, 1, INK);
  }
}

function draw() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);

  const t = state.time;
  const beat = state.dragging ? 0 : Math.sin(t * 2.3) * 2.2;
  const gait = Math.round(Math.sin(t * 13));

  offsetX = state.dragging ? Math.round(Math.sin(t * 8) * 2) : 0;
  offsetY = Math.round(beat - state.hop) - (state.dragging ? 14 : 0);

  drawShadow();
  drawLegs(gait);
  drawArms(gait);
  dot(9, 15, 2, 2, INK);
  drawBody(t);
  drawHead(t);
}

function update(dt) {
  state.time += dt;

  if (state.moodLeft > 0) {
    state.moodLeft -= dt;
    if (state.moodLeft <= 0) state.mood = 'idle';
  }

  if (state.nextBlink > 0) {
    state.nextBlink -= dt;
  } else if (!state.blinking) {
    state.blinking = true;
    state.blinkLeft = 0.12;
    state.nextBlink = 2 + Math.random() * 4;
  }
  if (state.blinking) {
    state.blinkLeft -= dt;
    if (state.blinkLeft <= 0) state.blinking = false;
  }

  if (state.hop > 0 || state.hopVel !== 0) {
    state.hopVel -= 240 * dt;
    state.hop += state.hopVel * dt;
    if (state.hop <= 0) {
      state.hop = 0;
      state.hopVel = 0;
    }
  }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.06, (now - last) / 1000);
  last = now;
  update(dt);
  if (!imageMode) draw();
  requestAnimationFrame(loop);
}

/* ---------- 数据与路径 ---------- */

const layers = [layerA, layerB];
let imageMode = false;
let outfits = [];
let motions = [];
let zones = {};
let shyId = 'shy';
let singId = 'sing';
let poseMap = {};
let expPrefix = {};
let emotionCfg = {};
let songList = [];
let cushionFile = '';
let monologueLines = [];
let sleepLine = '晚安，我先睡啦';
let loveLine = '爱你呀';
let currentIndex = -1;
let frameIndex = 0;
let autoSeconds = 14;
let activeLayer = 0;
let autoTimer = null;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function frameUrl(frame) {
  return '../assets/outfits/' + frame;
}

function currentOutfit() {
  return outfits[currentIndex] || null;
}

function currentPoses() {
  const outfit = currentOutfit();
  return (outfit && poseMap[outfit.id]) || {};
}

// 某套衣服的某种姿态图；没有就是 null，绝不到别的衣服上借图
function poseSrc(kind) {
  const per = currentPoses();
  if (per && per[kind]) return '../assets/motions/' + per[kind];
  return null;
}

function hasPose(kind) {
  return !!poseSrc(kind);
}

// 15 个表情按服装分开放；这套衣服没有就返回 null（走原地动画）
function expressionUrl(id) {
  const outfit = currentOutfit();
  const pre = outfit ? expPrefix[outfit.id] : null;
  if (!pre) return null;
  return '../assets/motions/' + pre + id + '.webp';
}

function motionUrl(id) {
  return '../assets/motions/norm/' + id + '.webp';
}

/* ---------- 音效 ---------- */

const sfxPool = {};
const SFX_VOL = 0.72;

function sfxPath(name) {
  return '../assets/audio/sfx/' + name + '.wav';
}

function loadSfx(name) {
  if (!name || sfxPool[name]) return sfxPool[name] || null;
  try {
    const a = new Audio(sfxPath(name));
    a.preload = 'auto';
    a.volume = SFX_VOL;
    sfxPool[name] = a;
  } catch (err) {
    /* 忽略 */
  }
  return sfxPool[name] || null;
}

function playSfx(name, vol) {
  if (!name) return;
  const a = loadSfx(name);
  if (!a) return;
  try {
    a.pause();
    a.currentTime = 0;
    a.volume = vol == null ? SFX_VOL : vol;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (err) {
    /* 忽略 */
  }
}

function stopAllSfx() {
  for (const key of Object.keys(sfxPool)) {
    try {
      sfxPool[key].pause();
      sfxPool[key].currentTime = 0;
    } catch (err) {
      /* 忽略 */
    }
  }
}

/* ---------- 预加载 ---------- */

function preloadAll() {
  for (const outfit of outfits) {
    for (const frame of outfit.frames) {
      const img = new Image();
      img.src = frameUrl(frame);
    }
  }
  for (const outfitId of Object.keys(poseMap)) {
    const per = poseMap[outfitId] || {};
    for (const kind of Object.keys(per)) {
      const img = new Image();
      img.src = '../assets/motions/' + per[kind];
    }
  }
  for (const outfitId of Object.keys(expPrefix)) {
    for (const m of motions) {
      const img = new Image();
      img.src = '../assets/motions/' + expPrefix[outfitId] + m.id + '.webp';
    }
  }
  if (cushionFile && cushionEl) cushionEl.src = '../assets/motions/' + cushionFile;
  for (let i = 1; i <= 15; i += 1) loadSfx(('0' + i).slice(-2));
  ['shy', 'yawn', 'wake', 'drag', 'lonely', 'pout', 'salute', 'book', 'pat', 'miss'].forEach(loadSfx);
}

function visibleLayer() {
  return layers[activeLayer];
}

// 统一的图片加载：已加载过就直接用，避免切换时出现空白帧
function loadImg(img, url) {
  return new Promise((resolve) => {
    if (img.getAttribute('src') === url && img.complete && img.naturalWidth) {
      resolve(true);
      return;
    }
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

/* ---------- 姿态层 ---------- */

let poseToken = 0;
const POSE_ANIMS = ['pos-bounce', 'pos-sway', 'pos-shake', 'pos-tremble', 'pos-wiggle'];
const STATE_CLASSES = [
  'singing',
  'sleeping',
  'listening',
  'dancing',
  'pouting',
  'sighing',
  'yawning',
  'dazing',
  'pet-drag'
];

let poseKindNow = '';

async function showPose(kind, opts) {
  const o = opts || {};
  const src = o.src || poseSrc(kind);
  if (!src) return false;
  const token = ++poseToken;
  if (o.instant) poseEl.classList.add('snap');
  else poseEl.classList.remove('snap');

  const ok = await loadImg(poseEl, src);
  if (token !== poseToken) return false;
  if (!ok) return false;

  poseKindNow = kind;
  poseEl.classList.add('mounted');
  poseEl.classList.remove('show', ...POSE_ANIMS, ...STATE_CLASSES);
  document.body.classList.add('pose-solo');
  void poseEl.offsetWidth;
  poseEl.classList.add('show');
  if (o.cls) poseEl.classList.add(o.cls);
  measureTopBlank(src);
  anchorBubble();
  return true;
}

function hidePose(instant) {
  poseToken += 1;
  poseKindNow = '';
  if (instant) poseEl.classList.add('snap');
  poseEl.classList.remove('show', ...STATE_CLASSES, ...POSE_ANIMS);
  document.body.classList.remove('pose-solo');
  anchorBubble();
  setTimeout(() => {
    if (!poseEl.classList.contains('show')) poseEl.classList.remove('snap');
  }, 80);
}

function poseVisible() {
  return poseEl.classList.contains('show');
}

/* ---------- 15 个表情 ---------- */

async function playMotion(id) {
  const item = motions.find((m) => m.id === id) || null;
  if (sleeping) wake(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  touch();

  const anim = item ? item.anim : 'bounce';
  const src = expressionUrl(id);
  if (src) {
    showPose(id, { src, anim, cls: 'pos-' + anim });
    setTimeout(() => {
      if (poseKindNow === id) hidePose();
    }, 1500);
  } else {
    // 这套衣服还没有表情素材：就地晃一下，不换图，也不串到别的衣服上
    animateCurrentFrame(anim, 1200);
  }
  if (item) say(item.name, 1400);
  if (item && item.sfx) playSfx(stripExt(item.sfx));
}

function stripExt(p) {
  const base = String(p).split('/').pop();
  return base.replace(/\.[^./]+$/, '');
}

function animateCurrentFrame(anim, hold) {
  const el = visibleLayer();
  if (!el) return;
  const cls = 'pos-' + anim;
  el.classList.remove(...POSE_ANIMS);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), hold || 1200);
}

/* ---------- 唱歌（抱吉他） ---------- */

const singAudio = document.getElementById('singAudio');
const danceAudio = document.getElementById('danceAudio');
const notesEl = document.getElementById('notes');
let singingUntil = 0;
let singingTimer = null;
let noteTimer = null;
let singing = false;

const NOTE_CHARS = ['♪', '♫', '♬'];

function spawnNote() {
  if (!notesEl || Date.now() > singingUntil) return;
  const note = document.createElement('span');
  note.className = 'note';
  note.textContent = NOTE_CHARS[Math.floor(Math.random() * NOTE_CHARS.length)];
  note.style.left = 46 + Math.random() * 18 + '%';
  note.style.setProperty('--drift', Math.round((Math.random() - 0.5) * 26) + 'px');
  note.style.fontSize = (10 + Math.random() * 5).toFixed(1) + 'px';
  notesEl.appendChild(note);
  setTimeout(() => note.remove(), 1700);
}

function stopSing(silent) {
  singing = false;
  clearInterval(noteTimer);
  noteTimer = null;
  if (singingTimer) {
    clearTimeout(singingTimer);
    singingTimer = null;
  }
  singingUntil = 0;
  if (notesEl) notesEl.innerHTML = '';
  if (singAudio) {
    try {
      singAudio.pause();
      singAudio.currentTime = 0;
    } catch (err) {
      /* ignore */
    }
  }
  if (!silent && poseKindNow === 'sing') hidePose();
}

async function sing() {
  if (singing) {
    stopSing();
    return;
  }
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  touch();
  burst();
  if (!hasPose('sing')) return;
  const ok = await showPose('sing', { cls: 'singing' });
  if (!ok) return;

  singing = true;
  stopAllSfx();
  const dur = Math.max(4000, Math.round(((singAudio && singAudio.duration) || 33) * 1000));
  singingUntil = Date.now() + dur + 600;

  if (singAudio) {
    singAudio.pause();
    singAudio.currentTime = 0;
    singAudio.volume = 0.62;
    const p = singAudio.play();
    if (p && p.catch) p.catch(() => {});
  }

  noteTimer = setInterval(spawnNote, 300);
  say('♪ 嗯～', 1600);

  singingTimer = setTimeout(() => {
    stopSing(true);
    loveEnding();
  }, dur);
}

let loveTimer = null;

async function loveEnding() {
  if (!hasPose('heart')) {
    hidePose();
    return;
  }
  const ok = await showPose('heart', {});
  if (!ok) {
    hidePose();
    return;
  }
  burst();
  say(loveLine, 2000);
  clearTimeout(loveTimer);
  loveTimer = setTimeout(() => hidePose(), 2100);
}

/* ---------- 晚安睡觉 ---------- */

const dreamEl = document.getElementById('dream');
let sleeping = false;
let dreamTimer = null;

function spawnZ() {
  if (!dreamEl) return;
  const z = document.createElement('span');
  z.className = 'z';
  z.textContent = 'Z';
  z.style.left = 50 + Math.random() * 16 + '%';
  z.style.fontSize = (9 + Math.random() * 5).toFixed(1) + 'px';
  z.style.setProperty('--drift', Math.round((Math.random() - 0.5) * 20) + 'px');
  dreamEl.appendChild(z);
  setTimeout(() => z.remove(), 2700);
}

async function sleep() {
  if (sleeping) {
    wake();
    return;
  }
  if (!hasPose('sleep')) {
    say('这套还没做睡觉的样子', 2000);
    return;
  }
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  const ok = await showPose('sleep', { cls: 'sleeping' });
  if (!ok) return;
  sleeping = true;
  say(sleepLine, 2600);
  clearInterval(dreamTimer);
  dreamTimer = setInterval(spawnZ, 1000);
}

function wake(quiet) {
  if (!sleeping) return;
  sleeping = false;
  clearInterval(dreamTimer);
  dreamTimer = null;
  if (dreamEl) dreamEl.innerHTML = '';
  hidePose();
  if (!quiet) {
    playSfx('wake', 0.6);
    burst();
    say('我醒啦~', 1400);
  }
}

/* ---------- 听歌：坐垫 + 耳机 + 摇头 ---------- */

const listenAudio = new Audio();
listenAudio.volume = 0.58;
let listening = false;
let listenIndex = 0;
let listenStarting = false;

function nextSong() {
  if (!songList.length) return;
  listenIndex = Math.floor(Math.random() * songList.length);
  const src = '../assets/' + songList[listenIndex];
  try {
    listenAudio.src = src;
    listenAudio.currentTime = 0;
    const p = listenAudio.play();
    if (p && p.catch) p.catch(() => {});
  } catch (err) {
    /* 忽略 */
  }
}

listenAudio.addEventListener('ended', () => {
  if (listening) nextSong();
});

async function listen() {
  if (listening) {
    stopListening();
    return;
  }
  if (listenStarting) return;
  if (!hasPose('sit')) {
    say('这套还没做听歌的样子', 2000);
    return;
  }
  listenStarting = true;
  stopSing(true);
  stopDance(true);
  clearEmotion(true);
  touch();
  hideBubble();

  const ok = await showPose('sit', { cls: 'listening' });
  listenStarting = false;
  if (!ok) return;

  listening = true;
  document.body.classList.add('listening');
  anchorBubble();
  nextSong();
}

function stopListening(quiet) {
  if (!listening) {
    document.body.classList.remove('listening');
    if (!quiet && poseKindNow === 'sit') hidePose();
    return;
  }
  listening = false;
  document.body.classList.remove('listening');
  try {
    listenAudio.pause();
    listenAudio.currentTime = 0;
  } catch (err) {
    /* 忽略 */
  }
  if (!quiet && poseKindNow === 'sit') hidePose();
}

/* ---------- 跳舞 ---------- */

let dancing = false;
let danceTimer = null;

const DANCE_FRAMES = ['dance', 'dance2', 'dance3'];
let danceBeat = null;
let danceFrameIdx = 0;

async function dance() {
  if (dancing) {
    stopDance();
    return;
  }
  if (!hasPose('dance')) {
    say('这套还没做跳舞的样子', 2000);
    return;
  }
  stopSing(true);
  stopListening(true);
  clearEmotion(true);
  touch();
  const ok = await showPose('dance', { cls: 'dancing' });
  if (!ok) return;
  dancing = true;
  danceFrameIdx = 0;
  burst();
  playSfx('02', 0.45);

  // 边跳边放音乐
  if (danceAudio) {
    try {
      danceAudio.pause();
      danceAudio.currentTime = 0;
      danceAudio.volume = 0.5;
      danceAudio.loop = true;
      const p = danceAudio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (err) {
      /* 忽略 */
    }
  }

  // 跟着节拍换舞姿，比单张图活得多
  clearInterval(danceBeat);
  danceBeat = setInterval(() => {
    if (!dancing) return;
    danceFrameIdx = (danceFrameIdx + 1) % DANCE_FRAMES.length;
    const kind = DANCE_FRAMES[danceFrameIdx];
    const src = poseSrc(kind);
    if (!src) return;
    poseEl.classList.add('snap');
    poseEl.classList.add('mounted', 'show', 'dancing');
    poseEl.src = src;
    setTimeout(() => poseEl.classList.remove('snap'), 60);
  }, 520);

  const ms = 9000 + Math.random() * 3000;
  clearTimeout(danceTimer);
  danceTimer = setTimeout(() => stopDance(), ms);
}

function stopDance(quiet) {
  clearTimeout(danceTimer);
  danceTimer = null;
  clearInterval(danceBeat);
  danceBeat = null;
  dancing = false;
  if (danceAudio) {
    try {
      danceAudio.pause();
      danceAudio.currentTime = 0;
    } catch (err) {
      /* 忽略 */
    }
  }
  if (!quiet && poseKindNow === 'dance') hidePose();
}

/* ---------- 眨眼 / 打哈欠 / 发呆 ---------- */

let blinkImageReady = false;
let blinkTimer = null;
let microTimer = null;

function poseBusy() {
  return (
    sleeping ||
    listening ||
    dancing ||
    singing ||
    state.dragging ||
    poseVisible() ||
    document.body.classList.contains('pose-solo')
  );
}

async function doBlink() {
  if (poseBusy() || !hasPose('blink')) return;
  const token = ++poseToken;
  const ok = await loadImg(poseEl, poseSrc('blink'));
  if (!ok || token !== poseToken) return;
  poseEl.classList.add('mounted', 'snap', 'show');
  document.body.classList.add('pose-solo');
  setTimeout(() => {
    if (token !== poseToken) return;
    poseEl.classList.remove('show');
    document.body.classList.remove('pose-solo');
    setTimeout(() => {
      if (!poseEl.classList.contains('show')) poseEl.classList.remove('snap');
    }, 50);
  }, 105);
}

function scheduleBlink() {
  clearTimeout(blinkTimer);
  const wait = 2400 + Math.random() * 3400;
  blinkTimer = setTimeout(() => {
    doBlink();
    scheduleBlink();
  }, wait);
}

async function microExpression(kind, cls, hold, sfx) {
  if (poseBusy() || !hasPose(kind)) return;
  const token = ++poseToken;
  const ok = await loadImg(poseEl, poseSrc(kind));
  if (!ok || token !== poseToken) return;
  poseEl.classList.add('mounted');
  poseEl.classList.remove('show', ...STATE_CLASSES);
  document.body.classList.add('pose-solo');
  void poseEl.offsetWidth;
  poseEl.classList.add('show', cls);
  if (sfx) playSfx(sfx, 0.6);
  setTimeout(() => {
    if (token !== poseToken) return;
    poseEl.classList.remove('show');
    document.body.classList.remove('pose-solo');
    setTimeout(() => poseEl.classList.remove(...STATE_CLASSES), 260);
  }, hold);
}

function scheduleMicro() {
  clearTimeout(microTimer);
  const wait = 26000 + Math.random() * 34000;
  microTimer = setTimeout(() => {
    if (!poseBusy() && emotion === 'idle') {
      if (Math.random() < 0.55) microExpression('yawn', 'yawning', 1900, 'yawn');
      else microExpression('daze', 'dazing', 2600);
    }
    scheduleMicro();
  }, wait);
}

/* ---------- 情绪：撒娇 → 忧郁 → 生闷气 → 恢复 ---------- */

let lastInteract = Date.now();
let emotion = 'idle';
let emotionAt = 0;
let emotionTimer = null;
let emotionSayTimer = null;

const EMO = {
  lonelyLines: ['你去哪了…', '陪我一下嘛～', '我在这儿等你好久了'],
  sadLines: ['……', '你是不是把我忘了', '一个人有点无聊'],
  poutLines: ['哼，不理你了', '你自己忙吧', '我不说话了'],
  lonelyAfter: 55,
  sadAfter: 100,
  poutAfter: 150,
  recoverAfter: 180
};

function touch() {
  lastInteract = Date.now();
  if (emotion !== 'idle') clearEmotion(false);
}

function pickEmoLine(list) {
  return list[Math.floor(Math.random() * list.length)];
}

async function enterEmotion(level) {
  emotion = level;
  if (!emotionAt) emotionAt = Date.now();

  if (level === 'lonely') {
    if (!(await showPose('shy', { cls: 'pos-sway' }))) return;
    playSfx('lonely', 0.62);
    say(pickEmoLine(EMO.lonelyLines), 3000);
  } else if (level === 'sad') {
    if (!(await showPose('sad', { cls: 'sighing' }))) return;
    say(pickEmoLine(EMO.sadLines), 2600);
  } else if (level === 'pout') {
    if (!(await showPose('pout', { cls: 'pouting' }))) return;
    playSfx('pout', 0.62);
    say(pickEmoLine(EMO.poutLines), 3000);
  }

  // 保持姿态期间，隔一会儿再说一句
  clearInterval(emotionSayTimer);
  emotionSayTimer = setInterval(() => {
    if (emotion === 'idle' || poseBusy()) return;
    if (emotion === 'lonely') say(pickEmoLine(EMO.lonelyLines), 2600);
    else if (emotion === 'sad') say(pickEmoLine(EMO.sadLines), 2400);
    else if (emotion === 'pout') say(pickEmoLine(EMO.poutLines), 2600);
  }, 28000);
}

function clearEmotion(quiet) {
  const was = emotion;
  emotion = 'idle';
  emotionAt = 0;
  clearInterval(emotionSayTimer);
  emotionSayTimer = null;
  if (was !== 'idle' && poseKindNow !== 'sing' && poseKindNow !== 'sit' && poseKindNow !== 'dance' && !sleeping) {
    hidePose();
  }
  if (was === 'pout' && !quiet) say('好啦，我不生气了', 1800);
}

function tickEmotion() {
  if (sleeping || listening || dancing || singing || state.dragging) return;
  const idleSec = (Date.now() - lastInteract) / 1000;

  if (emotion === 'idle') {
    if (idleSec >= EMO.lonelyAfter) enterEmotion('lonely');
    return;
  }

  if (Date.now() - emotionAt >= EMO.recoverAfter * 1000) {
    clearEmotion(false);
    return;
  }

  if (emotion === 'lonely' && idleSec >= EMO.sadAfter) enterEmotion('sad');
  else if (emotion === 'sad' && idleSec >= EMO.poutAfter) enterEmotion('pout');
}

function startEmotionLoop() {
  clearInterval(emotionTimer);
  emotionTimer = setInterval(tickEmotion, 4000);
}

/* ---------- 换装 ---------- */

let frameToken = 0;

async function showFrame(frame, instant) {
  const token = ++frameToken;
  const cur = layers[activeLayer];
  const next = layers[1 - activeLayer];
  const ok = await loadImg(next, frameUrl(frame));
  if (token !== frameToken) return;
  if (!ok) {
    say('这张图打不开', 2600);
    return;
  }

  next.classList.add('mounted');
  if (instant) {
    cur.classList.remove('show');
    next.classList.add('show');
    activeLayer = 1 - activeLayer;
    return;
  }

  cur.classList.remove('show');
  await delay(110);
  if (token !== frameToken) return;
  void next.offsetWidth;
  next.classList.add('show');
  activeLayer = 1 - activeLayer;
}

// 换装：害羞捂脸 1 秒左右，再露出新衣服，全程约 1.4 秒
let swapToken = 0;

async function switchWithShy(frame) {
  const token = ++swapToken;
  const cur = layers[activeLayer];
  const next = layers[1 - activeLayer];
  if (sleeping) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  clearTimeout(loveTimer);
  touch();

  const ok = await loadImg(next, frameUrl(frame));
  if (token !== swapToken) return;
  if (!ok) {
    say('这张图打不开', 2600);
    return;
  }

  cur.classList.remove('show');

  await delay(80);
  if (token !== swapToken) return;
  showPose(shyId, { cls: 'pos-sway' });
  burst();
  sayShy();

  await delay(1000);
  if (token !== swapToken) return;

  hidePose();
  await delay(150);
  if (token !== swapToken) return;

  next.classList.add('mounted');
  void next.offsetWidth;
  next.classList.add('show');
  activeLayer = 1 - activeLayer;
  petPop();
}

function petPop() {
  const el = visibleLayer();
  if (!el) return;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
  setTimeout(() => el.classList.remove('pop'), 420);
}

/* ---------- 换装小特效：星星 + 害羞台词 ---------- */

const SHY_LINES = ['羞羞~', '换衣服啦，不许偷看哦', '哎呀别盯着看嘛~'];
const fxEl = document.getElementById('fx');
let burstTimer = null;

function sayShy() {
  say(SHY_LINES[Math.floor(Math.random() * SHY_LINES.length)], 1800);
  playSfx('shy', 0.6);
}

function burst() {
  if (!fxEl) return;
  fxEl.innerHTML = '';
  const chars = ['✦', '✧', '★'];
  for (let i = 0; i < 7; i += 1) {
    const star = document.createElement('span');
    star.className = 'star';
    const angle = (Math.PI * 2 * i) / 7 + Math.random() * 0.4;
    const dist = 40 + Math.random() * 26;
    star.style.setProperty('--dx', Math.round(Math.cos(angle) * dist) + 'px');
    star.style.setProperty('--dy', Math.round(Math.sin(angle) * dist - 12) + 'px');
    star.style.animationDelay = i * 18 + 'ms';
    star.style.fontSize = (11 + Math.random() * 5).toFixed(1) + 'px';
    star.textContent = chars[i % chars.length];
    fxEl.appendChild(star);
  }
  clearTimeout(burstTimer);
  burstTimer = setTimeout(() => {
    fxEl.innerHTML = '';
  }, 900);
}

function scheduleAuto() {
  clearTimeout(autoTimer);
  autoTimer = null;
  const outfit = currentOutfit();
  if (!outfit || outfit.frames.length < 2) return;
  const wait = (autoSeconds + Math.random() * 6) * 1000;
  autoTimer = setTimeout(() => {
    if (sleeping || listening || dancing || singing || poseVisible() || emotion !== 'idle') {
      scheduleAuto();
      return;
    }
    frameIndex = (frameIndex + 1) % outfit.frames.length;
    showFrame(outfit.frames[frameIndex]);
    scheduleAuto();
  }, wait);
}

function paint(instant) {
  const outfit = currentOutfit();
  if (!outfit) return;
  imageMode = true;
  document.body.classList.add('has-pet');
  canvas.style.display = 'none';
  layerA.style.display = 'block';
  layerB.style.display = 'block';
  frameIndex = frameIndex % outfit.frames.length;
  showFrame(outfit.frames[frameIndex], instant);
  scheduleAuto();
}

function setOutfitById(id, opts) {
  const at = outfits.findIndex((o) => o.id === id);
  if (at < 0) return false;
  if (at === currentIndex && !(opts && opts.force)) return true;

  const firstPaint = !imageMode;
  currentIndex = at;
  frameIndex = 0;

  if (firstPaint) {
    paint(true);
  } else {
    frameToken += 1;
    switchWithShy(currentOutfit().frames[0]);
    scheduleAuto();
  }
  return true;
}

function cycleOutfit() {
  if (!outfits.length) return;
  currentIndex = (currentIndex + 1) % outfits.length;
  frameIndex = 0;
  frameToken += 1;
  switchWithShy(currentOutfit().frames[0]);
  scheduleAuto();
  if (window.petAPI) window.petAPI.saveOutfit(currentOutfit().id);
}

function nextFrame() {
  const outfit = currentOutfit();
  if (!outfit) return;
  touch();
  if (outfit.frames.length < 2) {
    say('这套就一个姿势', 2000);
    return;
  }
  frameIndex = (frameIndex + 1) % outfit.frames.length;
  showFrame(outfit.frames[frameIndex]);
  scheduleAuto();
}

function applyOutfitData(data) {
  if (!data || !Array.isArray(data.outfits) || !data.outfits.length) return;
  const before = currentOutfit() ? currentOutfit().id : null;
  outfits = data.outfits;
  if (Array.isArray(data.motions)) motions = data.motions;
  if (data.zones && typeof data.zones === 'object') zones = data.zones;
  if (data.shyMotion) shyId = data.shyMotion;
  if (data.singMotion) singId = data.singMotion;
  if (data.poses && typeof data.poses === 'object') poseMap = data.poses;
  if (data.expPrefix && typeof data.expPrefix === 'object') expPrefix = data.expPrefix;
  if (data.emotion && typeof data.emotion === 'object') {
    emotionCfg = data.emotion;
    if (Array.isArray(emotionCfg.lonelyLines) && emotionCfg.lonelyLines.length) EMO.lonelyLines = emotionCfg.lonelyLines;
    if (Array.isArray(emotionCfg.sadLines) && emotionCfg.sadLines.length) EMO.sadLines = emotionCfg.sadLines;
    if (Array.isArray(emotionCfg.poutLines) && emotionCfg.poutLines.length) EMO.poutLines = emotionCfg.poutLines;
    ['lonelyAfter', 'sadAfter', 'poutAfter', 'recoverAfter'].forEach((k) => {
      if (Number(emotionCfg[k]) > 0) EMO[k] = Number(emotionCfg[k]);
    });
  }
  if (Array.isArray(data.songs) && data.songs.length) songList = data.songs;
  if (data.cushion) cushionFile = data.cushion;
  if (Array.isArray(data.lines) && data.lines.length) monologueLines = data.lines.filter(Boolean);
  if (data.sleepLine) sleepLine = data.sleepLine;
  if (data.loveLine) loveLine = data.loveLine;
  autoSeconds = Number(data.autoSeconds) || 14;
  preloadAll();
  const index = Math.max(0, Math.min(outfits.length - 1, Number(data.index) || 0));
  const changed = before !== outfits[index].id;
  currentIndex = index;
  if (changed) frameIndex = 0;
  paint(!imageMode);
}

/* ---------- 按部位触发反应 ---------- */

// 头、身体、脚三段；头=撒娇，身体=生气，脚=唱歌（听歌时点脚是停下来）
function zoneAt(x, y) {
  if (!imageMode) return null;
  const el = visibleLayer();
  if (!el || !el.classList.contains('show')) return null;
  const r = el.getBoundingClientRect();
  if (x < r.left - 6 || x > r.right + 6) return null;
  if (y < r.top - 8 || y > r.bottom + 6) return null;

  const p = (y - r.top) / r.height;
  if (p < 0.36) return 'head';
  if (p < 0.8) return 'body';
  return 'feet';
}

function picsIn(mood) {
  return motions.filter((m) => m.mood === mood);
}

let pokes = [];
const POKE_LINES = ['不理你了！', '哼，别戳我', '再戳就生气了', '你好烦哦'];
const HEAD_LINES = ['嘿嘿，痒~', '摸摸头嘛', '别揉啦~'];
const CRY_LINES = ['你欺负我……', '我要哭了', '呜呜呜'];

function reactTo(zone) {
  touch();

  if (zone === 'head') {
    // 撒娇：点头部
    const list = picsIn('shy');
    if (hasPose('shy')) {
      showPose('shy', { cls: 'pos-sway' });
      setTimeout(() => {
        if (poseKindNow === 'shy') hidePose();
      }, 1600);
    } else if (list.length) {
      playMotion(list[Math.floor(Math.random() * list.length)].id);
    }
    burst();
    playSfx('04', 0.6);
    say(HEAD_LINES[Math.floor(Math.random() * HEAD_LINES.length)], 1400);
    pokes = [];
    return;
  }

  if (zone === 'body') {
    const now = Date.now();
    pokes = pokes.filter((t) => now - t < 2600);
    pokes.push(now);

    if (pokes.length >= 3) {
      pokes = [];
      const list = picsIn('cry');
      if (list.length) {
        const pick = list[Math.floor(Math.random() * list.length)];
        burst();
        playMotion(pick.id);
        say(CRY_LINES[Math.floor(Math.random() * CRY_LINES.length)], 2000);
      }
      return;
    }

    const list = picsIn('angry');
    if (list.length) {
      const pick = list[Math.floor(Math.random() * list.length)];
      burst();
      playMotion(pick.id);
      say(POKE_LINES[Math.floor(Math.random() * POKE_LINES.length)], 1400);
    }
    return;
  }

  if (zone === 'feet') {
    pokes = [];
    if (listening) {
      stopListening();
      say('好吧，不听了', 1500);
      return;
    }
    if (dancing) {
      stopDance();
      return;
    }
    sing();
  }
}

/* ---------- 没指令的时候，头顶冒字 ---------- */

let monoTimer = null;
let monologueAt = 0;

// 长句子按标点切成几段轮流显示，气泡不至于长到压住人
function splitText(text, maxLen) {
  const parts = String(text).split(/(?<=[，。！？；、,.!?;])/);
  const out = [];
  let cur = '';
  for (const p of parts) {
    if (!p) continue;
    if ((cur + p).length <= maxLen) {
      cur += p;
    } else {
      if (cur) out.push(cur);
      cur = p;
    }
  }
  if (cur) out.push(cur);
  return out.length ? out : [String(text)];
}

function saySplit(text, perMs) {
  const segs = splitText(text, 24);
  const ms = perMs || 2400;
  segs.forEach((seg, i) => {
    setTimeout(() => say(seg, ms), i * ms);
  });
  return segs.length * ms;
}

function monologueBlocked() {
  return (
    sleeping ||
    listening ||
    dancing ||
    singing ||
    state.dragging ||
    poseVisible() ||
    document.body.classList.contains('pose-solo') ||
    emotion !== 'idle'
  );
}

function scheduleMonologue() {
  clearTimeout(monoTimer);
  const wait = 36000 + Math.random() * 28000;
  monoTimer = setTimeout(() => {
    const text = monologueLines[monologueAt % Math.max(1, monologueLines.length)];
    if (!monologueBlocked() && text) {
      saySplit(text);
      monologueAt = (monologueAt + 1) % monologueLines.length;
    }
    scheduleMonologue();
  }, wait);
}

/* ---------- 待机时自己动一动 ---------- */

let idleTimer = null;

function scheduleIdleFidget() {
  clearTimeout(idleTimer);
  const wait = 3200 + Math.random() * 3800;
  idleTimer = setTimeout(() => {
    const el = visibleLayer();
    if (el && el.classList.contains('show') && !poseBusy() && emotion === 'idle') {
      const moves = [
        { cls: 'tap', ms: 620 },
        { cls: 'hop', ms: 780 },
        { cls: 'wob', ms: 990 },
        { cls: 'wob', ms: 990 }
      ];
      const pick = moves[Math.floor(Math.random() * moves.length)];
      el.classList.remove('tap', 'hop', 'wob');
      void el.offsetWidth;
      el.classList.add(pick.cls);
      setTimeout(() => el.classList.remove(pick.cls), pick.ms);
    }
    scheduleIdleFidget();
  }, wait);
}

/* ---------- 跟霏霏说话：关键词听懂，做动作 + 回一句 ---------- */

const chatbarEl = document.getElementById('chatbar');
const chatInputEl = document.getElementById('chatInput');
const chatSendEl = document.getElementById('chatSend');

// 顺序就是优先级：先看有没有提到学习，再看想不想我，再看累不累，最后才是喊名字
const CHAT_RULES = [
  {
    keys: ['还不学习', '不学习', '学习', '写作业', '作业', '看书', '读书', '考试', '复习'],
    pose: 'book',
    cls: 'holding',
    sfx: 'book',
    line: '好好学习考附中呀！ovo',
    hold: 3400
  },
  {
    keys: ['想你', '想我', '喜欢你', '爱你', '抱抱', '亲亲'],
    pose: 'heart',
    cls: 'pos-bounce',
    sfx: 'miss',
    line: '霏霏也想你了',
    hold: 2600
  },
  {
    keys: ['好累', '累', '困', '难过', '不开心', '烦', '压力', 'emo'],
    pose: 'pat',
    cls: 'patting',
    sfx: 'pat',
    line: '辛苦啦，摸摸头',
    hold: 3200
  },
  {
    keys: ['霏霏', '菲菲', '飞飞'],
    pose: 'salute',
    cls: 'standing',
    sfx: 'salute',
    line: '到！',
    hold: 2000
  }
];

const CHAT_UNKNOWN = ['嗯？我好像没听懂…', '再说一遍嘛，我在听', '这个我还不会呀，教教我', '诶？你说什么'];

// 统一入口：不管是从气泡、菜单还是输入条来的，都走这里
async function chatAct(kind, opts) {
  const o = opts || {};
  touch();
  if (sleeping) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  hideBubble();

  const src = poseSrc(kind);
  if (!src) {
    say('这套衣服还没有这个动作', 1800);
    return false;
  }
  burst();
  const ok = await showPose(kind, { cls: o.cls || 'pos-bounce' });
  if (!ok) return false;

  if (o.sfx) playSfx(o.sfx, 0.72);
  if (o.line) {
    const ms = o.sayMs || Math.min(4400, 900 + String(o.line).length * 200);
    say(o.line, ms);
  }
  const hold = o.hold || 2400;
  setTimeout(() => {
    if (poseKindNow === kind) hidePose();
  }, hold);
  return true;
}

function matchChat(text) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  for (const rule of CHAT_RULES) {
    if (rule.keys.some((k) => t.includes(k.toLowerCase()))) return rule;
  }
  return null;
}

async function handleChat(text) {
  const rule = matchChat(text);
  if (!rule) {
    touch();
    state.mood = 'happy';
    state.moodLeft = 1.4;
    say(CHAT_UNKNOWN[Math.floor(Math.random() * CHAT_UNKNOWN.length)], 2200);
    return;
  }
  await chatAct(rule.pose, {
    cls: rule.cls,
    sfx: rule.sfx,
    line: rule.line,
    hold: rule.hold
  });
}

function openChat() {
  if (!chatbarEl) return;
  document.body.classList.add('chat-open');
  touch();
  setTimeout(() => {
    if (chatInputEl) {
      chatInputEl.value = '';
      chatInputEl.focus();
    }
  }, 30);
}

function closeChat() {
  if (!chatbarEl) return;
  document.body.classList.remove('chat-open');
  if (chatInputEl) chatInputEl.blur();
  if (window.petAPI && window.petAPI.closeChat) window.petAPI.closeChat();
}

function submitChat() {
  if (!chatInputEl) return;
  const text = String(chatInputEl.value || '').trim();
  chatInputEl.value = '';
  document.body.classList.remove('chat-open');
  chatInputEl.blur();
  if (window.petAPI && window.petAPI.closeChat) window.petAPI.closeChat();
  if (text) handleChat(text);
}

if (chatInputEl) {
  chatInputEl.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      submitChat();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeChat();
    }
  });
  // 输入条里随便点都不算拖她
  chatInputEl.addEventListener('pointerdown', (e) => e.stopPropagation());
}

if (chatSendEl) {
  chatSendEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  chatSendEl.addEventListener('click', (e) => {
    e.preventDefault();
    submitChat();
  });
}

/* ---------- 交互 ---------- */

let pointerDown = null;
let lastInside = null;
let draggingPose = false;

function insideZone(x, y) {
  if (imageMode) {
    const el = poseVisible() ? poseEl : visibleLayer();
    if (!el || !el.classList.contains('show')) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 8 && y <= r.bottom + 6;
  }
  return x >= HIT.x0 && x <= HIT.x1 && y >= HIT.y0 && y <= HIT.y1;
}

function setHover(inside) {
  if (inside === lastInside) return;
  lastInside = inside;
  if (window.petAPI) window.petAPI.hover(inside);
}

async function beginDragPose() {
  if (sleeping) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  hideBubble();
  if (!hasPose('drag')) return;
  draggingPose = true;
  const ok = await showPose('drag', { cls: 'pet-drag', instant: true });
  if (!ok) draggingPose = false;
  if (ok) playSfx('drag', 0.55);
}

function endDragPose() {
  if (!draggingPose) return;
  draggingPose = false;
  hidePose();
}

window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (!insideZone(e.clientX, e.clientY)) return;
  touch();
  pointerDown = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  state.dragging = true;
  state.hop = 0;
  state.hopVel = 0;
  if (imageMode) {
    layerA.classList.add('dragging');
    layerB.classList.add('dragging');
  }
  try {
    document.documentElement.setPointerCapture(e.pointerId);
  } catch (err) {
    /* ignore */
  }
  if (window.petAPI) window.petAPI.dragStart({ x: e.clientX, y: e.clientY });
});

window.addEventListener('pointermove', (e) => {
  if (pointerDown) {
    const dist = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
    if (dist > 4 && !pointerDown.moved) {
      pointerDown.moved = true;
      // 真的拖起来了：切成被拎起的姿势
      if (!draggingPose) beginDragPose();
    }
  }
  setHover(insideZone(e.clientX, e.clientY) || !!pointerDown);
});

function endPointer(e, cancelled) {
  if (!pointerDown) return;
  const quick = !pointerDown.moved && performance.now() - pointerDown.t < 350;
  pointerDown = null;

  state.dragging = false;
  state.hop = 0;
  state.hopVel = 34;
  if (window.petAPI) window.petAPI.dragEnd();

  if (imageMode) {
    layerA.classList.remove('dragging');
    layerB.classList.remove('dragging');
  }

  if (draggingPose) endDragPose();

  if (quick && !cancelled) {
    if (sleeping) {
      wake();
    } else if (listening) {
      stopListening();
      say('好吧，不听了', 1500);
    } else if (dancing) {
      stopDance();
    } else if (emotion !== 'idle') {
      clearEmotion(false);
    } else if (imageMode) {
      const zone = zoneAt(e.clientX, e.clientY);
      if (zone) reactTo(zone);
      else petPop();
    } else {
      state.mood = 'happy';
      state.moodLeft = 1.5;
      say(randomLine());
    }
  } else if (imageMode) {
    petPop();
  }
  setHover(insideZone(e.clientX, e.clientY));
}

window.addEventListener('pointerup', (e) => endPointer(e, false));
window.addEventListener('pointercancel', (e) => endPointer(e, true));

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  touch();
  if (window.petAPI) window.petAPI.menu();
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('drop', async (e) => {
  e.preventDefault();
  if (!window.petAPI || !window.petAPI.setSkin) return;
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  const result = await window.petAPI.setSkin(file);
  if (result && result.ok) {
    say('这张我收下了，算一套新衣服。', 3200);
  } else if (result && result.error) {
    say(result.error, 3200);
  }
});

if (window.petAPI) {
  window.petAPI.onCursor(({ dx, dy }) => {
    state.eyeX = Math.max(-1, Math.min(1, Math.round(dx / 80)));
    state.eyeY = Math.max(-1, Math.min(1, Math.round(dy / 80)));
  });

  window.petAPI.onMotion(({ speed }) => {
    state.speed = speed || 0;
  });

  window.petAPI.onConfig((config) => {
    state.followMode = !!config.followMode;
  });

  window.petAPI.onOutfits((data) => {
    applyOutfitData(data);
  });

  window.petAPI.onOutfit((data) => {
    if (!data || !data.id) return;
    setOutfitById(data.id, { force: true });
  });

  window.petAPI.onFrameNext(() => nextFrame());

  if (window.petAPI.onPosePlay) window.petAPI.onPosePlay((id) => playMotion(id));
  if (window.petAPI.onSingPlay) window.petAPI.onSingPlay(() => sing());
  if (window.petAPI.onSleepPlay) window.petAPI.onSleepPlay(() => sleep());
  if (window.petAPI.onListenPlay) window.petAPI.onListenPlay(() => listen());
  if (window.petAPI.onDancePlay) window.petAPI.onDancePlay(() => dance());

  if (window.petAPI.onChatOpen) window.petAPI.onChatOpen(() => openChat());
  if (window.petAPI.onChatClose) window.petAPI.onChatClose(() => document.body.classList.remove('chat-open'));
  if (window.petAPI.onChatAct)
    window.petAPI.onChatAct((kind) => {
      const preset = {
        salute: { cls: 'standing', sfx: 'salute', line: '到！', hold: 2000 },
        book: { cls: 'holding', sfx: 'book', line: '好好学习考附中呀！ovo', hold: 3400 },
        pat: { cls: 'patting', sfx: 'pat', line: '辛苦啦，摸摸头', hold: 3200 }
      }[kind];
      if (preset) chatAct(kind, preset);
    });

  window.petAPI.onSay(() => {
    touch();
    state.mood = 'happy';
    state.moodLeft = 1.4;
    say(randomLine());
  });

  window.petAPI.onRemind((text) => {
    touch();
    state.mood = 'happy';
    state.moodLeft = 2;
    say(text, 6500);
  });

  if (window.petAPI.getOutfits) {
    window.petAPI.getOutfits().then((data) => applyOutfitData(data)).catch(() => {});
  }
}

scheduleIdleFidget();
scheduleMonologue();
scheduleBlink();
scheduleMicro();
startEmotionLoop();
requestAnimationFrame(loop);
