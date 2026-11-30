import { PETS, ICONS, MISC, FONT } from './sprites.js';
import * as G from './game.js';
import * as S from './sound.js';
import * as B from './beeps.js';

const $ = (q) => document.querySelector(q);
const W = 40, H = 36, PY = 10; // screen size in pixels; play area starts at row 10
const buf = new Uint8Array(W * H); // 0 off, 1 faint, 2 on
const ORDER = ['food', 'lights', 'play', 'meds', 'clean', 'stats', 'scold', 'call'];
const ICON_XY = [[1, 0], [11, 0], [21, 0], [31, 0], [1, 28], [11, 28], [21, 28], [31, 28]];
const KEY = 'petpager.pet', HALL = 'petpager.hall', PREF = 'petpager.prefs';

let devOffset = 0;
const now = () => Date.now() + devOffset;

// ---------- saving ----------
function read(k, fallback) {
  try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fallback; } catch (e) { return fallback; }
}
function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }

let pet = read(KEY, null);
if (!pet || pet.v !== 1) { pet = G.fresh(now()); write(KEY, pet); }
const prefs = Object.assign({ open: false, color: 'pink' }, read(PREF, {}));
let syncTimer = 0;
function syncBeeps() { B.sync(G.predict(pet, now())).catch(() => {}); }
const save = () => { write(KEY, pet); clearTimeout(syncTimer); syncTimer = setTimeout(syncBeeps, 2000); };
const savePrefs = () => write(PREF, prefs);

// ---------- screen state ----------
const ui = { mode: 'home', cursor: -1, page: 0, sub: 0, anim: null, game: null, until: 0 };
const walk = { x: 12, dir: 1, next: 0 };

// ---------- drawing helpers ----------
function px(x, y, v = 2) { if (x >= 0 && x < W && y >= 0 && y < H && v > buf[y * W + x]) buf[y * W + x] = v; }
function clearRect(x0, y0, w, h) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = 0;
}
function grid(rows, x0, y0, opt = {}) {
  const w = rows[0].length;
  rows.forEach((row, y) => {
    for (let i = 0; i < w; i++) {
      const c = row[opt.flip ? w - 1 - i : i];
      const x = x0 + i, yy = y0 + y;
      if (opt.clipX != null && x >= opt.clipX) continue;
      if (opt.cut && i < opt.cut) continue;
      if (c === '#') px(x, yy, opt.v);
      else if (c === 'e') {
        if (opt.sleep) { px(x - 1, yy, opt.v); px(x, yy, opt.v); px(x + 1, yy, opt.v); } else px(x, yy, opt.v);
      } else if (c === 'm') {
        if (opt.open) px(x, yy + 1, opt.v); else px(x, yy, opt.v);
      }
    }
  });
}
function text(str, x, y, scale = 1) {
  for (const ch of String(str).toUpperCase()) {
    const g = FONT[ch] || FONT['?'];
    g.forEach((row, r) => {
      for (let c = 0; c < 3; c++) if (row[c] === '#') {
        for (let a = 0; a < scale; a++) for (let b = 0; b < scale; b++) px(x + c * scale + a, y + r * scale + b);
      }
    });
    x += 4 * scale;
  }
}
const textW = (str, scale = 1) => String(str).length * 4 * scale - scale;
const center = (str, y, scale = 1) => text(str, Math.floor((W - textW(str, scale)) / 2), y, scale);

// ---------- canvas ----------
const canvas = $('#lcd');
const g2 = canvas.getContext('2d');
function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
}
function paint(dark) {
  const cw = canvas.width / W, ch = canvas.height / H;
  g2.clearRect(0, 0, canvas.width, canvas.height);
  const gap = Math.max(1, cw * 0.12);
  const colors = dark ? ['rgba(255,255,255,0.03)', 'rgba(160,190,120,0.25)', 'rgba(170,200,130,0.55)']
                      : ['rgba(20,40,10,0.06)', 'rgba(20,40,10,0.28)', '#18240e'];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    g2.fillStyle = colors[buf[y * W + x]];
    g2.fillRect(x * cw + gap / 2, y * ch + gap / 2, cw - gap, ch - gap);
  }
}

