// PetPager game rules. The pet keeps living while the app is closed:
// every time the app opens we replay the missed minutes one by one.

export const MIN = 60000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

// hunger / happy / poop = minutes between drops (only while awake).
// bed = hour it falls asleep (wakes at WAKE).
export const KINDS = {
  egg:    { name: 'EGG',    stage: 'egg' },
  blip:   { name: 'BLIP',   stage: 'baby',  hunger: 5,  happy: 6,  poop: 20,  weight: 5,  bed: null },
  bobbit: { name: 'BOBBIT', stage: 'child', hunger: 50, happy: 45, poop: 150, weight: 10, bed: 20 },
  zippa:  { name: 'ZIPPA',  stage: 'teen',  hunger: 65, happy: 60, poop: 180, weight: 20, bed: 21 },
  grumbo: { name: 'GRUMBO', stage: 'teen',  hunger: 55, happy: 50, poop: 160, weight: 22, bed: 21 },
  starla: { name: 'STARLA', stage: 'adult', hunger: 90, happy: 85, poop: 220, weight: 30, bed: 21 },
  moxie:  { name: 'MOXIE',  stage: 'adult', hunger: 80, happy: 75, poop: 200, weight: 32, bed: 21 },
  chompo: { name: 'CHOMPO', stage: 'adult', hunger: 70, happy: 70, poop: 180, weight: 40, bed: 21 },
  fizzle: { name: 'FIZZLE', stage: 'adult', hunger: 70, happy: 65, poop: 190, weight: 28, bed: 22 },
  gloop:  { name: 'GLOOP',  stage: 'adult', hunger: 60, happy: 60, poop: 170, weight: 35, bed: 21 },
};

export const WAKE = 8;            // everyone wakes at 8am
const EGG_TIME = 1 * MIN;         // egg hatches after a minute
const CHILD_AT = HOUR;            // baby -> kid
const TEEN_AT = DAY;              // kid -> teen
const ADULT_AT = 3 * DAY;         // teen -> grown up
const ADVENTURE_AT = 12 * DAY;    // grown up leaves on an adventure (happy ending)
const CALL_LIMIT = 15 * MIN;      // ignore a beep this long = care mistake
const STARVE_LIMIT = 12 * HOUR;   // empty tummy this long = runs away
const SICK_LIMIT = 24 * HOUR;     // sick and untreated this long = runs away

export function fresh(t) {
  return {
    v: 1, name: '', kind: 'egg', laid: t, hatched: null, last: t,
    hunger: 0, happy: 0, disc: 0, weight: 0, poop: 0,
    sick: 0, sickMin: 0, starve: 0, asleep: false, lights: true,
    tm: { h: 0, j: 0, p: 0, d: 0 },
    mistakes: 0, total: 0, calls: {}, fake: null, gone: null, line: ['egg'],
  };
}

export const stageOf = (s) => KINDS[s.kind].stage;
export const canAct = (s) => !s.gone && s.kind !== 'egg' && !s.asleep;
export const callActive = (s) => !s.gone && Object.keys(s.calls).length > 0;
export const ageDays = (s, now) => (s.hatched ? Math.floor((now - s.hatched) / DAY) : 0);

// Replay time up to `now`. Returns a list of things that happened.
let rnd = Math.random;

export function sim(s, now) {
  const ev = [];
  if (now - s.last > 60 * DAY) s.last = now - 60 * DAY;
  while (!s.gone && s.last + MIN <= now) {
    s.last += MIN;
    step(s, s.last, ev);
  }
  if (s.gone) s.last = now;
  return ev;
}

function step(s, t, ev) {
  if (s.kind === 'egg') {
    if (t - s.laid >= EGG_TIME) {
      s.kind = 'blip'; s.hatched = t; s.weight = KINDS.blip.weight;
      s.line.push('blip');
      ev.push('hatch');
    }
    return;
  }
  const k = KINDS[s.kind];
  const hour = new Date(t).getHours();
  const night = k.bed != null && (hour >= k.bed || hour < WAKE);
  if (night && !s.asleep) { s.asleep = true; s.fake = null; ev.push('sleep'); }
  else if (!night && s.asleep) { s.asleep = false; s.lights = true; ev.push('wake'); }

  if (!s.asleep) {
    if (++s.tm.h >= k.hunger) { s.tm.h = 0; if (s.hunger > 0 && --s.hunger === 0) ev.push('call'); }
    if (++s.tm.j >= k.happy) { s.tm.j = 0; if (s.happy > 0 && --s.happy === 0) ev.push('call'); }
    if (++s.tm.p >= k.poop) {
      s.tm.p = 0;
      if (s.poop < 4) { s.poop++; ev.push('poop'); }
      if (s.poop >= 4) sicken(s, ev);
    }
    if (s.poop > 0) {
      if (++s.tm.d >= 60) { s.tm.d = 0; if (rnd() < 0.2) sicken(s, ev); }
    } else s.tm.d = 0;
    // Sometimes it fusses for no reason. Scold it to teach it manners.
    if (k.stage !== 'baby' && !s.fake && s.disc < 100 && rnd() < 1 / 150) {
      s.fake = t; ev.push('call');
    }
  }

  need(s, t, 'hungry', !s.asleep && s.hunger === 0);
  need(s, t, 'happy', !s.asleep && s.happy === 0);
  need(s, t, 'lights', s.asleep && s.lights);
  need(s, t, 'fake', !s.asleep && !!s.fake);

  if (s.hunger === 0 && !s.asleep) s.starve++; else if (s.hunger > 0) s.starve = 0;
  if (s.sick) s.sickMin++;
  if (s.starve * MIN >= STARVE_LIMIT) return leave(s, t, 'ran', ev);
  if (s.sickMin * MIN >= SICK_LIMIT) return leave(s, t, 'sick', ev);

  const age = t - s.hatched;
  if (k.stage === 'baby' && age >= CHILD_AT) evolve(s, 'bobbit', ev);
  else if (k.stage === 'child' && age >= TEEN_AT) evolve(s, s.mistakes <= 3 ? 'zippa' : 'grumbo', ev);
  else if (k.stage === 'teen' && age >= ADULT_AT) evolve(s, adultFor(s), ev);
  else if (k.stage === 'adult' && age >= ADVENTURE_AT) leave(s, t, 'adventure', ev);
}

