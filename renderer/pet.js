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

/* 台词 → 语音文件。气泡里冒出来的这句话，就用同一个声音念出来 */
const VOICE_MAP = {
  '哦哦……好想去海边。': 'wave1',
  '唉，好想去海边玩～': 'wave2',
  '海风吹过来啦，哦哦~': 'wave3',
  '我想和你谈论宇宙和天空': 'line-sky',
  '祝你有良好的睡眠，健康的身体，希望你快乐，像树一样枝繁叶茂，永远有健康的身体和美好的人生': 'line-wish1',
  '人生迷茫是常态，难过想哭不必硬扛，世事好坏相伴，愿你往后只流幸福的泪水': 'line-wish2',
  '好好吃饭哦': 'line-eat',
  '好困呀，记得今天也要早点睡觉': 'line-sleep',
  '晚安，我先睡啦': 'sleep-line',
  '爱你呀': 'love-line',
  '我先回家啦，明天见～': 'farewell',
  '你去哪了…': 'emo-lonely1',
  '陪我一下嘛～': 'emo-lonely2',
  '我在这儿等你好久了': 'emo-lonely3',
  '你是不是把我忘了': 'emo-sad1',
  '一个人有点无聊': 'emo-sad2',
  '哼，不理你了': 'emo-pout1',
  '你自己忙吧': 'emo-pout2',
  '我不说话了': 'emo-pout3',
  '羞羞~': 'change1',
  '换衣服啦，不许偷看哦': 'change2',
  '哎呀别盯着看嘛~': 'change3',
  '好啦，我不生气了': 'calm',
  '我醒啦~': 'wake-line',
  '生命给了我多少积雪，我就能遇到多少春天': 'line-spring',
  '鹅鹅~谢谢': 'feed-thanks',
  '哼，你才是笨蛋': 'nick-tease',
  '嘿嘿，叫我干嘛呀': 'nick-shy',
  '我们更亲近了一点呢': 'levelup',
  '早安呀，今天也要好好的': 'morning',
  '哦哦？': 'doze1',
  '再睡五分钟…': 'doze2',
  '放学啦，我们走吧': 'cheer',
  '节日快乐呀，今天也要开心': 'festival',
  '哦哦，好吧，下次见，记得想我呀': 'farewell2',
  '哦哦，回来啦': 'comeback',
  '我是霏霏，住在你电脑右下角。我会换衣服，会撒娇，也会听歌跳舞。你摸摸我的头，我会害羞。你学习的时候，我就在旁边陪着你。哦哦，鹅鹅，我们做个好朋友吧。': 'intro-line'
};

function voiceOf(text) {
  const key = String(text == null ? '' : text).trim();
  return VOICE_MAP[key] || '';
}

/* 念出来，顺便把气泡显示时长拉到语音长度，别话说一半字就没了 */
function speakText(text, ms) {
  const key = voiceOf(text);
  if (!key) return ms;
  const a = loadSfx(key);
  const now = Date.now();
  // 同一句 4 秒内不重复开口，连续点也不会叠成一团
  if (text === lastVoiceText && now - lastVoiceTextAt < 4000) return ms;
  if (now - lastVoiceAt < 550 && text !== lastVoiceText) {
    // 上一句还没说完，新的一句就让气泡先走，别抢声音
    return ms;
  }
  lastVoiceText = text;
  lastVoiceTextAt = now;
  lastVoiceAt = now;
  playSfx(key, 0.9);
  const dur = a && isFinite(a.duration) ? a.duration : 0;
  return dur > 0 ? Math.max(ms, Math.round(dur * 1000) + 700) : ms;
}

function say(text, ms = 3400) {
  ms = speakText(text, ms);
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
let lastPaint = 0;

function loop(now) {
  // 降帧：平时 30 帧，夜里/暂停时更低，CPU 别一直烤着
  const gap = paused ? 140 : nightOn ? 70 : lowPower ? 80 : 33;
  if (now - lastPaint < gap) {
    requestAnimationFrame(loop);
    return;
  }
  lastPaint = now;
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

/* ---------- 双模式 / 配置 / 音频队列 ---------- */
let MODE = 'creator';
let CREATOR_ALIAS = '创造者';
let FRIEND_NICKNAME = '';
let awaitingCode = false;
let masterVolume = 0.75;
let speechRate = 1;
let quietMode = 'off';
let quietUntil = 0;
let lastSpokeAt = 0;
let modeGreeted = false;
let booted = false;
let welcomePending = false;

function greetFriend() {
  const nick = FRIEND_NICKNAME || '';
  if (!nick) {
    say('欢迎来玩呀', 2200);
    return;
  }
  // 语音是一条固定的「你好呀～」，名字走在气泡里，改名字也不用重新配音
  playSfx('hi-friend', 0.92);
  bubbleTextEl.textContent = nick + '，你好呀～我在这儿陪你';
  anchorBubble();
  bubbleEl.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleEl.classList.remove('show'), 3600);
  if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-bounce' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 2800);
  }
  burst();
}

function sayComeback() {
  if (farewelling) return;
  if (sleeping || nightOn || listening || singing || dancing) return;
  if (MODE === 'friend' && FRIEND_NICKNAME) {
    greetFriend();
    return;
  }
  if (FRIEND_NICKNAME) say('哦哦，回来啦，' + FRIEND_NICKNAME, 2600);
  else say('哦哦，回来啦', 2400);
  if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-sway' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 2200);
  }
}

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

let activeSfx = null;
let lastVoiceAt = 0;
let lastVoiceText = '';
let lastVoiceTextAt = 0;

function setQuiet(mode) {
  if (mode !== 'hour' && mode !== 'today' && mode !== 'mute' && mode !== 'off') mode = 'off';
  quietMode = mode;
  if (mode === 'hour') quietUntil = Date.now() + 60 * 60 * 1000;
  else if (mode === 'today') {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    quietUntil = end.getTime();
  } else quietUntil = 0;
  if (mode !== 'off' && mode !== 'mute') {
    // 到点自动解除，不用她一直哑着
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => {
      quietMode = 'off';
      quietUntil = 0;
    }, Math.max(1000, quietUntil - Date.now()));
  }
}
let quietTimer = null;

// 现在能不能出声（静音 / 安静一小时 / 今天别说话 都拦住）
function voiceBlocked() {
  if (muted) return true;
  if (quietMode === 'off') return false;
  if (quietMode === 'mute') return true;
  if (quietUntil && Date.now() > quietUntil) {
    quietMode = 'off';
    return false;
  }
  return true;
}

function playSfx(name, vol) {
  if (!name) return;
  if (voiceBlocked()) return;
  const a = loadSfx(name);
  if (!a) return;
  // 同一时间只留一条声音，新的开口前先把旧的收掉
  if (activeSfx && activeSfx !== a) {
    try {
      activeSfx.pause();
      activeSfx.currentTime = 0;
    } catch (err) {
      /* 忽略 */
    }
  }
  activeSfx = a;
  try {
    a.pause();
    a.currentTime = 0;
    a.volume = Math.max(0, Math.min(1, (vol == null ? SFX_VOL : vol) * masterVolume));
    a.playbackRate = speechRate;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (err) {
    /* 忽略 */
  }
}

function stopAllSfx() {
  activeSfx = null;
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
  // 台词语音，提前缓存好，第一次说也不卡
  Object.keys(VOICE_MAP).forEach((t) => loadSfx(VOICE_MAP[t]));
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

/* 没有表情帧时的小特效：爱心、生气、眼泪、汗、Zzz */
const fxNode = document.getElementById('fx2');
let fxTimer = null;

function fxShow(type, ms) {
  if (!fxNode || paused || nightOn || document.body.classList.contains('hiding')) return;
  if (document.body.classList.contains('low-power')) return;
  const glyph = { heart: '♥', shy: '♥', anger: '💢', tears: '💧', sweat: '💧', zzz: 'Z z', dizzy: '✨💫' }[type] || '♥';
  fxNode.textContent = glyph;
  fxNode.className = 'fx2 show fx-' + type;
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => {
    fxNode.className = 'fx2';
  }, ms || 1600);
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
  if (!hasPose('sing')) {
    // 新衣服没有抱吉他的图：留在本衣服上摇一摇，照样唱
    animateCurrentFrame('sway', 2600);
    fxShow('heart', 2000);
    playSfx('sing', 0.6);
    say('这套没有吉他，我照样给你唱～', 2600);
    return;
  }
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
  const pool = ['Z', 'z', 'z', '✦'];
  z.textContent = pool[Math.floor(Math.random() * pool.length)];
  z.style.left = 50 + Math.random() * 16 + '%';
  z.style.fontSize = (8 + Math.random() * 4).toFixed(1) + 'px';
  z.style.setProperty('--drift', Math.round((Math.random() - 0.5) * 20) + 'px');
  dreamEl.appendChild(z);
  setTimeout(() => z.remove(), 2700);
}

async function sleep() {
  if (sleeping) {
    wake();
    return;
  }
  // 有睡衣套素材就走“打哈欠 → 换睡衣 → 犯困”的完整流程
  if (nightReady()) {
    enterNight({ auto: false });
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
  if (nightOn) {
    wakeFromNight(quiet);
    return;
  }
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

let muted = false;
let paused = false;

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
    animateCurrentFrame('sway', 2400);
    fxShow('heart', 1800);
    say('这套没有小板凳，我就站着听你放歌～', 2800);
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
  resetDayIfNeeded();
  bond.listens += 1;
  addBond(4);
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
    animateCurrentFrame('bounce', 3600);
    fxShow('heart', 2000);
    playSfx('dance', 0.6);
    say('没有舞裙也能跳两下～', 2600);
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
  // 不管停在哪个舞姿帧上，都要平滑收回来，别僵在最后一帧
  poseEl.classList.remove('dancing');
  if (poseVisible() || poseKindNow) hidePose();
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
  lonelyAfter: 1800,
  sadAfter: 2100,
  poutAfter: 2400,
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
  emotionAt = Date.now();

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
  }, 60000);
}

