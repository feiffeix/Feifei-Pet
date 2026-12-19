'use strict';

const { app, BrowserWindow, ipcMain, screen, Menu, Notification } = require('electron');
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

let win = null;
let followMode = false;
let pinned = true;
let reminderMinutes = 45;
let reminderTimer = null;
let dragging = false;
let dragOffset = { x: 0, y: 0 };
let passive = null;
let tickTimer = null;
let chatOpen = false;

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
    list.push({ id: item.id, name: item.name || item.id, frames });
  }
  outfits = list;
  return list;
}

function loadState() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (data && data.outfit) return data.outfit;
  } catch (err) {
    /* 首次运行没有存档 */
  }
  return null;
}

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ outfit: currentId }, null, 2), 'utf8');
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

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: area.x + area.width - WIN_W - 50,
    y: area.y + area.height - WIN_H - 10,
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
    send('config', { followMode, reminderMinutes, pinned });
    pushOutfits();
  });

  win.on('closed', () => {
    win = null;
  });

  setPassive(false);
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function tick() {
  if (!win) return;
  const cursor = screen.getCursorScreenPoint();
  const [x, y] = win.getPosition();
  const centerX = x + WIN_W / 2;
  const centerY = y + WIN_H * 0.65;

  send('cursor', { dx: cursor.x - centerX, dy: cursor.y - centerY });

  if (dragging) {
    win.setPosition(Math.round(cursor.x - dragOffset.x), Math.round(cursor.y - dragOffset.y));
    send('motion', { speed: 6, dragging: true });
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

function showMenu() {
  if (!win) return;
  const outfitItems = outfits.map((o) => ({
    label: o.name + (o.frames.length > 1 ? `（${o.frames.length} 个姿势）` : ''),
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
    { label: '跟霏霏说句话…（回车发送）', click: () => setChatOpen(true) },
    { type: 'separator' },
    { label: '换装（右键点我，在菜单里挑）', enabled: false },
    ...outfitItems,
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
    { label: '晚安，睡啦', click: () => send('sleep:play') },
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
    { label: '退出', click: () => app.quit() }
  ]);
  menu.popup({ window: win });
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
});

ipcMain.on('hover', (_event, inside) => {
  setPassive(!inside);
});

ipcMain.on('menu', () => showMenu());

ipcMain.on('chat:close', () => setChatOpen(false));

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
    loadOutfits();
    loadMotions();
    const saved = loadState();
    currentId = outfits.some((o) => o.id === saved) ? saved : (outfits[0] && outfits[0].id);
    createWindow();
    scheduleReminder(45);
    tickTimer = setInterval(tick, 40);
  });

  app.on('window-all-closed', () => {
    if (tickTimer) clearInterval(tickTimer);
    app.quit();
  });
}