function need(s, t, type, active) {
  const c = s.calls[type];
  if (active) {
    if (!c) s.calls[type] = { since: t, counted: false };
    else if (!c.counted && t - c.since >= CALL_LIMIT) {
      c.counted = true; s.mistakes++; s.total++;
      if (type === 'fake') { s.fake = null; delete s.calls.fake; }
    }
  } else if (c) delete s.calls[type];
}

function adultFor(s) {
  if (s.kind === 'zippa') {
    if (s.mistakes <= 2 && s.disc >= 75) return 'starla';
    if (s.mistakes <= 5) return 'moxie';
    return 'chompo';
  }
  if (s.mistakes <= 2 && s.disc >= 50) return 'fizzle';
  return 'gloop';
}

function evolve(s, kind, ev) {
  s.kind = kind; s.mistakes = 0; s.line.push(kind);
  s.weight = Math.max(s.weight, KINDS[kind].weight);
  ev.push('evolve');
}

function leave(s, t, why, ev) {
  s.gone = { why, at: t };
  s.calls = {}; s.fake = null;
  ev.push('gone');
}

function sicken(s, ev) {
  if (s.sick) return;
  s.sick = Math.random() < 0.5 ? 1 : 2; // doses of medicine needed
  s.sickMin = 0;
  ev.push('sick');
}

// ----- things you can do -----
export function meal(s) {
  if (!canAct(s) || s.sick || s.hunger >= 4) return false;
  s.hunger++; s.weight++;
  if (s.hunger > 0) delete s.calls.hungry;
  return true;
}
export function snack(s) {
  if (!canAct(s) || s.sick) return false;
  s.happy = Math.min(4, s.happy + 1); s.weight += 2;
  delete s.calls.happy;
  if (s.weight > KINDS[s.kind].weight + 15 && Math.random() < 0.25) sicken(s, []);
  return true;
}
export function toggleLights(s) {
  s.lights = !s.lights;
  if (!s.lights) delete s.calls.lights;
}
export function medicine(s) {
  if (!canAct(s) || !s.sick) return 'no';
  s.sick--;
  if (!s.sick) { s.sickMin = 0; return 'cured'; }
  return 'dose';
}
export function clean(s) {
  const n = s.poop; s.poop = 0; s.tm.d = 0; return n;
}
export function scold(s) {
  if (s.fake) {
    s.fake = null; delete s.calls.fake;
    s.disc = Math.min(100, s.disc + 25);
    return true;
  }
  s.happy = Math.max(0, s.happy - 1);
  return false;
}
export function gameDone(s, wins) {
  const won = wins >= 3;
  if (won) { s.happy = Math.min(4, s.happy + 1); delete s.calls.happy; }
  s.weight = Math.max(1, s.weight - 1);
  return won;
}

// Look ahead: when will the pet need its owner next? Used to schedule phone beeps.
// Random things (sickness, fussing) are left out; only sure-to-happen needs count.
export function predict(s0, now, hours = 72) {
  const s = JSON.parse(JSON.stringify(s0));
  const out = [];
  const n = () => s.name || 'Your pet';
  const add = (t, msg) => {
    if (t <= now + MIN) return;
    const last = out[out.length - 1];
    if (last && t - last.t < 20 * MIN) return;
    out.push({ t, msg });
  };
  rnd = () => 1;
  try {
    const end = now + hours * HOUR;
    let hungrySince = null, nagAt = 0;
    while (!s.gone && s.last + MIN <= end && out.length < 12) {
      const before = { hunger: s.hunger, happy: s.happy, poop: s.poop, kind: s.kind, asleep: s.asleep };
      const ev = [];
      s.last += MIN;
      step(s, s.last, ev);
      const t = s.last;
      if (ev.includes('hatch')) add(t, '🐣 Your egg hatched! Come name your pet.');
      if (ev.includes('evolve')) add(t, `🎉 ${n()} is growing up! Come see.`);
      if (before.hunger > 0 && s.hunger === 0) { add(t, `🍚 ${n()} is starving! Feed it.`); hungrySince = t; nagAt = t + 3 * HOUR; }
      else if (before.happy > 0 && s.happy === 0) add(t, `💔 ${n()} is bored and sad. Play with it!`);
      if (s.poop > before.poop && s.poop >= 2) add(t, `💩 ${n()} made a mess. Clean it up!`);
      if (ev.includes('sleep') && s.lights) add(t + 2 * MIN, `🌙 ${n()} is sleepy. Turn off the lights.`);
      if (s.hunger > 0) hungrySince = null;
      if (hungrySince && !s.asleep && t >= nagAt) { add(t, `🍚 ${n()} is still hungry…`); nagAt = t + 3 * HOUR; }
      if (s.starve * MIN === STARVE_LIMIT - 2 * HOUR) add(t, `😢 ${n()} is about to run away! Feed it now!`);
    }
  } finally {
    rnd = Math.random;
  }
  return out;
}