// ---------- scenes ----------
function drawIcons(t) {
  ORDER.forEach((name, i) => {
    let v = 1;
    if (i === ui.cursor) v = 2;
    if (name === 'call' && G.callActive(pet) && Math.floor(t / 500) % 2 === 0) v = 2;
    grid(ICONS[name], ICON_XY[i][0], ICON_XY[i][1], { v });
  });
}

function petX() {
  // Poop piles up on the right, so the pet walks in what's left.
  const maxX = pet.poop > 0 ? 8 : W - 16;
  return Math.min(walk.x, maxX);
}

function drawPoops(clipX) {
  for (let i = 0; i < pet.poop; i++) {
    const col = i % 2, row = Math.floor(i / 2);
    grid(MISC.poop, 32 - col * 8, PY + 8 - row * 8, { clipX });
  }
}

function drawPet(x, y, opt = {}) {
  grid(PETS[pet.kind], x, y, opt);
  if (pet.sick && !opt.noSick) grid(MISC.sick, Math.min(x + 13, W - 8), PY, {});
}

function drawHome(t) {
  const f = Math.floor(t / 500);
  if (pet.gone) {
    if (pet.gone.why === 'adventure') grid(MISC.suitcase, 12, PY + (f % 2));
    else grid(MISC.steps, 12, PY, {});
    return;
  }
  if (pet.kind === 'egg') { grid(PETS.egg, 12 + (f % 2 ? 1 : -1), PY); return; }
  if (pet.asleep) {
    const sx = pet.poop > 0 ? 0 : 12, zx = pet.poop > 0 ? 16 : 30;
    drawPet(sx, PY, { sleep: true });
    const z = f % 3;
    text('Z', zx, PY + 6 - z * 2);
    if (z > 0) text('Z', zx + 4, PY + 2 - (z - 1) * 2);
    drawPoops();
    return;
  }
  if (t > walk.next) {
    walk.next = t + 900 + Math.random() * 600;
    const step = Math.floor(Math.random() * 5) - 2;
    if (step) walk.dir = step > 0 ? 1 : -1;
    walk.x = Math.max(0, Math.min(W - 16, walk.x + step * 2));
  }
  drawPet(petX(), PY - (f % 2), { flip: walk.dir < 0 });
  drawPoops();
}

function drawClock(t) {
  const d = new Date(t);
  let h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  center(`${h}:${m}`, PY + 1, 2);
  center(d.getHours() < 12 ? 'AM' : 'PM', PY + 12);
}

function drawFood() {
  text(ui.sub === 0 ? '>' : ' ', 4, PY + 2); text('MEAL', 10, PY + 2);
  text(ui.sub === 1 ? '>' : ' ', 4, PY + 9); text('SNACK', 10, PY + 9);
}

function hearts(n, y) {
  for (let i = 0; i < 4; i++) grid(i < n ? MISC.heart : MISC.heartEmpty, 4 + i * 8, y);
}

const PAGES = 5;
function drawStats(t) {
  const p = ui.page;
  if (p === 0) { center(pet.name || '???', PY + 2); center(G.KINDS[pet.kind].name, PY + 9); }
  if (p === 1) { center(`AGE ${G.ageDays(pet, t)}D`, PY + 2); center(`WT ${pet.weight}`, PY + 9); }
  if (p === 2) { center('FOOD', PY + 1); hearts(pet.hunger, PY + 9); }
  if (p === 3) { center('FUN', PY + 1); hearts(pet.happy, PY + 9); }
  if (p === 4) {
    center('MANNERS', PY + 1);
    for (let x = 4; x < 36; x++) { px(x, PY + 9); px(x, PY + 14); }
    for (let y = PY + 9; y <= PY + 14; y++) { px(4, y); px(35, y); }
    const fill = Math.round((pet.disc / 100) * 30);
    for (let x = 5; x < 5 + fill; x++) for (let y = PY + 10; y < PY + 14; y++) px(x, y);
  }
}

function bigArrow(dir, x) {
  const rows = dir < 0
    ? ['...#', '..##', '.###', '####', '.###', '..##', '...#']
    : ['#...', '##..', '###.', '####', '###.', '##..', '#...'];
  grid(rows, x, PY + 4);
}