function clearEmotion(quiet) {
  const was = emotion;
  emotion = 'idle';
  emotionAt = 0;
  clearInterval(emotionSayTimer);
  emotionSayTimer = null;
  lastInteract = Date.now();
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

  if (emotion === 'pout' && Date.now() - emotionAt >= EMO.recoverAfter * 1000) {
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
  if (nightOn) return;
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

  const picked = outfits[at];
  // 手动换装优先：选睡衣就进夜间，选别的就安静退出夜间，并压住自动哄睡
  if (picked && picked.id === 'night') {
    if (!nightOn) {
      touch();
      enterNight({ auto: false });
      return true;
    }
  } else if (nightOn) {
    nightCooldownUntil = Date.now() + 45 * 60 * 1000;
    wakeFromNight(true).then(() => {
      if (currentOutfit() && currentOutfit().id !== id) setOutfitById(id, { force: true });
    });
    return true;
  } else {
    // 手动挑的衣服优先，别过一会儿又被自动哄睡换回睡衣
    nightCooldownUntil = Date.now() + 45 * 60 * 1000;
  }

  const firstPaint = !imageMode;
  currentIndex = at;
  frameIndex = 0;

  // 换新衣服先回到平静状态，别把上一个动作/情绪带过去
  if (dancing) stopDance(true);
  if (singing) stopSing(true);
  if (listening) stopListening(true);
  if (poseKindNow) hidePose();
  clearEmotion(true);
  const fit = currentOutfit();
  document.body.classList.toggle('summer-mode', !!(fit && fit.group === 'summer'));

  if (firstPaint) {
    paint(true);
  } else {
    frameToken += 1;
    switchWithShy(currentOutfit().frames[0]);
    scheduleAuto();
  }
  if (fit && (fit.group === 'summer' || fit.id === 'night')) {
    setTimeout(() => summerHello(fit), 620);
  }
  return true;
}

/* ---------- 夏日装扮的小氛围 ---------- */
const SUMMER_LINES = [
  { text: '哦哦……好想去海边。', sfx: 'wave1' },
  { text: '唉，好想去海边玩～', sfx: 'wave2' },
  { text: '海风吹过来啦，哦哦~', sfx: 'wave3' }
];
let summerSayAt = 0;
let summerIdx = -1;

function summerLine(force) {
  const now = Date.now();
  if (!force && now - summerSayAt < 45000) return;
  summerSayAt = now;
  summerIdx = (summerIdx + 1) % SUMMER_LINES.length;
  const item = SUMMER_LINES[summerIdx];
  playSfx(item.sfx, 0.9);
  bubbleTextEl.textContent = item.text;
  anchorBubble();
  bubbleEl.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleEl.classList.remove('show'), 3200);
}

