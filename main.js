'use strict';

const { app, BrowserWindow, ipcMain, screen, Menu, Notification, globalShortcut, Tray, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// 唱歌的声音要在点一下之后能直接放出来
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const WIN_W = 200;
const WIN_H = 392;

const OUTFIT_DIR = path.join(__dirname, 'assets', 'outfits');
const OUTFITS_FILE = path.join(OUTFIT_DIR, 'outfits.json');
const MOTION_DIR = path.join(__dirname, 'assets', 'motions');
const MOTIONS_FILE = path.join(MOTION_DIR, 'motions.json');
const STATE_FILE = path.join(__dirname, 'pet-state.json');
const FRIEND_STATE_FILE = path.join(__dirname, 'friend-state.json');
const CONFIG_FILE = path.join(__dirname, 'config.json');

const DEFAULT_CONFIG = {
  mode: 'creator',
  creator: { code: '17202721', alias: '创造者', welcomed: false },
  friend: { nickname: '', activatedAt: '', code: '', welcomed: false },
  welcomeHidden: false,
  identityReady: false,
  reminderMinutes: 45,
  volume: 0.7,
  rate: 1,
  quiet: 'off',
  countdown: '',
  aliases: ['周周', '李李'],
  friends: []
};

let APP_VERSION = '1.2.0';
try {
  APP_VERSION = require('./package.json').version || APP_VERSION;
} catch (err) {
  /* 版本号读不到就用默认 */
}

let config = null;
let savedBond = null;
let countdownAt = '';

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      config = Object.assign({}, DEFAULT_CONFIG, raw);
      config.creator = Object.assign({}, DEFAULT_CONFIG.creator, raw.creator || {});
      config.friend = Object.assign({}, DEFAULT_CONFIG.friend, raw.friend || {});
      if (!Array.isArray(config.friends)) config.friends = [];
      if (!Array.isArray(config.aliases)) config.aliases = DEFAULT_CONFIG.aliases.slice();
    } else {
      config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
    }
  } catch (err) {
    config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }
  if (config.mode !== 'friend') config.mode = 'creator';
  return config;
}

function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
  } catch (err) {
    /* 写不了就算了，不影响运行 */
  }
}

function stateFile() {
  return config && config.mode === 'friend' ? FRIEND_STATE_FILE : STATE_FILE;
}

let win = null;
let followMode = false;
let pinned = true;
let reminderMinutes = 45;
let reminderTimer = null;
let dragging = false;
let dragOffset = { x: 0, y: 0 };
let dragSamples = [];
let fling = null;
const toy = { active: false, until: 0, lastX: 0, lastY: 0, stillSince: 0, caughtAt: 0, resting: false };
let passive = null;
let tickTimer = null;
let chatOpen = false;
let tray = null;
let bossHidden = false;
let bossMuted = false;
const BOSS_ACCEL = 'CommandOrControl+Shift+H';

let outfits = [];
let motions = [];
let currentId = null;

const REMINDERS = [
  '该喝水啦，一口气喝半杯。',
  '站起来伸个懒腰，腰会谢谢你。',
  '眼睛累了，看看六米外的东西，二十秒就行。',
  '坐得有点久了，走两步活动一下。',
  '深呼吸三次，慢慢吐气。'
];

const DEFAULT_OUTFITS = {
  autoActionSeconds: 14,
  outfits: [{ id: 'bunny', name: '兔耳棉服', frames: ['bunny/1.webp'] }]
};

function ensureOutfitFile() {
  if (!fs.existsSync(OUTFIT_DIR)) fs.mkdirSync(OUTFIT_DIR, { recursive: true });
  if (!fs.existsSync(OUTFITS_FILE)) {
    fs.writeFileSync(OUTFITS_FILE, JSON.stringify(DEFAULT_OUTFITS, null, 2), 'utf8');
  }
}

function readOutfitFile() {
  try {
    return JSON.parse(fs.readFileSync(OUTFITS_FILE, 'utf8'));
  } catch (err) {
    return DEFAULT_OUTFITS;
  }
}

function loadOutfits() {
  const data = readOutfitFile();
  const list = [];
  for (const item of data.outfits || []) {
    if (!item || !item.id) continue;
    const frames = (item.frames || []).filter((f) => {
      if (!f) return false;
      return fs.existsSync(path.join(OUTFIT_DIR, f));
    });
    if (!frames.length) continue;
    list.push({ id: item.id, name: item.name || item.id, frames, hidden: !!item.hidden, group: item.group || '' });
  }
  outfits = list;
  return list;
}

function loadStateAll() {
  try {
    const data = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (data && typeof data === 'object') {
      if (data.bond && typeof data.bond === 'object') savedBond = data.bond;
      if (typeof data.countdown === 'string') countdownAt = data.countdown;
      return data && data.outfit;
    }
  } catch (err) {
    /* 首次运行没有存档 */
  }
  return null;
}

function loadState() {
  return loadStateAll();
}

function saveState() {
  try {
    fs.writeFileSync(
      stateFile(),
      JSON.stringify({ outfit: currentId, bond: savedBond, countdown: countdownAt }, null, 2),
      'utf8'
    );
  } catch (err) {
    /* 存不了就算了，不影响使用 */
  }
}