function drawGame(t) {
  const gm = ui.game;
  const f = Math.floor(t / 300);
  if (gm.phase === 'ask') {
    drawPet(12, PY - (Math.floor(t / 500) % 2), { noSick: true });
    if (f % 2) { text('<', 1, PY + 6); text('>', 36, PY + 6); }
  } else if (gm.phase === 'guess') {
    // Show the player's guess first, so it's clear the button worked.
    drawPet(12, PY, { noSick: true });
    bigArrow(gm.guess, gm.guess < 0 ? 2 : 34);
  } else if (gm.phase === 'turn') {
    const k = Math.min(1, (t - gm.at) / 450);
    drawPet(12 + Math.round(gm.dir * 10 * k), PY, { flip: gm.dir < 0, noSick: true });
  } else if (gm.phase === 'result') {
    const x = 12 + gm.dir * 10;
    drawPet(x, PY - (gm.hit && f % 2 ? 1 : 0), { flip: gm.dir < 0, noSick: true });
    const word = gm.hit ? 'YES!' : 'NOPE';
    const tx = gm.dir > 0 ? 3 : 22;
    if (!gm.hit || f % 2) text(word, tx, PY + 5);
  } else if (gm.phase === 'done') {
    center(gm.wins >= 3 ? 'YOU WIN' : 'TRY AGAIN', PY + 1);
    center(`${gm.wins}/5`, PY + 8, 1);
  }
}

function drawAnim(t) {
  const a = ui.anim;
  const e = t - a.at;
  const f = Math.floor(t / 250);
  switch (a.kind) {
    case 'eat': {
      const bites = Math.min(3, Math.floor(e / 550));
      drawPet(4, PY, { open: f % 2 === 0, noSick: true });
      if (bites < 3) grid(a.food === 'snack' ? MISC.snack : MISC.meal, 26, PY + 8, { cut: bites * 3 });
      break;
    }
    case 'no':
      drawPet(4, PY, { flip: f % 2 === 0 });
      text('NO', 26, PY + 5);
      break;
    case 'meds':
      drawPet(4, PY, { noSick: a.cured && e > 900 });
      if (e < 900 && f % 2) grid(ICONS.meds, 26, PY + 6);
      if (e >= 900 && a.cured && f % 2) { grid(MISC.sparkle, 24, PY + 2); grid(MISC.sparkle, 30, PY + 9); }
      break;
    case 'clean': {
      const lineX = Math.round(W - (e / 1300) * (W + 2));
      drawPet(petX(), PY, {});
      const was = pet.poop; pet.poop = a.count; drawPoops(lineX); pet.poop = was;
      clearRect(Math.max(0, lineX), PY, W, 16);
      for (let y = PY; y < PY + 16; y++) px(lineX, y);
      break;
    }
    case 'scold':
      drawPet(4 + (f % 2), PY, {});
      text(a.good ? '!' : '?', 30, PY + 5, 2);
      break;
    case 'happy':
      drawPet(12, PY - (f % 2 ? 2 : 0), { noSick: true });
      if (f % 2) { grid(MISC.sparkle, 3, PY + 3); grid(MISC.sparkle, 32, PY + 6); }
      else { grid(MISC.sparkle, 5, PY + 10); grid(MISC.sparkle, 30, PY + 1); }
      break;
    case 'evolve':
      if (f % 2) drawPet(12, PY, {});
      else for (let y = PY; y < PY + 16; y++) for (let x = 0; x < W; x++) px(x, y);
      break;
    default: break;
  }
  if (e > a.len) { ui.anim = null; ui.mode = 'home'; a.done?.(); updateCaption(); }
}

function render() {
  const t = now();
  buf.fill(0);
  const dark = pet.asleep && !pet.lights && ui.mode === 'home';
  drawIcons(t);
  if (ui.mode === 'home') drawHome(t);
  else if (ui.mode === 'clock') { drawClock(t); if (t > ui.until) back(); }
  else if (ui.mode === 'food') drawFood();
  else if (ui.mode === 'stats') drawStats(t);
  else if (ui.mode === 'game') drawGame(t);
  else if (ui.mode === 'anim') drawAnim(t);
  $('.screen').classList.toggle('dark', dark);
  paint(dark);
}