function summerHello(outfit) {
  if (!outfit || sleeping || nightOn || listening || singing || dancing) return;
  // 先做个遮阳/开心的小动作，再说一句
  if (hasPose('shy')) {
    showPose('shy', { cls: 'pos-sway' });
    setTimeout(() => {
      if (poseKindNow === 'shy') hidePose();
    }, 1900);
  } else {
    animateCurrentFrame('sway', 1500);
  }
  fxShow('heart', 1800);
  setTimeout(() => summerLine(true), 350);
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
  if (Array.isArray(data.lines) && data.lines.length) monologueLines = data.lines.filter(Boolean);  if (data.sleepLine) sleepLine = data.sleepLine;
  if (data.loveLine) loveLine = data.loveLine;
  if (data.bond) applyBond(data.bond);
  if (typeof data.countdown === 'string' && data.countdown) countdownAt = data.countdown;
  if (data.mode) applyModeData(data);
  if (typeof data.welcomePending === 'boolean') welcomePending = data.welcomePending;
  if (!booted) {
    booted = true;
    setTimeout(() => {
      document.body.classList.remove('booting');
      if (!welcomePending) setTimeout(() => sayComeback(), 900);
    }, 420);
  }
  autoSeconds = Number(data.autoSeconds) || 14;
  preloadAll();
  const index = Math.max(0, Math.min(outfits.length - 1, Number(data.index) || 0));
  const changed = before !== outfits[index].id;
  currentIndex = index;
  if (changed) frameIndex = 0;
  const loaded = currentOutfit();
  document.body.classList.toggle('summer-mode', !!(loaded && loaded.group === 'summer'));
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
const CREATOR_HEAD_LINES = ['哦哦~被你摸头最舒服啦', '创造者的手最温柔了', '再摸一下嘛，鹅鹅'];
const CRY_LINES = ['你欺负我……', '我要哭了', '呜呜呜'];

function reactTo(zone) {
  touch();
  resetDayIfNeeded();
  if (guessZone(zone)) return;

  if (zone === 'head') {
    bond.pats += 1;
    addBond(4);
    // 撒娇：点头部；新衣服没有这张图就留在本衣服上晃一晃
    if (hasPose('shy')) {
      showPose('shy', { cls: 'pos-sway' });
      setTimeout(() => {
        if (poseKindNow === 'shy') hidePose();
      }, 1600);
    } else {
      animateCurrentFrame('sway', 1400);
      fxShow('heart', 1600);
    }
    burst();
    playSfx('04', 0.6);
    if (MODE === 'creator') {
      say(CREATOR_HEAD_LINES[Math.floor(Math.random() * CREATOR_HEAD_LINES.length)], 2000);
    } else {
      say(HEAD_LINES[Math.floor(Math.random() * HEAD_LINES.length)], 1400);
    }
    pokes = [];
    return;
  }

  if (zone === 'body') {
    bond.pokes += 1;
    addBond(2);
    const now = Date.now();
    pokes = pokes.filter((t) => now - t < 2600);
    pokes.push(now);

    if (MODE === 'creator') {
      // 创造者戳她，她不生气，只会凑过来
      const shyList = picsIn('shy');
      if (hasPose('shy')) {
        showPose('shy', { cls: 'pos-sway' });
        setTimeout(() => {
          if (poseKindNow === 'shy') hidePose();
        }, 1500);
      } else if (shyList.length) {
        playMotion(shyList[Math.floor(Math.random() * shyList.length)].id);
      }
      burst();
      say('干嘛呀，鹅鹅~', 1600);
      return;
    }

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
  // 长句是一整段语音，这里整句念一次，别跟着分段重复念
  speakText(text, 0);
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
    if (!monologueBlocked() && text && Date.now() - lastInteract > 20000) {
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
    keys: ['还有多久', '倒计时', '几点放学', '几点下课', '几点下班'],
    special: 'countdown'
  },
  {
    keys: ['你是谁', '介绍一下', '介绍下', '介绍自己', '你叫什么', '你的人设', '人设'],
    special: 'intro'
  },
  {
    keys: ['好感', '羁绊', '亲密度', '几级', '等级'],
    special: 'bond'
  },
  {
    keys: ['今天怎么样', '今天过得', '今天干啥', '汇报', '陪了我多久', '陪我多久', '陪了多久'],
    special: 'day'
  },
  {
    keys: ['早安', '早上好'],
    pose: 'heart',
    cls: 'pos-bounce',
    sfx: 'miss',
    line: '早安呀，今天也要好好的',
    hold: 2600
  },
  {
    keys: ['晚安', '睡啦', '睡觉', '困了', '我要睡'],
    special: 'sleep'
  },
  {
    keys: ['投喂', '零食', '奶茶', '吃点', '喂我', '饿了'],
    special: 'feed'
  },
  {
    keys: ['唱首歌', '唱歌', '唱一个'],
    special: 'sing'
  },
  {
    keys: ['跳舞', '跳个舞', '跳一个'],
    special: 'dance'
  },
  {
    keys: ['听歌', '听会儿歌', '放首歌'],
    special: 'listen'
  },
  {
    keys: ['霏宝', '宝贝', '小可爱', '宝儿'],
    pose: 'shy',
    cls: 'pos-sway',
    sfx: 'shy',
    line: '嘿嘿，叫我干嘛呀',
    hold: 2400
  },
  {
    keys: ['笨蛋', '小笨蛋', '傻瓜'],
    pose: 'pout',
    cls: 'pouting',
    sfx: 'pout',
    line: '哼，你才是笨蛋',
    hold: 2800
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
  if (sleeping && !nightOn) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  hideBubble();

  const src = poseSrc(kind);
  if (!src) {
    // 新衣服没有这个姿势的图：留在当前衣服上，用程序动效 + 小特效兜底
    const animMap = {
      shy: 'sway',
      heart: 'bounce',
      sing: 'sway',
      listen: 'sway',
      book: 'sway',
      salute: 'bounce',
      pat: 'sway',
      pout: 'shake',
      cry: 'shake'
    };
    const fxMap = { shy: 'shy', heart: 'heart', pat: 'heart', cry: 'tears', pout: 'anger', book: 'heart' };
    animateCurrentFrame(animMap[kind] || 'bounce', Math.max(1400, o.hold || 2000));
    if (fxMap[kind]) fxShow(fxMap[kind], 2000);
    if (o.sfx) playSfx(o.sfx, 0.72);
    if (o.line) {
      const ms = o.sayMs || Math.min(4400, 900 + String(o.line).length * 200);
      say(o.line, ms);
    }
    return true;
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
  const raw = String(text == null ? '' : text).trim();
  if (awaitingCode) {
    awaitingCode = false;
    if (window.petAPI && window.petAPI.setMode) window.petAPI.setMode({ mode: 'creator', code: raw });
    return;
  }
  const creatorHit = raw.match(/创造者模式\s*([\s\S]*)$/);
  if (creatorHit) {
    const code = (creatorHit[1] || '').trim();
    if (!code) {
      awaitingCode = true;
      say('暗号呢？说「创造者模式 你的暗号」', 2800);
      return;
    }
    if (window.petAPI && window.petAPI.setMode) window.petAPI.setMode({ mode: 'creator', code });
    return;
  }
  if (/朋友模式|访客模式/.test(raw)) {
    if (window.petAPI && window.petAPI.setMode) window.petAPI.setMode({ mode: 'friend' });
    return;
  }
  const setFriend = raw.match(/^设置朋友[:：\s]*(.)/);
  if (setFriend) {
    if (MODE !== 'creator') {
      say('这个只有创造者能设置哦', 2200);
      return;
    }
    if (window.petAPI && window.petAPI.friendSetup) window.petAPI.friendSetup(setFriend[1]);
    return;
  }
  const bindHit = raw.match(/^绑定[:：\s]*(\S+)/) || raw.match(/^([\u4e00-\u9fa5]{2}-\d{4})$/);
  if (bindHit) {
    if (window.petAPI && window.petAPI.friendBind) window.petAPI.friendBind(bindHit[1]);
    return;
  }
  if (/^退出$|关闭霏霏|退出霏霏/.test(raw)) {
    if (window.petAPI && window.petAPI.quitApp) window.petAPI.quitApp();
    return;
  }

  // 口头禅彩蛋：哦哦 / 鹅鹅 / 刷屏 / 鬼脸
  if (/哦哦哦哦+/.test(raw)) {
    state.mood = 'angry';
    state.moodLeft = 2.4;
    if (hasPose('pout')) {
      showPose('pout', { cls: 'pos-shake' });
      setTimeout(() => {
        if (poseKindNow === 'pout') hidePose();
      }, 2000);
    }
    say('哦你个头啦，别一直哦了', 2200);
    return;
  }
  if (/鹅鹅鹅鹅*/.test(raw) && raw.length >= 3) {
    state.mood = 'angry';
    state.moodLeft = 2;
    say('鹅鹅鹅！吵死啦', 2000);
    return;
  }
  if (/^(哦鹅|鹅哦)$/.test(raw)) {
    state.mood = 'funny';
    state.moodLeft = 2.2;
    if (hasPose('pout')) {
      showPose('pout', { cls: 'pos-sway' });
      setTimeout(() => {
        if (poseKindNow === 'pout') hidePose();
      }, 1800);
    }
    say('略略略，做个鬼脸', 1800);
    return;
  }
  if (/^(哦哦|哦)$/.test(raw)) {
    if (hasPose('shy')) {
      showPose('shy', { cls: 'pos-sway' });
      setTimeout(() => {
        if (poseKindNow === 'shy') hidePose();
      }, 1500);
    }
    say('哦哦？', 1500);
    return;
  }
  if (/^(鹅鹅)$/.test(raw)) {
    gooseCount = Date.now() - gooseLastAt < 8000 ? gooseCount + 1 : 1;
    gooseLastAt = Date.now();
    if (gooseCount >= 3) {
      gooseCount = 0;
      say('鹅鹅鹅！那我转个圈给你看', 1600);
      setTimeout(() => dance(), 500);
    } else {
      say('鹅鹅~', 1500);
      burst();
    }
    return;
  }

  // 小玩具
  if (/猜拳/.test(raw)) return playGuess();
  if (/今天吃啥|吃什么|吃啥/.test(raw)) return pickFood();
  if (/^复读/.test(raw)) {
    const t = raw.replace(/^复读[:：\s]*/, '');
    say(t ? '复读：' + t : '复读：' + (lastChatText || '鹅鹅'), 2400);
    return;
  }
  if (/番茄钟|陪学/.test(raw)) return startPomodoro(/45/.test(raw) ? 45 : 25);

  lastChatText = raw;
  if (/安静|别说了|不要说话|别吵|闭嘴/.test(raw)) {
    setQuiet('hour');
    if (window.petAPI && window.petAPI.setConfig) window.petAPI.setConfig({ quiet: 'hour' });
    say('好，我安静一小时，就出气泡不出声', 2600);
    return;
  }
  if (/可以说话了|出声吧|说话吧|恢复说话|不用安静/.test(raw)) {
    setQuiet('off');
    if (window.petAPI && window.petAPI.setConfig) window.petAPI.setConfig({ quiet: 'off' });
    say('哦哦，我又能说话啦', 2200);
    return;
  }
  if (/霏霏控制台|打开控制台/.test(raw)) {
    if (MODE === 'creator') {
      say('好，菜单给你打开', 1600);
      if (window.petAPI && window.petAPI.menu) window.petAPI.menu();
    } else {
      say('这个只有创造者能开哦', 2200);
    }
    return;
  }
  const rule = matchChat(raw);
  if (!rule) {
    touch();
    resetDayIfNeeded();
    bond.chats += 1;
    addBond(2);
    state.mood = 'happy';
    state.moodLeft = 1.4;
    say(CHAT_UNKNOWN[Math.floor(Math.random() * CHAT_UNKNOWN.length)], 2200);
    return;
  }
  resetDayIfNeeded();
  bond.chats += 1;
  if (rule.special === 'intro') return introSelf();
  if (rule.special === 'bond') {
    addBond(2);
    return bondReport();
  }
  if (rule.special === 'day') {
    addBond(2);
    return dayReport();
  }
  if (rule.special === 'countdown') {
    addBond(2);
    return countdownReport();
  }
  if (rule.special === 'sleep') {
    if (hasPose('shy')) chatAct('shy', { cls: 'pos-sway', sfx: 'shy', line: '好，那我去睡啦', hold: 1200 });
    setTimeout(() => sleep(), 700);
    return;
  }
  if (rule.special === 'feed') {
    addBond(2);
    return feed('snack');
  }
  if (rule.special === 'sing') {
    addBond(4);
    return sing();
  }
  if (rule.special === 'dance') {
    addBond(4);
    return dance();
  }
  if (rule.special === 'listen') {
    addBond(4);
    return listen();
  }
  addBond(3);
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
let lastMove = null;
let moveSamples = [];
let pointerFling = false;
let flingActive = false;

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
  if (sleeping && !nightOn) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  hideBubble();
  if (!hasPose('drag')) {
    // 新衣服没有专门的拖拽图：保留当前衣服，套上被拎起来的动效
    draggingPose = true;
    layers.forEach((el) => {
      if (el.classList.contains('show')) el.classList.add('pet-drag', 'snap');
    });
    playSfx('drag', 0.55);
    return;
  }
  draggingPose = true;
  const ok = await showPose('drag', { cls: 'pet-drag', instant: true });
  if (!ok) draggingPose = false;
  if (ok) playSfx('drag', 0.55);
}

function endDragPose() {
  if (!draggingPose) return;
  draggingPose = false;
  layers.forEach((el) => el.classList.remove('pet-drag', 'snap'));
  hidePose();
}

window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (!insideZone(e.clientX, e.clientY)) return;
  if (locked) {
    // 位置锁着的时候，只当她被戳了一下，窗口不动
    touch();
    reactTo(zoneAt(e.clientX, e.clientY));
    return;
  }
  touch();
  moveSamples.length = 0;
  lastMove = null;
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
    lastMove = { x: e.clientX, y: e.clientY, t: performance.now() };
    moveSamples.push(lastMove);
    while (moveSamples.length > 8) moveSamples.shift();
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

  // 松手前甩得够快，就交给主进程做抛飞，先别收掉"被拎起来"的姿势
  let releaseSpeed = 0;
  if (moveSamples.length >= 2) {
    const a = moveSamples[0];
    const b = moveSamples[moveSamples.length - 1];
    const dt = b.t - a.t;
    if (dt > 0) releaseSpeed = (Math.hypot(b.x - a.x, b.y - a.y) / dt) * 1000;
  }
  moveSamples.length = 0;
  pointerFling = !quick && releaseSpeed > 820;
  if (pointerFling) {
    // 万一主进程那边没判定成抛飞，400 毫秒后自己收场，别一直拎着
    setTimeout(() => {
      if (pointerFling && !flingActive) {
        pointerFling = false;
        if (draggingPose) endDragPose();
      }
    }, 400);
  }

  state.dragging = false;
  state.hop = 0;
  state.hopVel = 34;
  if (window.petAPI) window.petAPI.dragEnd();

  if (imageMode) {
    layerA.classList.remove('dragging');
    layerB.classList.remove('dragging');
  }

  if (draggingPose && !pointerFling) endDragPose();

  if (quick && !cancelled) {
    if (nightOn) {
      nightTouchReact();
    } else if (sleeping) {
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

// 连点两下 = 让她自我介绍一下
window.addEventListener('dblclick', (e) => {
  if (!insideZone(e.clientX, e.clientY)) return;
  e.preventDefault();
  introSelf();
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
    onCursorNear(dx, dy);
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

  if (window.petAPI.onFarewell) window.petAPI.onFarewell(() => doFarewell());
  if (window.petAPI.onFeed) window.petAPI.onFeed((kind) => feed(kind || 'snack'));
  if (window.petAPI.onBondReport) window.petAPI.onBondReport(() => bondReport());
  if (window.petAPI.onDayReport) window.petAPI.onDayReport(() => dayReport());
  if (window.petAPI.onIntro) window.petAPI.onIntro(() => introSelf());
  if (window.petAPI.onCountdown) window.petAPI.onCountdown((time) => setCountdown(time));
  if (window.petAPI.onModeChanged)
    window.petAPI.onModeChanged((data) => {
      applyModeData(data);
      if (data && data.mode === 'creator') say('欢迎回来，我的' + (data.creatorAlias || '创造者'), 2800);
      else say('好，那我先按朋友模式来', 2400);
    });
  if (window.petAPI.onModeHint) window.petAPI.onModeHint((text) => say(text, 2600));
  if (window.petAPI.onModeNeedCode)
    window.petAPI.onModeNeedCode(() => {
      awaitingCode = true;
      say('要切回创造者？把暗号说给我听', 3000);
    });
  if (window.petAPI.onModeCodeWrong) window.petAPI.onModeCodeWrong(() => say('暗号不对哦，再想想', 2400));
  if (window.petAPI.onVoiceTest)
    window.petAPI.onVoiceTest(() => {
      const keys = Object.keys(VOICE_MAP);
      if (!keys.length) return;
      say(keys[Math.floor(Math.random() * keys.length)], 2600);
    });
  if (window.petAPI.onWelcomeClosed)
    window.petAPI.onWelcomeClosed((data) => {
      const nick = data && data.nickname ? data.nickname : '';
      touch();
      setTimeout(() => {
        if (sleeping || listening || singing || dancing) return;
        if (nick) {
          if (hasPose('heart')) {
            showPose('heart', { cls: 'pos-bounce' });
            setTimeout(() => {
              if (poseKindNow === 'heart') hidePose();
            }, 2600);
          }
          burst();
          say(nick + '，你好呀～以后我就在这儿陪你了', 3600);
        } else if (MODE === 'creator') {
          say('欢迎回来，我的' + CREATOR_ALIAS, 2800);
        }
      }, 700);
    });
  if (window.petAPI.onBondResetDay)
    window.petAPI.onBondResetDay(() => {
      bond.pats = 0;
      bond.pokes = 0;
      bond.chats = 0;
      bond.feeds = 0;
      bond.listens = 0;
      saveBondSoon();
      say('今天的次数清空啦', 2000);
    });
  if (window.petAPI.onBoss)
    window.petAPI.onBoss((data) => {
      const hidden = !!(data && data.hidden);
      muted = !!(data && data.muted);
      if (muted) stopAllSfx();
      if (hidden) {
        hideBubble();
        document.body.classList.remove('showing');
        document.body.classList.add('hiding');
        setPaused(true);
      } else {
        document.body.classList.remove('hiding');
        setPaused(false);
        document.body.classList.add('showing');
        setTimeout(() => document.body.classList.remove('showing'), 720);
        setTimeout(() => {
          if (!sleeping && !nightOn) say('哦哦？', 1800);
        }, 360);
      }
    });
  if (window.petAPI.onMute)
    window.petAPI.onMute((flag) => {
      muted = !!flag;
      if (muted) stopAllSfx();
    });

  if (window.petAPI.onLock)
    window.petAPI.onLock((flag) => {
      locked = !!flag;
      say(locked ? '位置锁好啦，这下拖不动我了' : '好，又可以拖着我走啦', 2200);
    });

  if (window.petAPI.onPower)
    window.petAPI.onPower((data) => {
      lowPower = !!(data && data.low);
      document.body.classList.toggle('low-power', lowPower);
      say(lowPower ? '我先省点电，动作放慢一点' : '电省完啦，我精神回来了', 2200);
    });

  if (window.petAPI.onTool) window.petAPI.onTool((name) => runTool(name));

  // 甩飞：飞、撞、落地晕
  if (window.petAPI.onFling)
    window.petAPI.onFling((data) => {
      if (!data) return;
      if (data.phase === 'start') {
        flingActive = true;
        if (!draggingPose) beginDragPose();
        if (data.speed > 2600) say('哇啊——轻点甩！我头发都飞了', 1900);
        else if (Math.random() < 0.75) say('飞起来啦——', 1400);
      } else if (data.phase === 'bounce') {
        playSfx('drag', 0.35);
        if (data.bounces === 1) fxShow('sweat', 900);
      } else if (data.phase === 'land') {
        pointerFling = false;
        flingActive = false;
        if (draggingPose) endDragPose();
        if ((data.peak || 0) > 1800 || (data.bounces || 0) >= 2) {
          fxShow('dizzy', 2400);
          animateCurrentFrame('sway', 1700);
          playSfx('04', 0.45);
          say('哦哦…晕了，眼前全是星星', 2400);
        } else {
          state.hop = 0;
          state.hopVel = 42;
          say('咚…落地了', 1400);
        }
      }
    });

  // 逗她玩：追光点
  if (window.petAPI.onToy)
    window.petAPI.onToy((data) => {
      if (!data) return;
      if (data.phase === 'start') {
        say('光点在哪？我来啦', 1600);
        animateCurrentFrame('bounce', 620);
      } else if (data.phase === 'catch') {
        burst();
        playSfx('04', 0.5);
        say(['抓到你啦！', '扑到啦！', '嘿嘿，按住你了'][Math.floor(Math.random() * 3)], 1300);
      } else if (data.phase === 'rest') {
        fxShow('sweat', 1600);
        animateCurrentFrame('sway', 900);
        say('追不动了…让我歇会儿', 1800);
      } else if (data.phase === 'resume') {
        say('又动了！那我再来', 1200);
      } else if (data.phase === 'end') {
        say('不玩啦？那我歇着', 1400);
      }
    });

  if (window.petAPI.onFriendSetup)
    window.petAPI.onFriendSetup((r) => {
      if (!r || !r.ok) {
        say((r && r.error) || '没设置成功，再试一次', 2400);
        return;
      }
      FRIEND_NICKNAME = r.nickname;
      say('好呀，以后她叫' + r.nickname + '，口令是 ' + r.code + '（让她输入就能进来）', 5200);
    });

  if (window.petAPI.onFriendBind)
    window.petAPI.onFriendBind((r) => {
      if (!r || !r.ok) {
        say((r && r.error) || '这个口令我认不出来', 2400);
        return;
      }
      FRIEND_NICKNAME = r.nickname || '';
      MODE = 'friend';
      greetFriend();
    });

  if (window.petAPI.getOutfits) {
    window.petAPI.getOutfits().then((data) => applyOutfitData(data)).catch(() => {});
  }
}

/* ---------- 退场：先道别，缩成小光点，再交给主进程关窗口 ---------- */

let locked = false;
let gooseCount = 0;
let gooseLastAt = 0;
let lastChatText = '';
let lowPower = false;
let farewelling = false;

async function doFarewell() {
  if (farewelling) return;
  farewelling = true;

  // 先把正在响的歌和语音掐掉，别和告别话叠在一起
  try {
    stopAllSfx();
    if (waveCtx) stopWaves(true);
  } catch (err) {
    /* 忽略 */
  }
  if (dancing) stopDance(true);
  if (singing) stopSing(true);
  if (listening) stopListening(true);
  if (nightOn) wakeFromNight(true);
  sleeping = false;
  clearEmotion(true);
  hideBubble();

  const a = loadSfx('farewell2');
  const dur = (a && isFinite(a.duration) && a.duration > 0 ? a.duration : 2.5) * 1000;
  playSfx('farewell2', 0.95);
  say('哦哦，好吧，下次见，记得想我呀', Math.max(2200, dur + 600));

  if (hasPose('heart')) showPose('heart', { cls: 'pos-sway' });

  // 先点头告别，再淡出、缩成一颗光点
  setTimeout(() => document.body.classList.add('farewell'), 780);
  setTimeout(() => document.body.classList.add('farewell-dot'), Math.max(1250, dur - 380));

  const done = () => {
    if (window.petAPI && window.petAPI.farewellDone) window.petAPI.farewellDone();
  };
  setTimeout(done, Math.max(3000, dur + 500));
  // 兜底：最多 4.6 秒一定关，别卡住不退
  setTimeout(done, Math.max(4600, dur + 900));
}

/* ---------- 好感度 / 羁绊 ---------- */

const BOND_TITLES = ['刚认识', '有点眼熟', '说得上话', '朋友', '好朋友', '很要好', '贴心', '很亲近', '离不开', '羁绊'];
const BOND_UNLOCK = ['heart', 'dance', 'sing', 'listen', 'shy', 'book', 'salute', 'pat'];
const POSE_NAMES = {
  heart: '比心',
  dance: '跳舞',
  sing: '抱吉他唱歌',
  listen: '戴耳机听歌',
  shy: '捂脸害羞',
  book: '抱书陪学',
  salute: '立正',
  pat: '摸摸头'
};

let bond = {
  exp: 0,
  level: 1,
  pats: 0,
  pokes: 0,
  chats: 0,
  feeds: 0,
  listens: 0,
  day: '',
  unlocked: []
};
let bondSaveTimer = null;
let bondLevelLock = false;

function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

function bondNeed(level) {
  return 28 + (level - 1) * 22;
}

function bondTitle(level) {
  return BOND_TITLES[Math.min(BOND_TITLES.length - 1, Math.max(0, level - 1))];
}

function applyBond(data) {
  if (!data || typeof data !== 'object') return;
  bond.exp = Math.max(0, Number(data.exp) || 0);
  bond.level = Math.max(1, Math.min(10, Number(data.level) || 1));
  bond.pats = Math.max(0, Number(data.pats) || 0);
  bond.pokes = Math.max(0, Number(data.pokes) || 0);
  bond.chats = Math.max(0, Number(data.chats) || 0);
  bond.feeds = Math.max(0, Number(data.feeds) || 0);
  bond.listens = Math.max(0, Number(data.listens) || 0);
  bond.day = String(data.day || '');
  bond.unlocked = Array.isArray(data.unlocked) ? data.unlocked.slice(0, 20) : [];
  resetDayIfNeeded();
}

function resetDayIfNeeded() {  const today = todayKey();
  if (bond.day !== today) {
    bond.day = today;
    bond.pats = 0;
    bond.pokes = 0;
    bond.chats = 0;
    bond.feeds = 0;
    bond.listens = 0;
  }
}

function saveBondSoon() {
  clearTimeout(bondSaveTimer);
  bondSaveTimer = setTimeout(() => {
    if (window.petAPI && window.petAPI.saveBond) window.petAPI.saveBond(bond);
  }, 800);
}

/* ---------- 创造者 / 朋友 双模式 ---------- */

function applyModeData(data) {
  if (!data) return;
  if (data.mode === 'creator' || data.mode === 'friend') MODE = data.mode;
  if (data.creatorAlias) CREATOR_ALIAS = data.creatorAlias;
  if (typeof data.friendNickname === 'string') FRIEND_NICKNAME = data.friendNickname;
  if (data.settings && typeof data.settings === 'object') {
    if (typeof data.settings.volume === 'number') masterVolume = data.settings.volume;
    if (typeof data.settings.rate === 'number') speechRate = data.settings.rate;
    if (typeof data.settings.quiet === 'string' && data.settings.quiet !== quietMode)
      setQuiet(data.settings.quiet);
  }
  if (MODE === 'creator') {
    // 创造者：满级 ∞，全部解锁，不参与养成
    bond.level = 10;
    bond.exp = -1;
    bond.unlocked = BOND_UNLOCK.slice();
    bond.pats = bond.pats || 0;
    document.body.classList.add('creator-mode');
    if (!modeGreeted) {
      modeGreeted = true;
      setTimeout(() => {
        if (MODE === 'creator' && !sleeping) say('你回来啦，我的' + CREATOR_ALIAS, 3000);
      }, 4500);
    }
  } else {
    document.body.classList.remove('creator-mode');
    if (!data.bond) {
      // 新朋友第一次来：从 0 开始
      bond.exp = 0;
      bond.level = 1;
      bond.pats = 0;
      bond.pokes = 0;
      bond.chats = 0;
      bond.feeds = 0;
      bond.listens = 0;
      bond.unlocked = [];
    }
  }
}

function addBond(n) {
  if (!n) return;
  resetDayIfNeeded();
  if (MODE === 'creator') {
    saveBondSoon();
    return;
  }
  bond.exp += n;
  let guard = 0;
  while (bond.level < 10 && bond.exp >= bondNeed(bond.level) && guard < 10) {
    bond.exp -= bondNeed(bond.level);
    bond.level += 1;
    guard += 1;
    onBondLevelUp();
  }
  if (bond.level >= 10) bond.exp = Math.min(bond.exp, bondNeed(10) - 1);
  saveBondSoon();
}

function onBondLevelUp() {
  if (bondLevelLock) return;
  bondLevelLock = true;
  burst();
  if (hasPose('heart') && !sleeping) {
    showPose('heart', { cls: 'pos-bounce' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 2400);
  }
  say('我们更亲近了一点呢', 2600);
  // 只要有一套衣服带着这个姿势，就算能解锁（夜里穿睡衣时也能正常解锁）
  const anyPose = (k) => Object.keys(poseMap).some((id) => poseMap[id] && poseMap[id][k]);
  const pool = BOND_UNLOCK.filter((k) => anyPose(k) && !bond.unlocked.includes(k));
  if (pool.length) {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    bond.unlocked.push(pick);
    setTimeout(() => {
      say('解锁了新的小动作：' + (POSE_NAMES[pick] || pick), 2800);
    }, 3200);
  }
  setTimeout(() => {
    bondLevelLock = false;
  }, 4200);
}

function bondReport() {
  resetDayIfNeeded();
  touch();
  if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-sway' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 2800);
  }
  if (MODE === 'creator') {
    const list = [
      '对你永远是满级 ∞ 呀，哦哦~',
      '衣服、动作、语音都给你开着，随便点',
      '今天摸头 ' + bond.pats + ' 次，聊天 ' + bond.chats + ' 句，投喂 ' + bond.feeds + ' 次'
    ];
    list.forEach((t, i) => setTimeout(() => say(t, 2800), i * 2300));
    return;
  }
  const need = bondNeed(bond.level);
  const left = Math.max(0, need - bond.exp);
  const list = [
    '现在是 ' + bond.level + ' 级，' + bondTitle(bond.level),
    '再攒 ' + left + ' 点就能升级啦',
    '今天摸头 ' + bond.pats + ' 次，聊天 ' + bond.chats + ' 句，投喂 ' + bond.feeds + ' 次'
  ];
  list.forEach((t, i) => setTimeout(() => say(t, 2800), i * 2300));
}

/* ---------- 今天怎么样：汇报陪伴数据 ---------- */

const dayStartAt = Date.now();

function moodWord() {
  if (emotion === 'lonely') return '有点想你';
  if (emotion === 'sad') return '有点低气压';
  if (emotion === 'pout') return '在生闷气';
  if (sleeping) return '困得不行';
  if (listening) return '在听歌';
  if (singing) return '在唱歌';
  if (dancing) return '在跳舞';
  return '心情挺好的';
}

function dayReport() {
  resetDayIfNeeded();
  touch();
  const mins = Math.max(1, Math.round((Date.now() - dayStartAt) / 60000));
  const list = [
    '今天陪你 ' + (mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分钟' : mins + ' 分钟') + '了',
    '摸头 ' + bond.pats + ' 次，戳我 ' + bond.pokes + ' 次，聊天 ' + bond.chats + ' 句',
    '我现在' + moodWord() + '，好感 ' + bond.level + ' 级'
  ];
  list.forEach((t, i) => setTimeout(() => say(t, 2800), i * 2350));
}

/* ---------- 投喂 ---------- */

let audioCtx = null;

// 没有现成的咀嚼音，用一小段滤波噪声合成三下“咔嚓”的吃东西声
function playNom() {
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    audioCtx = audioCtx || new Ctor();
    const ac = audioCtx;
    if (ac.state === 'suspended') ac.resume();
    for (let i = 0; i < 3; i += 1) {
      const len = Math.round(ac.sampleRate * 0.16);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let j = 0; j < len; j += 1) {
        const env = Math.sin((Math.PI * j) / len);
        d[j] = (Math.random() * 2 - 1) * env * 0.5;
      }
      const src = ac.createBufferSource();
      src.buffer = buf;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 850 + i * 120;
      const g = ac.createGain();
      g.gain.value = 0.16;
      src.connect(lp);
      lp.connect(g);
      g.connect(ac.destination);
      src.start(ac.currentTime + i * 0.27);
    }
  } catch (err) {
    /* 忽略 */
  }
}

async function feed(kind) {
  touch();
  if (sleeping) wake(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  resetDayIfNeeded();
  bond.feeds += 1;
  addBond(9);
  playNom();
  const happy = motions.filter((m) => m.mood === 'happy');
  if (happy.length) {
    playMotion(happy[Math.floor(Math.random() * happy.length)].id);
  } else if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-bounce' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 1800);
  }
  burst();
  setTimeout(() => {
    say(kind === 'milktea' ? '奶茶！鹅鹅~谢谢' : '鹅鹅~谢谢', 2600);
  }, 700);
}

/* ---------- 介绍自己 ---------- */

const INTRO_TEXT =
  '我是霏霏，住在你电脑右下角。我会换衣服，会撒娇，也会听歌跳舞。你摸摸我的头，我会害羞。你学习的时候，我就在旁边陪着你。哦哦，鹅鹅，我们做个好朋友吧。';
let introBusy = false;

async function introSelf() {
  if (introBusy) return;
  introBusy = true;
  touch();
  if (sleeping) {
    await wakeFromNight(true);
    await delay(400);
  }
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  if (hasPose('heart')) await showPose('heart', { cls: 'pos-sway' });

  const a = loadSfx('intro-line');
  const dur = Math.max(6000, Math.round(((a && isFinite(a.duration) ? a.duration : 17) || 17) * 1000));
  playSfx('intro-line', 0.92);
  const segs = splitText(INTRO_TEXT, 22);
  const per = Math.max(1600, Math.round(dur / segs.length));
  segs.forEach((seg, i) => {
    setTimeout(() => {
      bubbleTextEl.textContent = seg;
      anchorBubble();
      bubbleEl.classList.add('show');
      clearTimeout(bubbleTimer);
    }, i * per);
  });
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleEl.classList.remove('show'), dur + 700);
  setTimeout(() => {
    if (poseKindNow === 'heart') hidePose();
    introBusy = false;
  }, dur + 500);
}

/* ---------- 夜晚：打哈欠 → 渐隐换睡衣 → 犯困 → 熟睡 ---------- */

let nightOn = false;
let nightStage = 'off'; // off / drowsy / asleep
let nightToken = 0;
let nightPrevIndex = 0;
let nightStartAt = 0;
let nightHalfCount = 0;
let nightAuto = false;
let drawingPaused = false;
let nightZzzTimer = null;
let nightSleepTimer = null;
let nightNodTimer = null;
let nightHugTimer = null;
let nightTickTimer = null;
let nightCooldownUntil = 0;

function nightIndexNow() {
  return outfits.findIndex((o) => o.id === 'night');
}

function nightReady() {
  const at = nightIndexNow();
  return at >= 0 && outfits[at] && outfits[at].frames && outfits[at].frames.length > 0;
}

function nightFrames() {
  const at = nightIndexNow();
  return at >= 0 ? outfits[at].frames : [];
}

function eachNightLayer(fn) {
  layers.forEach((el) => fn(el));
}

function clearNightAnim() {
  eachNightLayer((el) => el.classList.remove('dozing', 'deep', 'nod', 'hugging'));
}

function applyNightAnim(deep) {
  eachNightLayer((el) => {
    el.classList.remove('nod', 'hugging');
    el.classList.add('dozing');
    el.classList.toggle('deep', !!deep);
  });
}

function pulseNight(cls, hold) {
  eachNightLayer((el) => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  });
  setTimeout(() => eachNightLayer((el) => el.classList.remove(cls)), hold || 900);
}

function restartNightZzz() {
  clearInterval(nightZzzTimer);
  nightZzzTimer = null;
  if (!nightOn) return;
  // 熟睡时 Z 冒得更慢，省电也不烦人
  const period = nightStage === 'asleep' ? 3400 : 2500;
  nightZzzTimer = setInterval(() => {
    if (!nightOn || drawingPaused) return;
    spawnZ();
  }, period);
}

function scheduleNightDoze() {
  clearTimeout(nightSleepTimer);
  nightSleepTimer = setTimeout(async () => {
    if (!nightOn || nightStage !== 'drowsy') return;
    nightStage = 'asleep';
    const frames = nightFrames();
    if (frames.length > 1) {
      frameIndex = 1;
      await showFrame(frames[1], true);
    }
    applyNightAnim(true);
    restartNightZzz();
  }, 70000 + Math.random() * 30000);
}

function startNightIdle() {
  stopNightIdle();
  const nodLoop = () => {
    nightNodTimer = setTimeout(() => {
      if (nightOn && !drawingPaused) pulseNight('nod', 1200);
      nodLoop();
    }, 5200 + Math.random() * 4800);
  };
  nodLoop();
  const hugLoop = () => {
    nightHugTimer = setTimeout(() => {
      if (nightOn && !drawingPaused) pulseNight('hugging', 1000);
      hugLoop();
    }, 11000 + Math.random() * 8000);
  };
  hugLoop();
  restartNightZzz();
}

function stopNightIdle() {
  clearTimeout(nightNodTimer);
  clearTimeout(nightHugTimer);
  clearTimeout(nightSleepTimer);
  clearInterval(nightZzzTimer);
  nightNodTimer = null;
  nightHugTimer = null;
  nightSleepTimer = null;
  nightZzzTimer = null;
}

async function enterNight(opts) {
  const o = opts || {};
  if (nightOn || !nightReady()) return false;
  if (o.auto && Date.now() < nightCooldownUntil) return false;
  const token = ++nightToken;
  nightOn = true;
  nightStage = 'drowsy';
  nightAuto = !!o.auto;
  nightHalfCount = 0;
  nightStartAt = Date.now();
  sleeping = true;
  touch();

  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  hideBubble();
  clearInterval(dreamTimer);
  dreamTimer = null;
  if (dreamEl) dreamEl.innerHTML = '';

  // 先打个哈欠揉揉眼，别一下子换成睡衣
  if (hasPose('yawn')) {
    await showPose('yawn', { cls: 'yawning' });
    playSfx('yawn', 0.72);
    await delay(1250);
    if (token !== nightToken) return false;
    hidePose(true);
  }
  await delay(120);
  if (token !== nightToken) return false;

  document.body.classList.add('night-fade');
  await delay(430);
  if (token !== nightToken) return false;

  nightPrevIndex = currentIndex;
  currentIndex = Math.max(0, nightIndexNow());
  frameIndex = 0;
  paint(true);
  clearNightAnim();
  applyNightAnim(false);
  document.body.classList.add('night-mode');
  await delay(60);
  document.body.classList.remove('night-fade');

  startNightIdle();
  scheduleNightDoze();
  say(o.auto ? '好困呀，记得今天也要早点睡觉' : sleepLine, 2600);
  return true;
}

async function nightTouchReact() {
  if (!nightOn) return false;
  touch();
  nightHalfCount += 1;
  pulseNight('hugging', 950);
  if (nightHalfCount >= 3) {
    await wakeFromNight(false);
    return true;
  }
  if (nightHalfCount === 1) {
    say('哦哦？', 1900);
  } else {
    say('再睡五分钟…', 2400);
  }
  // 被戳两下就困得更深了
  if (nightStage === 'drowsy') {
    nightStage = 'asleep';
    const frames = nightFrames();
    if (frames.length > 1) {
      frameIndex = 1;
      await showFrame(frames[1], true);
    }
    applyNightAnim(true);
    restartNightZzz();
    clearTimeout(nightSleepTimer);
  }
  return true;
}

async function wakeFromNight(quiet) {
  if (!nightOn) return;
  const token = ++nightToken;
  nightOn = false;
  nightStage = 'off';
  sleeping = false;
  nightHalfCount = 0;
  // 手动叫醒后给她留一段清醒时间，别刚醒又被自动哄睡
  nightCooldownUntil = Date.now() + 10 * 60 * 1000;
  stopNightIdle();
  if (dreamEl) dreamEl.innerHTML = '';

  document.body.classList.add('night-fade');
  await delay(quiet ? 230 : 420);
  if (token !== nightToken) return;

  clearNightAnim();
  document.body.classList.remove('night-mode');
  currentIndex = Math.max(0, Math.min(outfits.length - 1, nightPrevIndex));
  if (currentOutfit() && currentOutfit().id === 'night') {
    const other = outfits.findIndex((o) => o.id !== 'night');
    currentIndex = other < 0 ? 0 : other;
  }
  frameIndex = 0;
  paint(true);
  document.body.classList.remove('night-fade');
  scheduleAuto();

  if (!quiet) {
    lastInteract = Date.now();
    burst();
    playSfx('wake', 0.6);
    const h = new Date().getHours();
    say(h >= 5 && h < 11 ? '早安呀，今天也要好好的' : '我醒啦~', 2400);
  }
}

function tickNight() {
  if (drawingPaused) return;
  const h = new Date().getHours();
  const idleOk = !state.dragging && !listening && !singing && !dancing && !poseVisible();
  if (!nightOn) {
    if ((h >= 23 || h < 5) && idleOk && emotion === 'idle' && Date.now() >= nightCooldownUntil) {
      enterNight({ auto: true });
    }
    return;
  }
  // 睡够一段时间后，天亮了就自己醒
  if (h >= 7 && h < 22 && Date.now() - nightStartAt > 20 * 60 * 1000) {
    wakeFromNight(false);
  }
}

function startNightLoop() {
  clearInterval(nightTickTimer);
  nightTickTimer = setInterval(tickNight, 20000);
}

/* ---------- 下班 / 放学倒计时 ---------- */

let countdownAt = '';
let countdownDoneKey = '';
let countdownTimer = null;

function setCountdown(time) {
  countdownAt = typeof time === 'string' ? time : '';
  countdownDoneKey = '';
  if (window.petAPI && window.petAPI.saveCountdown) window.petAPI.saveCountdown(countdownAt);
  if (countdownAt) say('好，' + countdownAt + ' 一到我就喊你', 2200);
}

function countdownInfo() {
  if (!countdownAt) return null;
  const parts = String(countdownAt).split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!isFinite(h) || !isFinite(m)) return null;
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
  return { target, left: target.getTime() - now.getTime() };
}

async function cheerDone() {
  touch();
  resetDayIfNeeded();
  addBond(3);
  if (nightOn) await wakeFromNight(true);
  stopSing(true);
  stopListening(true);
  stopDance(true);
  clearEmotion(true);
  await chatAct('dance', { cls: 'pos-bounce', line: '放学啦，我们走吧', hold: 6200 });
  setTimeout(() => {
    if (poseKindNow === 'dance') hidePose();
  }, 6200);
}

function countdownReport() {
  touch();
  const info = countdownInfo();
  if (!info) {
    say('你还没设倒计时呀，右键菜单里挑个时间', 3200);
    return;
  }
  if (info.left <= 0) {
    say('今天已经到点啦，我们走', 2600);
    return;
  }
  const mins = Math.max(1, Math.round(info.left / 60000));
  const left = mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分钟' : mins + ' 分钟';
  say('还有 ' + left + '，' + countdownAt + ' 一到我就喊你', 3600);
}

function tickCountdown() {
  if (paused) return;
  const info = countdownInfo();
  if (!info) return;
  if (info.left > 0) {
    if (countdownDoneKey && countdownDoneKey !== todayKey()) countdownDoneKey = '';
    return;
  }
  const key = todayKey();
  if (countdownDoneKey === key) return;
  countdownDoneKey = key;
  cheerDone();
}

/* ---------- 节日 / 特定日期祝福 ---------- */

const FESTIVALS = {
  '01-01': '元旦',
  '02-14': '情人节',
  '03-08': '女生节',
  '05-01': '劳动节',
  '06-01': '儿童节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '12-24': '平安夜',
  '12-25': '圣诞节',
  '12-31': '跨年夜'
};

function festivalKey() {
  const d = new Date();
  return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

async function tickFestival() {
  if (paused) return;
  const key = festivalKey();
  const name = FESTIVALS[key];
  if (!name) return;
  const mark = 'festival-' + new Date().getFullYear() + '-' + key;
  try {
    if (localStorage.getItem(mark)) return;
    localStorage.setItem(mark, '1');
  } catch (err) {
    return;
  }
  if (nightOn) await wakeFromNight(true);
  if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-bounce' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 3600);
  }
  burst();
  say('今天是' + name + '！', 1800);
  setTimeout(() => say('节日快乐呀，今天也要开心', 4200), 1700);
}

/* ---------- 鼠标靠近会看、会眨眼；离远了发会儿呆 ---------- */

let lastNearReact = 0;
let farSince = Date.now();

function onCursorNear(dx, dy) {
  if (paused) return;
  const dist = Math.hypot(dx, dy);
  const near = dist < 150 && dy < 60;
  const canLook = !poseBusy() && !nightOn;
  if (near && canLook) {
    farSince = Date.now();
    document.body.classList.add('watching');
    const tilt = Math.max(-2.6, Math.min(2.6, dx / 45));
    document.body.style.setProperty('--look-tilt', tilt.toFixed(2) + 'deg');
    if (Date.now() - lastNearReact > 9000) {
      lastNearReact = Date.now();
      doBlink();
    }
  } else {
    if (document.body.classList.contains('watching')) {
      document.body.classList.remove('watching');
      document.body.style.setProperty('--look-tilt', '0deg');
    }
    if (Date.now() - farSince > 22000 && canLook && !document.body.classList.contains('pose-solo')) {
      farSince = Date.now();
      if (Math.random() < 0.35) microExpression('daze', 'dazing', 2600);
    }
  }
}

/* ---------- 老板键：暂停动画 + 静音 ---------- */

function setPaused(flag) {
  paused = !!flag;
  drawingPaused = paused;
  document.body.classList.toggle('paused', paused);
  if (paused) hideBubble();
}

countdownTimer = setInterval(tickCountdown, 20000);
setInterval(tickFestival, 60000);
setTimeout(tickFestival, 4000);

// 夏天白天偶尔自己换上夏装，一天最多一次
let summerAutoDay = '';
setInterval(() => {
  const now = new Date();
  const h = now.getHours();
  if (h < 10 || h > 17) return;
  const today = now.toDateString();
  if (summerAutoDay === today) return;
  if (paused || nightOn || sleeping || listening || singing || dancing || poseVisible() || state.dragging) return;
  const cur = currentOutfit();
  if (!cur || cur.group === 'summer') return;
  if (Math.random() > 0.3) return;
  const list = outfits.filter((o) => o.group === 'summer');
  if (!list.length) return;
  summerAutoDay = today;
  const pick = list[Math.floor(Math.random() * list.length)];
  setOutfitById(pick.id);
  if (window.petAPI) window.petAPI.saveOutfit(pick.id);
}, 600000);

// 待机时偶尔轻轻哼两声（合成音，音量很低，安静模式不响）
let humCtx = null;
let humAt = 0;

function humOnce() {
  if (voiceBlocked() || paused || nightOn || sleeping || listening || singing || dancing || lowPower) return;
  if (Date.now() - humAt < 4 * 60 * 1000) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!humCtx) humCtx = new Ctx();
  humAt = Date.now();
  const t = humCtx.currentTime;
  [392, 349].forEach((f, i) => {
    const osc = humCtx.createOscillator();
    const gain = humCtx.createGain();
    const start = t + i * 0.55;
    osc.type = 'sine';
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.03, start + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.05);
    osc.connect(gain);
    gain.connect(humCtx.destination);
    osc.start(start);
    osc.stop(start + 1.15);
  });
}

setInterval(() => {
  if (Math.random() < 0.16) humOnce();
}, 120000);

// 穿夏日装时，待机偶尔轻声说一句海边的话（45 秒冷却，不打断正在做的事）
setInterval(() => {
  const cur = currentOutfit();
  if (!cur || cur.group !== 'summer') return;
  if (paused || nightOn || sleeping || listening || singing || dancing || poseVisible()) return;
  if (document.body.classList.contains('hiding')) return;
  if (Math.random() > 0.18) return;
  summerLine(false);
}, 60000);

scheduleIdleFidget();
scheduleMonologue();
scheduleBlink();
scheduleMicro();
startEmotionLoop();
startNightLoop();
requestAnimationFrame(loop);

/* ---------- 番茄钟 / 小玩意儿 ---------- */

let pomodoroTimer = null;
let pomodoroEnd = 0;

function startPomodoro(min) {
  clearTimeout(pomodoroTimer);
  pomodoroEnd = Date.now() + min * 60000;
  const line = min + ' 分钟，我抱着书陪你，别偷偷玩手机哦';
  if (hasPose('book')) chatAct('book', { cls: 'holding', sfx: 'book', line, hold: 3200 });
  else say(line, 3200);
  addBond(2);
  pomodoroTimer = setTimeout(finishPomodoro, min * 60000);
}

function finishPomodoro() {
  pomodoroEnd = 0;
  pomodoroTimer = null;
  addBond(6);
  burst();
  if (hasPose('heart')) {
    showPose('heart', { cls: 'pos-bounce' });
    setTimeout(() => {
      if (poseKindNow === 'heart') hidePose();
    }, 2600);
  }
  playSfx('cheer', 0.9);
  say('时间到啦，起来动一动，喝口水吧', 3200);
}

function replayLine() {
  if (!lastChatText) {
    say('你还没跟我说什么呢，我先复读一句「哦哦」', 2200);
    return;
  }
  say('复读：' + lastChatText, 2400);
}

/* 猜拳：三局两胜，点头部=石头，点身体=剪刀，点脚=布 */
let guessGame = null;
const GUESS_BY_ZONE = { head: '石头', body: '剪刀', feet: '布' };

function playGuess() {
  if (guessGame) {
    guessGame = null;
    say('好吧，这次不猜了', 1600);
    return;
  }
  guessGame = { me: 0, you: 0, round: 1, until: Date.now() + 25000 };
  burst();
  say('猜拳！三局两胜。点头部=石头，点身体=剪刀，点脚=布', 5200);
  setTimeout(() => {
    if (guessGame && Date.now() >= guessGame.until) {
      guessGame = null;
      say('你不点，那这局算我赢啦', 2000);
    }
  }, 25500);
}

function guessZone(zone) {
  if (!guessGame) return false;
  if (Date.now() > guessGame.until) {
    guessGame = null;
    return false;
  }
  const yourPick = GUESS_BY_ZONE[zone];
  if (!yourPick) return false;
  const mine = ['石头', '剪刀', '布'][Math.floor(Math.random() * 3)];
  const beats = { 石头: '剪刀', 剪刀: '布', 布: '石头' };
  let line;
  if (mine === yourPick) {
    line = '都出' + mine + '，平局';
  } else if (beats[mine] === yourPick) {
    guessGame.me += 1;
    line = '我出' + mine + '，你出' + yourPick + '，这局我赢';
  } else {
    guessGame.you += 1;
    line = '我出' + mine + '，你出' + yourPick + '，这局你赢';
  }
  playSfx('04', 0.5);
  burst();
  const score = guessGame.me + ':' + guessGame.you;
  if (guessGame.me >= 2 || guessGame.you >= 2) {
    finishGuess(score);
    return true;
  }
  guessGame.round += 1;
  say(line + '（' + score + '）继续，点头/身/脚出拳', 3000);
  return true;
}

function finishGuess(score) {
  const me = guessGame.me;
  const you = guessGame.you;
  guessGame = null;
  if (me > you) {
    addBond(8);
    burst();
    playSfx('cheer', 0.8);
    animateCurrentFrame('bounce', 1200);
    say('我赢啦！' + score + '，记得给我小鱼干', 3200);
  } else {
    fxShow('anger', 1800);
    animateCurrentFrame('sway', 1200);
    say('哼，' + score + '，你耍赖', 2800);
  }
}

const FOOD_LIST = [
  '今天吃番茄鸡蛋面吧，热乎乎的',
  '吃个牛肉面，加个蛋',
  '要不吃炒饭，快又香',
  '吃点饺子吧，蘸醋',
  '今天来碗粥，配个小菜',
  '吃个汉堡，偶尔放纵一下',
  '麻辣烫，微辣就好',
  '吃饭团，边吃边看书'
];

function pickFood() {
  say(FOOD_LIST[Math.floor(Math.random() * FOOD_LIST.length)], 2600);
}

function runTool(name) {
  if (name === 'pomodoro25') return startPomodoro(25);
  if (name === 'pomodoro45') return startPomodoro(45);
  if (name === 'pomodoroStop') {
    clearTimeout(pomodoroTimer);
    pomodoroTimer = null;
    pomodoroEnd = 0;
    say('番茄钟先停啦，休息一下', 2200);
    return;
  }
  if (name === 'replay') return replayLine();
  if (name === 'guess') return playGuess();
  if (name === 'food') return pickFood();
  if (name === 'wave') return startWaves();
  if (name === 'waveStop') return stopWaves();
}

/* ---------- 听海浪：程序生成的白噪音，不占素材 ---------- */
let waveCtx = null;
let waveGain = null;
let waveNodes = [];

function startWaves() {
  if (waveCtx) {
    say('海浪已经开着啦', 1600);
    return;
  }
  if (voiceBlocked()) {
    say('现在是安静模式，先开声音才能听海浪哦', 2600);
    return;
  }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) {
    say('这台电脑放不出海浪声', 2200);
    return;
  }
  waveCtx = new Ctx();
  const seconds = 4;
  const buf = waveCtx.createBuffer(1, waveCtx.sampleRate * seconds, waveCtx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2;
  }
  const src = waveCtx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const filter = waveCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 720;
  waveGain = waveCtx.createGain();
  waveGain.gain.value = 0.001;
  src.connect(filter);
  filter.connect(waveGain);
  waveGain.connect(waveCtx.destination);
  src.start();
  waveGain.gain.linearRampToValueAtTime(0.12, waveCtx.currentTime + 2.2);

  // 慢慢起伏，像潮水来回
  const lfo = waveCtx.createOscillator();
  const lfoGain = waveCtx.createGain();
  lfo.frequency.value = 0.09;
  lfoGain.gain.value = 0.05;
  lfo.connect(lfoGain);
  lfoGain.connect(waveGain.gain);
  lfo.start();
  waveNodes = [src, lfo];
  say('听，海浪的声音～', 2400);
}

function stopWaves(silent) {
  if (!waveCtx) {
    if (!silent) say('海浪已经停啦', 1400);
    return;
  }
  try {
    waveGain.gain.cancelScheduledValues(waveCtx.currentTime);
    waveGain.gain.linearRampToValueAtTime(0.0001, waveCtx.currentTime + 0.6);
  } catch (err) {
    /* ignore */
  }
  const ctx = waveCtx;
  setTimeout(() => {
    waveNodes.forEach((n) => {
      try {
        n.stop();
      } catch (err) {
        /* ignore */
      }
    });
    waveNodes = [];
    try {
      ctx.close();
    } catch (err) {
      /* ignore */
    }
  }, 700);
  waveCtx = null;
  waveGain = null;
  say('海浪先停啦', 1600);
}