function outfitPayload() {
  const index = Math.max(0, outfits.findIndex((o) => o.id === currentId));
  return {
    outfits,
    index,
    motions,
    zones: motionConfig.zones || {},
    shyMotion: motionConfig.shy || 'shy',
    singMotion: motionConfig.sing || 'sing',
    poses: motionConfig.poses || {},
    expPrefix: motionConfig.expPrefix || {},
    emotion: motionConfig.emotion || {},
    cushion: motionConfig.cushion || '',
    songs: motionConfig.songs || [],
    lines: motionConfig.lines || [],
    sleepLine: motionConfig.sleepLine || '晚安，我先睡啦',
    loveLine: motionConfig.loveLine || '爱你呀',
    bond: savedBond,
    countdown: countdownAt,
    mode: config.mode,
    welcomePending:
      !config.welcomeHidden &&
      !(config.mode === 'friend' ? config.friend.welcomed : config.creator.welcomed),
    creatorAlias: config.creator.alias || '创造者',
    friendNickname: config.friend.nickname || '',
    settings: {
      volume: config.volume,
      rate: config.rate,
      quiet: config.quiet,
      reminderMinutes: config.reminderMinutes
    },
    autoSeconds: Math.max(4, Number(readOutfitFile().autoActionSeconds) || 14)
  };
}

let motionConfig = {};

function loadMotions() {
  const list = [];
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(MOTIONS_FILE, 'utf8'));
  } catch (err) {
    data = null;
  }
  motionConfig = data || {};
  // 表情按服装分目录放（expPrefix），这里不做存在性过滤：
  // 哪套衣服有图由渲染层判断，缺图就原地动，不会串到别的衣服上。
  for (const item of (data && data.items) || []) {
    if (!item || !item.id) continue;
    list.push({
      id: item.id,
      name: item.name || item.id,
      anim: item.anim || 'bounce',
      mood: item.mood || 'funny',
      sfx: item.sfx || ''
    });
  }
  motions = list;
  return list;
}

function pushOutfits() {
  send('outfits', outfitPayload());
}

function setPassive(value) {
  if (!win || passive === value) return;
  // 输入条打开的时候不能穿透，否则点不进输入框
  if (chatOpen && value) return;
  passive = value;
  if (value) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
}

// 打开 / 关闭对话输入条
function setChatOpen(open) {
  chatOpen = !!open;
  if (!win) return;
  if (chatOpen) {
    passive = null;
    win.setIgnoreMouseEvents(false);
    win.focus();
    send('chat:open');
  } else {
    send('chat:close');
    passive = null;
    setPassive(true);
  }
}

// 老板键：一键静音 + 藏到托盘，再按一次恢复
function applyBoss(hide) {
  if (!win) return;
  bossHidden = !!hide;
  bossMuted = !!hide;
  if (hide) stopToy();
  if (bossHidden) {
    // 先让她蹲下、淡出去，再真正隐藏窗口
    send('boss', { hidden: true, muted: true });
    if (tray) tray.setToolTip('霏霏正在托盘里休息（Ctrl+Shift+H 叫回来）');
    setTimeout(() => {
      if (win && !win.isDestroyed() && bossHidden) win.hide();
    }, 470);
  } else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(pinned, 'screen-saver');
    send('boss', { hidden: false, muted: false });
    if (tray) tray.setToolTip('霏霏桌宠');
  }
}

function toggleBoss() {
  applyBoss(!bossHidden);
}

function buildTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, 'assets', 'ui', 'feifei.ico');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('霏霏桌宠');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示霏霏',
        click: () => applyBoss(false)
      },
      {
        label: '藏到托盘（静音）',
        click: () => applyBoss(true)
      },
      {
        label: '静音 / 取消静音',
        click: () => {
          bossMuted = !bossMuted;
          send('mute', bossMuted);
        }
      },
      { type: 'separator' },
      { label: '更多设置 / 使用说明…', click: () => { applyBoss(false); setTimeout(() => showMenu(), 200); } },
      { label: '关于 / 使用说明', click: () => showWelcome() },
      { label: '退出霏霏', click: () => farewellAndQuit() }
    ])
  );
  tray.on('double-click', () => applyBoss(!bossHidden));
  tray.on('click', () => {
    if (bossHidden) applyBoss(false);
  });
}

function createWindow(opts) {
  const opt = opts || {};
  const area = screen.getPrimaryDisplay().workArea;
  const saved = config.position;
  const hasSaved = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y);
  win = new BrowserWindow({
    show: !opt.hidden,
    width: WIN_W,
    height: WIN_H,
    x: hasSaved ? Math.round(saved.x) : area.x + area.width - WIN_W - 50,
    y: hasSaved ? Math.round(saved.y) : area.y + area.height - WIN_H - 10,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: '霏霏',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.on('did-finish-load', () => {
    send('config', { followMode, reminderMinutes, pinned, muted: bossMuted });
    pushOutfits();
    if (bossHidden) send('boss', { hidden: true, muted: true });
  });

  // 拖到屏幕边缘/拔副屏时，自动拉回可见范围，并且记住坐标
  let posTimer = null;
  win.on('moved', () => {
    clearTimeout(posTimer);
    posTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      clampToDisplay();
      savePos();
    }, 400);
  });

  win.on('close', (e) => {
    // 点 X 只藏到托盘，右键「退出霏霏」才真退出
    logMain('close event, quitting=' + quitting);
    if (!quitting) {
      e.preventDefault();
      applyBoss(true);
    }
  });

  win.on('closed', () => {
    win = null;
  });

  setPassive(false);
  clampToDisplay();
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/* ---------- 甩飞：松手后按惯性滑一段，撞边会弹 ---------- */