// ---------- caption under the screen ----------
const CAP = {
  home: 'A = pick a menu · OK = choose · C = back',
  food: 'A = switch · OK = feed · C = back',
  stats: 'A or OK = next page · C = back',
  game: 'Which way will it turn? A = left · OK = right',
};
let toastUntil = 0;
function updateCaption(msg) {
  const el = $('#caption');
  if (msg) { el.textContent = msg; toastUntil = now() + 3500; return; }
  if (now() < toastUntil) return;
  el.textContent = statusLine();
}
const SIDE = { '-1': 'LEFT ◀', '1': 'RIGHT ▶' };
function gameLine() {
  const gm = ui.game;
  if (!gm) return '';
  const score = `Round ${Math.min(gm.round + 1, 5)} of 5 · ${gm.wins} right`;
  if (gm.phase === 'result') return `You guessed ${SIDE[gm.guess]}, it looked ${SIDE[gm.dir]}. ${gm.hit ? 'Yes! 🎉' : 'Nope!'}`;
  if (gm.phase === 'done') return `${gm.wins} of 5 right! ${gm.wins >= 3 ? 'You win 🎉' : 'Need 3 to win.'}`;
  if (gm.phase === 'ask') return `Guess where it will look! A = ◀ left · OK = right ▶ (${score})`;
  return score;
}
function statusLine() {
  const n = pet.name || 'Your pet';
  if (pet.gone) {
    if (pet.gone.why === 'adventure') return `${n} grew up and left on an adventure! 🧳 Press OK for a new egg.`;
    if (pet.gone.why === 'sick') return `${n} felt too sick and went to find help. Press OK for a new egg.`;
    return `${n} got too hungry and ran away… 👣 Press OK for a new egg.`;
  }
  if (pet.kind === 'egg') return 'Your egg is about to hatch… 🥚';
  if (ui.mode === 'game') return gameLine();
  if (ui.mode !== 'home') return CAP[ui.mode] || '';
  if (pet.asleep) return pet.lights ? `${n} is sleepy. Turn the lights off! 🌙` : `${n} is asleep. Shh… 💤`;
  if (pet.sick) return `${n} is sick! Give medicine. 🤒`;
  if (pet.fake) return `${n} is fussing for no reason… scold it? 😤`;
  if (pet.hunger === 0) return `${n} is starving! Feed it a meal. 🍚`;
  if (pet.happy === 0) return `${n} is bored and sad. Play or give a snack.`;
  if (pet.poop >= 2) return `Eww, clean up the mess! 🧹`;
  return CAP.home;
}

// ---------- buttons ----------
function back() { ui.mode = 'home'; ui.cursor = -1; updateCaption(); }

function startAnim(kind, len, extra = {}) {
  ui.mode = 'anim';
  ui.anim = { kind, len, at: now(), ...extra };
}

function refuse(msg) {
  S.no();
  startAnim('no', 1200);
  if (msg) updateCaption(msg);
}

function activate(name) {
  const n = pet.name || 'Your pet';
  if (pet.gone || pet.kind === 'egg') { S.no(); return; }
  if (pet.asleep && name !== 'lights' && name !== 'stats') { S.no(); updateCaption(`${n} is sleeping. Let it rest.`); return; }
  switch (name) {
    case 'food': ui.mode = 'food'; ui.sub = 0; break;
    case 'lights':
      G.toggleLights(pet); S.key();
      updateCaption(pet.lights ? 'Lights on 💡' : 'Lights off 🌙');
      break;
    case 'play':
      if (pet.sick) { refuse(`${n} is too sick to play.`); break; }
      ui.mode = 'game'; ui.game = { round: 0, wins: 0, phase: 'ask', at: now() }; toastUntil = 0;
      break;
    case 'meds': {
      const r = G.medicine(pet);
      if (r === 'no') { refuse(`${n} isn't sick.`); break; }
      S.eat();
      startAnim('meds', 1800, { cured: r === 'cured', done: () => (r === 'cured' ? (S.happy(), updateCaption(`${n} feels better! ✨`)) : updateCaption('One more dose needed.')) });
      break;
    }
    case 'clean': {
      const count = G.clean(pet);
      S.key();
      startAnim('clean', 1400, { count, done: () => count && S.happy() });
      break;
    }
    case 'stats': ui.mode = 'stats'; ui.page = 0; break;
    case 'scold': {
      const good = G.scold(pet);
      if (good) S.call(); else S.no();
      startAnim('scold', 1300, { good, done: () => updateCaption(good ? `${n} learned some manners. 👍` : `${n} didn't do anything wrong… now it's sad.`) });
      break;
    }
    default: S.no();
  }
  save();
  updateCaption();
}