const FLING_MIN = Number(process.env.FEIFEI_FLING_MIN || 850);

function releaseVelocity(samples) {
  if (!samples || samples.length < 2) return null;
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (let i = samples.length - 1; i >= 0; i--) {
    if (last.t - samples[i].t > 120) break;
    first = samples[i];
  }
  const dt = last.t - first.t;
  if (dt < 16) return null;
  const vx = ((last.x - first.x) / dt) * 1000;
  const vy = ((last.y - first.y) / dt) * 1000;
  const speed = Math.hypot(vx, vy);
  if (speed < FLING_MIN) return null;
  // 太快的话收一收，免得一下飞到天边
  const cap = 3600;
  const k = speed > cap ? cap / speed : 1;
  return { vx: vx * k, vy: vy * k, speed };
}

function startFling(v) {
  if (!v || v.speed < FLING_MIN) return;
  const [x, y] = win.getPosition();
  fling = { x, y, vx: v.vx, vy: v.vy, last: Date.now(), bounces: 0, peak: v.speed, born: Date.now() };
  send('fling', { phase: 'start', speed: Math.round(v.speed) });
}

function stepFling() {
  const now = Date.now();
  const dt = Math.min(0.06, (now - fling.last) / 1000);
  fling.last = now;
  // 甩出去之后当自由落体，慢慢掉到任务栏上面
  fling.vy += 1600 * dt;
  let nx = fling.x + fling.vx * dt;
  let ny = fling.y + fling.vy * dt;
  const area = screen.getDisplayNearestPoint({ x: Math.round(fling.x), y: Math.round(fling.y) }).workArea;
  let bounced = 0;
  if (nx < area.x) {
    nx = area.x;
    fling.vx = Math.abs(fling.vx) * 0.2;
    bounced++;
  } else if (nx > area.x + area.width - WIN_W) {
    nx = area.x + area.width - WIN_W;
    fling.vx = -Math.abs(fling.vx) * 0.2;
    bounced++;
  }
  if (ny < area.y) {
    ny = area.y;
    fling.vy = Math.abs(fling.vy) * 0.4;
    bounced++;
  }
  const floorY = area.y + area.height - WIN_H;
  let onFloor = false;
  if (ny >= floorY) {
    ny = floorY;
    if (Math.abs(fling.vy) > 130) {
      fling.vy = -Math.abs(fling.vy) * 0.38;
      bounced++;
    } else {
      fling.vy = 0;
      onFloor = true;
      fling.vx *= 0.8;
    }
  }
  fling.x = nx;
  fling.y = ny;
  if (bounced) {
    fling.bounces += bounced;
    if (fling.bounces <= 3) send('fling', { phase: 'bounce', bounces: fling.bounces });
  }
  win.setPosition(Math.round(fling.x), Math.round(fling.y));
  const speed = Math.hypot(fling.vx, fling.vy);
  if (speed > fling.peak) fling.peak = speed;
  if ((onFloor && speed < 45) || now - fling.born > 9000) {
    const peak = fling.peak;
    const times = fling.bounces;
    fling = null;
    clampToDisplay();
    send('fling', { phase: 'land', peak: Math.round(peak), bounces: times });
  }
}

/* ---------- 逗她玩：追着鼠标光点跑 ---------- */

function startToy() {
  if (!win) return;
  if (toy.active) {
    stopToy();
    return;
  }
  if (dragging || fling) return;
  const c = screen.getCursorScreenPoint();
  toy.active = true;
  toy.until = Date.now() + 40000;
  toy.lastX = c.x;
  toy.lastY = c.y;
  toy.stillSince = Date.now();
  toy.caughtAt = 0;
  toy.resting = false;
  send('toy', { phase: 'start' });
}

function stopToy() {
  if (!toy.active) return;
  toy.active = false;
  send('toy', { phase: 'end' });
}

function stepToy(cursor) {
  const now = Date.now();
  if (now > toy.until) {
    stopToy();
    return;
  }
  if (Math.hypot(cursor.x - toy.lastX, cursor.y - toy.lastY) > 3) {
    toy.lastX = cursor.x;
    toy.lastY = cursor.y;
    toy.stillSince = now;
    if (toy.resting) {
      toy.resting = false;
      send('toy', { phase: 'resume' });
    }
  }
  // 鼠标停久了，她也不追了，蹲下来喘口气
  if (now - toy.stillSince > 2600) {
    if (!toy.resting) {
      toy.resting = true;
      send('toy', { phase: 'rest' });
    }
    return;
  }
  const [x, y] = win.getPosition();
  const targetX = cursor.x - WIN_W / 2 - 72;
  const targetY = cursor.y - WIN_H * 0.62;
  const dx = targetX - x;
  const dy = targetY - y;
  const dist = Math.hypot(dx, dy);
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  if (dist < 46) {
    if (now - toy.caughtAt > 1500) {
      toy.caughtAt = now;
      send('toy', { phase: 'catch' });
    }
    return;
  }
  const speed = Math.min(30, Math.max(5, dist * 0.3));
  const nextX = clamp(x + (dx / dist) * speed, area.x, area.x + area.width - WIN_W);
  const nextY = clamp(y + (dy / dist) * speed, area.y, area.y + area.height - WIN_H);
  win.setPosition(Math.round(nextX), Math.round(nextY));
  send('motion', { speed: 9, dragging: false });
}