function press(k) {
  S.unlock();
  if (!prefs.open) return;
  if (ui.mode !== 'anim') S.key();
  if (ui.mode === 'home') {
    if (pet.gone) { if (k === 'b') newEgg(); return; }
    if (k === 'a') ui.cursor = (ui.cursor + 1) % 7;
    else if (k === 'b') {
      if (ui.cursor < 0) { ui.mode = 'clock'; ui.until = now() + 3000; }
      else activate(ORDER[ui.cursor]);
    } else if (k === 'c') ui.cursor = -1;
  } else if (ui.mode === 'clock') back();
  else if (ui.mode === 'food') {
    if (k === 'a') ui.sub = 1 - ui.sub;
    else if (k === 'c') back();
    else if (k === 'b') {
      const food = ui.sub === 0 ? 'meal' : 'snack';
      const ok = food === 'meal' ? G.meal(pet) : G.snack(pet);
      const n = pet.name || 'Your pet';
      if (!ok) refuse(pet.sick ? `${n} is sick and won't eat.` : `${n} is full!`);
      else { S.eat(); startAnim('eat', 1800, { food, done: () => food === 'snack' && S.happy() }); }
      save();
    }
  } else if (ui.mode === 'stats') {
    if (k === 'c') back();
    else { ui.page++; if (ui.page >= PAGES) back(); }
  } else if (ui.mode === 'game') gameKey(k);
  updateCaption();
}

function gameKey(k) {
  const gm = ui.game;
  if (k === 'c') { back(); return; }
  if (gm.phase === 'done') { finishGame(); return; }
  if (gm.phase !== 'ask') return;
  gm.guess = k === 'a' ? -1 : 1;
  gm.dir = Math.random() < 0.5 ? -1 : 1;
  gm.hit = gm.guess === gm.dir;
  gm.phase = 'guess'; gm.at = now();
  setTimeout(() => {
    gm.phase = 'turn'; gm.at = now();
    setTimeout(() => {
      gm.phase = 'result'; gm.at = now();
      if (gm.hit) { gm.wins++; S.happy(); } else S.no();
      updateCaption();
      setTimeout(() => {
        gm.round++;
        if (gm.round >= 5) { gm.phase = 'done'; setTimeout(() => ui.mode === 'game' && ui.game === gm && finishGame(), 2500); }
        else gm.phase = 'ask';
        updateCaption();
      }, 1400);
    }, 500);
  }, 450);
}

function finishGame() {
  const gm = ui.game;
  if (!gm || gm.finished) return;
  gm.finished = true;
  const won = G.gameDone(pet, gm.wins);
  save();
  ui.game = null;
  if (won) { S.happy(); startAnim('happy', 1500, { done: () => updateCaption(`${pet.name || 'Your pet'} had fun! ❤️`) }); }
  else back();
}

// Tap the little icons on the screen directly.
canvas.addEventListener('pointerdown', (ev) => {
  S.unlock();
  if (ui.mode !== 'home' || pet.gone) return;
  const r = canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left) / r.width) * W;
  const y = ((ev.clientY - r.top) / r.height) * H;
  const i = ICON_XY.findIndex(([ix, iy]) => x >= ix - 1 && x < ix + 9 && y >= iy - 1 && y < iy + 9);
  if (i >= 0 && i < 7) { ui.cursor = i; activate(ORDER[i]); }
});