function tick() {
  if (!win) return;
  const cursor = screen.getCursorScreenPoint();
  const [x, y] = win.getPosition();
  const centerX = x + WIN_W / 2;
  const centerY = y + WIN_H * 0.65;

  send('cursor', { dx: cursor.x - centerX, dy: cursor.y - centerY });

  if (dragging) {
    dragSamples.push({ x: cursor.x, y: cursor.y, t: Date.now() });
    while (dragSamples.length > 10) dragSamples.shift();
    win.setPosition(Math.round(cursor.x - dragOffset.x), Math.round(cursor.y - dragOffset.y));
    send('motion', { speed: 6, dragging: true });
    return;
  }

  if (fling) {
    stepFling();
    return;
  }

  if (toy.active) {
    stepToy(cursor);
    return;
  }

  if (!followMode) {
    send('motion', { speed: 0, dragging: false });
    return;
  }

  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const targetX = cursor.x + 95 - WIN_W / 2;
  const targetY = cursor.y - 5 - WIN_H * 0.65;
  const dx = targetX - x;
  const dy = targetY - y;
  const dist = Math.hypot(dx, dy);

  if (dist < 8) {
    send('motion', { speed: 0, dragging: false });
    return;
  }

  const speed = Math.min(16, Math.max(2, dist * 0.12));
  const nextX = clamp(x + (dx / dist) * speed, area.x, area.x + area.width - WIN_W);
  const nextY = clamp(y + (dy / dist) * speed, area.y, area.y + area.height - WIN_H);
  win.setPosition(Math.round(nextX), Math.round(nextY));
  send('motion', { speed, dragging: false });
}

function applyOutfit(id) {
  if (!outfits.some((o) => o.id === id)) return;
  currentId = id;
  saveState();
  send('outfit', { id, shy: true });
}

function setCountdown(time) {
  countdownAt = typeof time === 'string' ? time : '';
  saveState();
  send('countdown:set', countdownAt);
}

// 创造者模式 / 朋友模式：两套存档分开，互不覆盖
function applyMode(mode, opts) {
  const next = mode === 'friend' ? 'friend' : 'creator';
  config.mode = next;
  saveConfig();
  savedBond = null;
  countdownAt = '';
  const saved = loadStateAll();
  if (outfits.some((o) => o.id === saved)) currentId = saved;
  else if (outfits.length) currentId = outfits[0].id;
  pushOutfits();
  send('mode:changed', {
    mode: next,
    creatorAlias: config.creator.alias || '创造者',
    friendNickname: config.friend.nickname || ''
  });
}

/* ---------- 首次启动的使用说明卡 ---------- */

let welcomeWin = null;

function showWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) {
    welcomeWin.show();
    welcomeWin.focus();
    return;
  }
  const area = screen.getPrimaryDisplay().workArea;
  const W = 420;
  const H = 610;
  welcomeWin = new BrowserWindow({
    width: W,
    height: H,
    x: Math.round(area.x + (area.width - W) / 2),
    y: Math.round(area.y + (area.height - H) / 2),
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: false,
    alwaysOnTop: true,
    title: '霏霏 · 使用说明',
    webPreferences: {
      preload: path.join(__dirname, 'preload-welcome.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  welcomeWin.setAlwaysOnTop(true, 'screen-saver');
  welcomeWin.loadFile(path.join(__dirname, 'renderer', 'welcome.html'), {
    query: {
      mode: config.mode,
      nickname: config.mode === 'friend' ? config.friend.nickname || '' : '',
      version: APP_VERSION,
      again: config.welcomeHidden ? '1' : '0',
      first: config.identityReady ? '0' : '1'
    }
  });
  welcomeWin.on('closed', () => {
    welcomeWin = null;
  });
}

function maybeShowWelcome() {
  const needIdentity = !config.identityReady;
  if (config.welcomeHidden && !needIdentity) return;
  const slot = config.mode === 'friend' ? config.friend : config.creator;
  if (!needIdentity) {
    if (slot.welcomed) return;
    slot.welcomed = true;
    saveConfig();
  }
  setTimeout(() => {
    if (!farewelling) showWelcome();
  }, 1500);
}

function resetFriendProgress() {  try {
    fs.unlinkSync(FRIEND_STATE_FILE);
  } catch (err) {
    /* 没有就跳过 */
  }
  if (config.mode === 'friend') {
    savedBond = null;
    countdownAt = '';
    currentId = outfits.length ? outfits[0].id : null;
    saveState();
    pushOutfits();
  }
}

function toggleMode() {
  if (config.mode === 'creator') {
    applyMode('friend');
    send('mode:hint', '已切到朋友模式，存档分开记');
  } else {
    send('mode:needCode');
  }
}

function setQuietMode(mode) {
  config.quiet = mode;
  saveConfig();
  pushOutfits();
}

function setVolume(v) {
  config.volume = Math.max(0, Math.min(1, v));
  saveConfig();
  pushOutfits();
}

function toggleAutostart(on) {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!on,
      path: process.execPath,
      args: [__dirname]
    });
  } catch (err) {
    /* 被系统策略拦住就算了 */
  }
}

function showMenu() {
  if (!win) return;
  // 睡衣这种“状态形态”不进换装菜单，只由睡觉流程自己切
  const dailyItems = outfits
    .filter((o) => !o.hidden && o.group !== 'summer')
    .map((o) => ({
      label: o.name + (o.frames.length > 1 ? `（${o.frames.length} 个姿势）` : ''),
      type: 'radio',
      checked: currentId === o.id,
      click: () => applyOutfit(o.id)
    }));
  const summerItems = outfits
    .filter((o) => o.group === 'summer')
    .map((o) => ({
      label: o.name,
      type: 'radio',
      checked: currentId === o.id,
      click: () => applyOutfit(o.id)
    }));

  const MOODS = [
    { key: 'happy', label: '开心' },
    { key: 'shy', label: '撒娇' },
    { key: 'angry', label: '生气' },
    { key: 'cry', label: '哭' },
    { key: 'funny', label: '搞怪' }
  ];
  const expressionMenu = MOODS.map((mood) => ({
    label: mood.label,
    submenu: motions
      .filter((m) => m.mood === mood.key)
      .map((m) => ({
        label: m.name,
        click: () => send('pose:play', m.id)
      }))
  })).filter((group) => group.submenu.length);

  const menu = Menu.buildFromTemplate([
    { label: '霏霏', enabled: false },
    {
      label:
        config.mode === 'creator'
          ? '当前模式：创造者（好感 ∞，全部解锁）'
          : '当前模式：朋友（从 0 慢慢养）',
      enabled: false
    },
    { label: '跟霏霏说句话…（回车发送）', click: () => setChatOpen(true) },
    ...(config.mode === 'creator'
      ? [
          {
            label: '霏霏控制台（Ctrl+Shift+F）',
            submenu: [
              { label: '好感度已是满级 ∞', enabled: false },
              { label: '测试一段语音', click: () => send('voice:test') },
              { label: '重置朋友进度（不动我的档）', click: () => resetFriendProgress() },
              { type: 'separator' },
              { label: '切到朋友模式', click: () => applyMode('friend') },
              { label: '打开配置文件夹', click: () => shell.showItemInFolder(CONFIG_FILE) },
              { type: 'separator' },
              { label: '清掉今日计数', click: () => send('bond:resetDay') }
            ]
          }
        ]
      : [{ label: '（朋友模式）想切回创造者：说「创造者模式 暗号」', enabled: false }]),
    { type: 'separator' },
    { label: '换装（右键点我，在菜单里挑）', enabled: false },
    ...dailyItems,
    {
      label: '夏日装扮',
      submenu: summerItems.length ? summerItems : [{ label: '（素材还没放进来）', enabled: false }]
    },
    { label: '换个姿势', click: () => send('frame:next') },
    { type: 'separator' },
    { label: '点她哪里 = 什么反应', enabled: false },
    { label: '点头部 → 撒娇', enabled: false },
    { label: '戳身体 → 生气（连戳三次会哭）', enabled: false },
    { label: '点脚下 → 唱歌（听歌时是停下来）', enabled: false },
    { type: 'separator' },
    { label: '唱首歌（抱吉他）', click: () => send('sing:play') },
    { label: '听会儿歌（坐垫 + 耳机）', click: () => send('listen:play') },
    { label: '跳个舞', click: () => send('dance:play') },
    {
      label: '投喂',
      submenu: [
        { label: '零食', click: () => send('feed', 'snack') },
        { label: '奶茶', click: () => send('feed', 'milktea') }
      ]
    },
    { label: '晚安，睡啦', click: () => send('sleep:play') },
    { label: '介绍下自己（双击她也行）', click: () => send('intro:play') },
    { label: '看看好感度', click: () => send('bond:report') },
    { label: '今天怎么样', click: () => send('report:day') },
    { label: '立正（喊"到！"）', click: () => send('chat:act', 'salute') },
    { label: '抱起书（好好学习）', click: () => send('chat:act', 'book') },
    { label: '摸摸头', click: () => send('chat:act', 'pat') },
    { label: '做个表情', submenu: expressionMenu },
    { type: 'separator' },
    {
      label: '跟随鼠标',
      type: 'checkbox',
      checked: followMode,
      click: (item) => {
        followMode = item.checked;
        send('config', { followMode, reminderMinutes, pinned });
      }
    },
    { label: '说句话', click: () => send('say') },
    { type: 'separator' },
    {
      label: '提醒间隔',
      submenu: [25, 45, 60, 90].map((minutes) => ({
        label: `${minutes} 分钟`,
        type: 'radio',
        checked: reminderMinutes === minutes,
        click: () => scheduleReminder(minutes)
      }))
    },
    {
      label: '关闭提醒',
      type: 'checkbox',
      checked: reminderMinutes === 0,
      click: () => scheduleReminder(0)
    },
    { type: 'separator' },
    {
      label: '总在最前',
      type: 'checkbox',
      checked: pinned,
      click: (item) => {
        pinned = item.checked;
        win.setAlwaysOnTop(pinned, 'screen-saver');
      }
    },
    {
      label: '下班 / 放学倒计时',
      submenu: [
        ...['16:30', '17:00', '17:30', '18:00', '18:30', '21:00'].map((t) => ({
          label: t,
          type: 'radio',
          checked: countdownAt === t,
          click: () => setCountdown(t)
        })),
        { type: 'separator' },
        { label: '关掉倒计时', type: 'radio', checked: !countdownAt, click: () => setCountdown('') }
      ]
    },
    {
      label: '声音 / 安静模式',
      submenu: [
        {
          label: '静音（只出气泡，不出声）',
          type: 'checkbox',
          checked: config.quiet === 'mute',
          click: () => setQuietMode(config.quiet === 'mute' ? 'off' : 'mute')
        },
        {
          label: '安静 1 小时',
          type: 'radio',
          checked: config.quiet === 'hour',
          click: () => setQuietMode('hour')
        },
        {
          label: '今天别主动说话',
          type: 'radio',
          checked: config.quiet === 'today',
          click: () => setQuietMode('today')
        },
        {
          label: '恢复正常',
          type: 'radio',
          checked: config.quiet === 'off',
          click: () => setQuietMode('off')
        },
        { type: 'separator' },
        ...[0, 0.25, 0.5, 0.75, 1].map((v) => ({
          label: v === 0 ? '音量 0%' : '音量 ' + Math.round(v * 100) + '%',
          type: 'radio',
          checked: Math.abs(config.volume - v) < 0.01,
          click: () => setVolume(v)
        }))
      ]
    },
    {
      label: '透明度',
      submenu: [1, 0.9, 0.8, 0.7].map((v) => ({
        label: Math.round(v * 100) + '%',
        type: 'radio',
        checked: Math.abs(win.getOpacity() - v) < 0.02,
        click: () => win.setOpacity(v)
      }))
    },
    {
      label: '锁定位置（拖不动）',
      type: 'checkbox',
      checked: locked,
      click: (item) => {
        locked = item.checked;
        send('lock', locked);
      }
    },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: (() => {
        try {
          return app.getLoginItemSettings().openAtLogin;
        } catch (err) {
          return false;
        }
      })(),
      click: (item) => toggleAutostart(item.checked)
    },
    {
      label: '低功耗模式（少动少动画）',
      type: 'checkbox',
      checked: lowPower,
      click: (item) => {
        lowPower = item.checked;
        send('power', { low: lowPower });
      }
    },
    {
      label: '番茄钟 / 陪学',
      submenu: [
        { label: '25 分钟（抱书陪学）', click: () => send('tool', 'pomodoro25') },
        { label: '45 分钟', click: () => send('tool', 'pomodoro45') },
        { type: 'separator' },
        { label: '结束番茄钟', click: () => send('tool', 'pomodoroStop') }
      ]
    },
    {
      label: '小玩意儿',
      submenu: [
        { label: toy.active ? '好了，不逗了' : '逗她玩（追鼠标光点）', click: () => startToy() },
        { label: '复读机', click: () => send('tool', 'replay') },
        { label: '猜拳', click: () => send('tool', 'guess') },
        { label: '今天吃啥', click: () => send('tool', 'food') },
        { type: 'separator' },
        { label: '听海浪（小声，可随时停）', click: () => send('tool', 'wave') },
        { label: '停下海浪', click: () => send('tool', 'waveStop') }
      ]
    },
    { type: 'separator' },
    {
      label: '老板键：静音 + 藏到托盘（Ctrl+Shift+H）',
      click: () => toggleBoss()
    },
    { label: '关于 / 使用说明（v' + APP_VERSION + '）', click: () => showWelcome() },
    { type: 'separator' },
    { label: '退出', click: () => farewellAndQuit() }
  ]);
  menu.popup({ window: win });
}