// ---------- life events ----------
function handle(events, live) {
  if (!events.length) return;
  const n = pet.name || 'Your pet';
  if (!live) {
    const bits = [];
    const c = (e) => events.filter((x) => x === e).length;
    if (c('hatch')) bits.push('your egg hatched');
    if (c('evolve')) bits.push('it grew up');
    if (c('poop')) bits.push(`it pooped ${c('poop')}×`);
    if (c('sick')) bits.push('it got sick');
    if (c('gone')) bits.push('it left');
    if (bits.length) updateCaption(`While you were away: ${bits.join(', ')}.`);
  } else {
    if (events.includes('gone')) S.sad();
    else if (events.includes('evolve') || events.includes('hatch')) S.jingle();
    else if (events.some((e) => e === 'call' || e === 'poop' || e === 'sick' || e === 'sleep')) S.call();
    if (events.includes('evolve')) { startAnim('evolve', 1600, { done: () => updateCaption(`${n} grew into a ${G.KINDS[pet.kind].name}! 🎉`) }); }
  }
  if (pet.kind !== 'egg' && !pet.name && !pet.gone) askName();
  updateMini();
}

let lastNag = 0;
function tick(live = true) {
  const ev = G.sim(pet, now());
  if (ev.length) save();
  handle(ev, live);
  // Re-beep every 3 minutes while it needs you.
  if (live && G.callActive(pet) && now() - lastNag > 3 * G.MIN) { lastNag = now(); if (!ev.length) S.call(); }
  updateCaption();
  updateMini();
}

function newEgg() {
  const hall = read(HALL, []);
  hall.unshift({ name: pet.name || '???', kind: pet.kind, days: Math.max(0, G.ageDays(pet, pet.gone ? pet.gone.at : now())), why: pet.gone?.why || 'ran', at: now() });
  write(HALL, hall.slice(0, 30));
  pet = G.fresh(now());
  save();
  S.jingle();
  back();
  renderHall();
}

// ---------- name your pet ----------
const dlg = $('#nameDlg');
function askName() {
  if (dlg.open) return;
  $('#nameInput').value = '';
  try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
}
$('#nameForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const v = $('#nameInput').value.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 8);
  if (!v) { $('#nameInput').focus(); return; }
  pet.name = v; save();
  dlg.close();
  S.happy();
  updateCaption(`Say hi to ${v}! 👋`);
});

// ---------- the flip phone ----------
const phone = $('#phone');
function setOpen(open, animate) {
  prefs.open = open; savePrefs();
  phone.classList.toggle('closed', !open);
  if (animate) {
    phone.classList.remove('opening');
    void phone.offsetWidth;
    if (open) phone.classList.add('opening');
    S.flip();
  }
  if (open) requestAnimationFrame(fitCanvas);
}
$('.lid-out').addEventListener('click', () => { S.unlock(); setOpen(true, true); });
$('#shutBtn').addEventListener('click', () => { setOpen(false, true); });

document.querySelectorAll('[data-k]').forEach((b) => {
  b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); b.classList.add('down'); press(b.dataset.k); });
  const up = () => b.classList.remove('down');
  b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
});
document.querySelectorAll('[data-dial]').forEach((b) => {
  b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); S.unlock(); S.dial(+b.dataset.dial); });
});