let farewelling = false;
let quitting = false;
let locked = false;
let lowPower = false;

function logMain(msg) {
  try {
    fs.appendFileSync(path.join(__dirname, 'main.log'), new Date().toISOString() + ' ' + msg + '\n');
  } catch (err) {
    /* 忽略 */
  }
}

function savePos() {  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  config.position = { x, y };
  saveConfig();
}

function clampToDisplay() {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  const disp = screen.getDisplayMatching({ x, y, width: WIN_W, height: WIN_H });
  const a = disp.workArea;
  const nx = Math.min(Math.max(x, a.x), a.x + a.width - WIN_W);
  const ny = Math.min(Math.max(y, a.y), a.y + a.height - WIN_H);
  if (nx !== x || ny !== y) win.setPosition(Math.round(nx), Math.round(ny));
}

// 真退出：存档 → 清托盘和快捷键 → 停定时器 → 关窗口
function quitNow() {
  logMain('quitNow, stack=' + new Error().stack.split('\n')[2]);
  if (quitting) return;
  quitting = true;
  try {
    savePos();
    saveState();
  } catch (err) {
    /* 存档失败也照样退 */
  }
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = null;
  try {
    globalShortcut.unregisterAll();
  } catch (err) {
    /* 忽略 */
  }
  if (tray) {
    try {
      tray.destroy();
    } catch (err) {
      /* 忽略 */
    }
    tray = null;
  }
  if (welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.destroy();
  welcomeWin = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  app.quit();
}

function farewellAndQuit() {
  if (farewelling) return;
  farewelling = true;
  logMain('farewellAndQuit, stack=' + new Error().stack.split('\n').slice(2, 4).join(' | '));
  // 让她先道别、缩成小光点，渲染层喊 farewell:done 再真正退
  send('farewell');
  const fallback = setTimeout(() => quitNow(), 6000);
  ipcMain.once('farewell:done', () => {
    clearTimeout(fallback);
    setTimeout(() => quitNow(), 200);
  });
}

function scheduleReminder(minutes) {
  reminderMinutes = minutes;
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }
  if (minutes > 0) {
    reminderTimer = setInterval(() => {
      const text = REMINDERS[Math.floor(Math.random() * REMINDERS.length)];
      send('remind', text);
      if (win && !win.isVisible()) win.show();
      if (Notification.isSupported()) {
        new Notification({ title: '霏霏提醒你', body: text }).show();
      }
    }, minutes * 60 * 1000);
  }
  send('config', { followMode, reminderMinutes, pinned });
}

ipcMain.on('drag:start', (_event, offset) => {
  dragging = true;
  dragOffset = { x: Number(offset.x) || 0, y: Number(offset.y) || 0 };
});

ipcMain.on('drag:end', () => {
  dragging = false;
  const samples = dragSamples;
  dragSamples = [];
  const v = releaseVelocity(samples);
  if (v && win && !win.isDestroyed()) startFling(v);
});

ipcMain.on('hover', (_event, inside) => {
  setPassive(!inside);
});

ipcMain.on('menu', () => showMenu());

ipcMain.on('chat:close', () => setChatOpen(false));

ipcMain.on('bond:save', (_event, data) => {
  if (!data || typeof data !== 'object') return;
  savedBond = {
    exp: Number(data.exp) || 0,
    level: Number(data.level) || 1,
    pats: Number(data.pats) || 0,
    pokes: Number(data.pokes) || 0,
    chats: Number(data.chats) || 0,
    feeds: Number(data.feeds) || 0,
    listens: Number(data.listens) || 0,
    day: String(data.day || ''),
    unlocked: Array.isArray(data.unlocked) ? data.unlocked.slice(0, 20) : []
  };
  saveState();
});

ipcMain.on('countdown:set', (_event, time) => setCountdown(time));

// 创造者给朋友起叠词昵称（周 → 周周），顺手生成专属口令
function setupFriend(surname) {
  const s = String(surname || '').trim().slice(0, 1);
  if (!s) return { ok: false, error: '要先告诉我姓氏呀' };
  const nickname = s + s;
  const code = s + s + '-' + String(Math.floor(1000 + Math.random() * 9000));
  const d = new Date();
  const today =
    d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  config.friend.nickname = nickname;
  config.friend.code = code;
  config.friend.activatedAt = today;
  config.friend.welcomed = false;
  if (!config.friends.some((f) => f.nickname === nickname)) {
    config.friends.push({ nickname, code, createdAt: config.friend.activatedAt });
  }
  saveConfig();
  pushOutfits();
  return { ok: true, nickname, code };
}

function bindFriend(code) {
  const c = String(code || '').trim();
  let hit =
    (config.friend.code && c === config.friend.code
      ? { nickname: config.friend.nickname || '', code: c }
      : null) ||
    (config.friends || []).find((f) => f && f.code === c);
  if (!hit) {
    // 新朋友第一次输入「昵称-四位数字」，就地建档
    const m = c.match(/^([\u4e00-\u9fa5]{1,6})-(\d{4})$/);
    if (!m) return { ok: false, error: '这个口令我认不出来' };
    hit = { nickname: m[1], code: c, createdAt: new Date().toISOString().slice(0, 10) };
    config.friends = Array.isArray(config.friends) ? config.friends : [];
    if (!config.friends.some((f) => f && f.code === c)) config.friends.push(hit);
  }
  const nickname = (config.friend.nickname || (hit.nickname || '')).trim();
  config.mode = 'friend';
  config.friend.nickname = nickname;
  config.friend.code = c;
  config.friend.welcomed = true;
  saveConfig();
  applyMode('friend', { silent: true });
  return { ok: true, nickname };
}

ipcMain.on('friend:setup', (event, payload) => {
  const r = setupFriend(payload && payload.surname);
  event.sender.send('friend:setupResult', r);
});

ipcMain.on('friend:bind', (event, payload) => {
  const r = bindFriend(payload && payload.code);
  event.sender.send('friend:bindResult', r);
});

ipcMain.on('farewell:done', () => {
  /* 真正的清理在 farewellAndQuit 里挂的一次性监听里做 */
});

ipcMain.on('app:quit', () => farewellAndQuit());