function updateMini() {
  const d = new Date(now());
  const h = d.getHours() % 12 || 12;
  $('#miniTime').textContent = `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
  const need = G.callActive(pet) || (pet.gone && true);
  $('#miniNote').textContent = pet.gone ? 'come back…' : need ? '❗ needs you' : pet.asleep ? 'zzz' : (pet.name || 'PetPager');
  $('#miniNote').classList.toggle('alert', !!need);
  document.title = need ? '❗ PetPager' : 'PetPager';
}

// ---------- shell colors ----------
const COLORS = ['pink', 'lime', 'grape', 'ice', 'clear'];
function setColor(c) {
  COLORS.forEach((x) => phone.classList.remove(`c-${x}`));
  phone.classList.add(`c-${c}`);
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.dataset.color === c));
  prefs.color = c; savePrefs();
}
document.querySelectorAll('.swatch').forEach((s) => s.addEventListener('click', () => { S.unlock(); S.key(); setColor(s.dataset.color); }));

// ---------- sound toggle ----------
const soundBtn = $('#soundBtn');
function showSound() { soundBtn.textContent = S.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; }
soundBtn.addEventListener('click', () => { S.unlock(); S.setMuted(!S.isMuted()); showSound(); S.key(); });

// ---------- hall of pets ----------
const WHY = { adventure: 'left on an adventure 🧳', ran: 'ran away 👣', sick: 'went to find help 🤒' };
function renderHall() {
  const hall = read(HALL, []);
  const ul = $('#hall');
  ul.textContent = '';
  if (!hall.length) { const li = document.createElement('li'); li.textContent = 'No pets yet. Your first one is hatching!'; ul.append(li); return; }
  hall.forEach((p) => {
    const li = document.createElement('li');
    const b = document.createElement('b'); b.textContent = p.name;
    li.append(b, ` the ${G.KINDS[p.kind]?.name || '?'} · ${p.days} day${p.days === 1 ? '' : 's'} · ${WHY[p.why] || ''}`);
    ul.append(li);
  });
}

// ---------- add to home screen tip ----------
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
if (!standalone && read('petpager.tipDone', 0) !== 1) {
  $('#installTip').hidden = false;
  if (ios) $('#tipAndroid').hidden = true;
  if (android) $('#tipIos').hidden = true;
}
$('#tipClose').addEventListener('click', () => { write('petpager.tipDone', 1); $('#installTip').hidden = true; });

// ---------- dev helper: add ?dev to the address to fast-forward time ----------
if (new URLSearchParams(location.search).has('dev')) {
  window.pp = {
    skip(min) { devOffset += min * G.MIN; tick(true); },
    get pet() { return pet; },
    set(p) { Object.assign(pet, p); save(); },
    ui,
  };
}

// ---------- phone beeps ----------
const beepBtn = $('#beepBtn'), beepCard = $('#beepCard'), beepNote = $('#beepNote');
function note(msg) { beepNote.textContent = msg; beepNote.hidden = !msg; }
async function showBeeps() {
  const on = await B.isOn();
  beepBtn.textContent = on ? '🔔 Beeps on' : '🔕 Beeps off';
  const canAsk = B.supported() && (standalone || !ios);
  beepCard.hidden = on || !canAsk || read('petpager.beepLater', 0) === 1 || B.permission() === 'denied';
  return on;
}
async function turnOn() {
  S.unlock();
  if (ios && !standalone) {
    $('#installTip').hidden = false;
    $('#installTip').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  if (!B.supported()) { beepCard.hidden = false; note('This phone or browser can’t do beeps. On iPhone, update to iOS 16.4 or newer and use the Home Screen app.'); return; }
  const r = await B.enable().catch(() => 'error');
  if (r === 'granted') { syncBeeps(); S.happy(); updateCaption('Beeps are on! 🔔 Your phone will buzz when your pet needs you.'); }
  else if (r === 'denied') { beepCard.hidden = false; note('Beeps are blocked. Open your phone’s Settings → Notifications → PetPager and turn on Allow Notifications.'); }
  else { beepCard.hidden = false; note('Something went wrong. Check your internet and try again.'); }
  showBeeps();
}
beepBtn.addEventListener('click', async () => {
  if (await B.isOn()) {
    if (confirm('Turn off beeps? Your phone will stop buzzing for your pet.')) { await B.disable(); showBeeps(); }
  } else turnOn();
});
$('#beepGo').addEventListener('click', turnOn);
$('#beepLater').addEventListener('click', () => { write('petpager.beepLater', 1); beepCard.hidden = true; });
B.register().then(() => { showBeeps(); syncBeeps(); B.clearShown(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) syncBeeps(); else B.clearShown(); });
window.addEventListener('pagehide', syncBeeps);

// ---------- start ----------
setColor(COLORS.includes(prefs.color) ? prefs.color : 'pink');
showSound();
setOpen(!!prefs.open, false);
renderHall();
tick(false);
window.addEventListener('resize', fitCanvas);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(false); });
setInterval(render, 125);
setInterval(() => tick(true), 5000);
fitCanvas();
render();