ipcMain.handle('welcome:choose', (_event, payload) => {
  const data = payload || {};
  const kind = data.kind === 'friend' ? 'friend' : 'creator';
  const code = String(data.code || '').trim();
  if (!code) return { ok: false, error: '口令不能是空的' };

  if (kind === 'creator') {
    if (code !== String(config.creator.code || '')) {
      return { ok: false, error: '创造者口令不对，再想想' };
    }
    config.identityReady = true;
    config.creator.welcomed = true;
    applyMode('creator');
    saveConfig();
    return { ok: true, mode: 'creator', label: config.creator.alias || '创造者' };
  }

  config.identityReady = true;
  const r = bindFriend(code);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '绑定失败' };
  saveConfig();
  return { ok: true, mode: 'friend', label: r.nickname || '朋友' };
});

ipcMain.on('welcome:close', (_event, payload) => {
  if (payload && payload.dontShow) {
    config.welcomeHidden = true;
    saveConfig();
  }
  if (welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.close();
  send('welcome:closed', {
    mode: config.mode,
    nickname: config.mode === 'friend' ? config.friend.nickname || '' : ''
  });
});

ipcMain.on('mode:set', (_event, payload) => {
  const data = payload || {};
  if (data.mode === 'friend') {
    applyMode('friend');
    return;
  }
  if (data.mode === 'creator') {
    const code = String(data.code || '').trim();
    if (code && code === String(config.creator.code || 'feifei')) {
      applyMode('creator');
    } else {
      send('mode:codeWrong');
    }
  }
});

ipcMain.on('friend:reset', () => resetFriendProgress());

ipcMain.on('config:set', (_event, patch) => {
  if (!patch || typeof patch !== 'object') return;
  if (typeof patch.volume === 'number') config.volume = Math.max(0, Math.min(1, patch.volume));
  if (typeof patch.rate === 'number') config.rate = Math.max(0.5, Math.min(2, patch.rate));
  if (typeof patch.quiet === 'string') config.quiet = patch.quiet;
  if (typeof patch.reminderMinutes === 'number') config.reminderMinutes = patch.reminderMinutes;
  if (typeof patch.friendNickname === 'string') config.friend.nickname = patch.friendNickname;
  saveConfig();
  if (typeof patch.reminderMinutes === 'number') scheduleReminder(config.reminderMinutes);
  pushOutfits();
});

ipcMain.on('outfit:save', (_event, id) => {
  if (typeof id === 'string' && outfits.some((o) => o.id === id)) {
    currentId = id;
    saveState();
  }
});

ipcMain.handle('outfits:get', () => outfitPayload());

ipcMain.handle('skin:set', (_event, srcPath) => {
  try {
    const src = String(srcPath || '');
    const ext = path.extname(src).toLowerCase();
    const allowed = ['.png', '.gif', '.webp', '.jpg', '.jpeg'];
    if (!allowed.includes(ext)) return { ok: false, error: '只认图片文件：png、gif、webp、jpg' };
    if (!fs.existsSync(src)) return { ok: false, error: '找不到这个文件' };

    const customDir = path.join(OUTFIT_DIR, 'custom');
    fs.mkdirSync(customDir, { recursive: true });
    for (const name of fs.readdirSync(customDir)) {
      fs.unlinkSync(path.join(customDir, name));
    }
    const frame = 'custom/1' + ext;
    fs.copyFileSync(src, path.join(OUTFIT_DIR, frame));

    const data = readOutfitFile();
    const list = Array.isArray(data.outfits) ? data.outfits : [];
    const entry = { id: 'custom', name: '拖进来的形象', frames: [frame] };
    const at = list.findIndex((o) => o && o.id === 'custom');
    if (at >= 0) list[at] = entry;
    else list.push(entry);
    data.outfits = list;
    fs.writeFileSync(OUTFITS_FILE, JSON.stringify(data, null, 2), 'utf8');

    loadOutfits();
    applyOutfit('custom');
    pushOutfits();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: '换形象失败：' + err.message };
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    ensureOutfitFile();
    loadConfig();
    loadOutfits();
    loadMotions();
    const saved = loadState();
    currentId = outfits.some((o) => o.id === saved) ? saved : (outfits[0] && outfits[0].id);
    createWindow();
    buildTray();
    try {
      globalShortcut.register(BOSS_ACCEL, toggleBoss);
      globalShortcut.register('CommandOrControl+Shift+F', () => showMenu());
      globalShortcut.register('CommandOrControl+Shift+M', toggleMode);
    } catch (err) {
      /* 快捷键被别的软件占了就让菜单来 */
    }
    scheduleReminder(config.reminderMinutes || 45);
    tickTimer = setInterval(tick, 40);
    maybeShowWelcome();

    screen.on('display-removed', () => clampToDisplay());
    screen.on('display-metrics-changed', () => clampToDisplay());
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });

  app.on('window-all-closed', () => {
    if (!quitting) {
      // 窗口被关掉了但用户没喊退出：重建一个藏起来的窗口，进程继续留在托盘
      logMain('window-all-closed -> 藏在托盘');
      bossHidden = true;
      bossMuted = true;
      createWindow({ hidden: true });
      if (tray) tray.setToolTip('霏霏正在托盘里休息（Ctrl+Shift+H 叫回来）');
    }
  });
}
