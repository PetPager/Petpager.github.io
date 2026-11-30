// Phone beeps (push notifications) while the app is closed.
// The app tells our free Supabase backend WHEN the pet will need you; at that time
// the backend pokes the phone, and sw.js shows the message.
const URL_BASE = 'https://sbqozyntpcnogtlipvqk.supabase.co';
const KEY = 'sb_publishable_G0KmqrNCpPIAkgvVBz74Ig_43KH_aT2';
const VAPID = 'BMqyS5hT7b8rkEa04FzPSPjSIwYuEdFE9U-tJiYJo46TiXVWbZtxoTvH2RZHoNgx60MhEf7MuB3fr6KztmyPtYU';
const ID_KEY = 'petpager.deviceId';

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const permission = () => (('Notification' in window) ? Notification.permission : 'unsupported');

let reg = null;
export async function register() {
  if (!('serviceWorker' in navigator)) return null;
  try { reg = await navigator.serviceWorker.register('sw.js'); } catch (e) { reg = null; }
  return reg;
}

function deviceId() {
  let id = null;
  try { id = localStorage.getItem(ID_KEY); } catch (e) { /* ignore */ }
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
    try { localStorage.setItem(ID_KEY, id); } catch (e) { /* ignore */ }
  }
  return id;
}

function keyBytes(b64) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function subscription(create) {
  reg = reg || (await navigator.serviceWorker.ready);
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
  return sub;
}

export async function isOn() {
  if (!supported() || permission() !== 'granted') return false;
  try { return !!(await subscription(false)); } catch (e) { return false; }
}

// Ask permission (must come from a tap) and subscribe.
export async function enable() {
  if (!supported()) return 'unsupported';
  const p = await Notification.requestPermission();
  if (p !== 'granted') return p;
  await subscription(true);
  return 'granted';
}

export async function disable() {
  try {
    const sub = await subscription(false);
    if (sub) await sub.unsubscribe();
    await rpc('pp_forget', { p_id: deviceId() });
  } catch (e) { /* ignore */ }
}

function rpc(name, body) {
  return fetch(`${URL_BASE}/rest/v1/rpc/${name}`, {
    method: 'POST', keepalive: true,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// Send the upcoming beeps. `list` = [{t, msg}]
let lastSent = '';
export async function sync(list) {
  if (!(await isOn())) return;
  const beeps = list.map((b) => ({ at: new Date(b.t).toISOString(), msg: b.msg }));
  // Keep a copy for sw.js, which picks the message to show.
  try {
    const c = await caches.open('pp-beeps');
    await c.put('beeps.json', new Response(JSON.stringify(beeps), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) { /* ignore */ }
  const sub = await subscription(false);
  const body = { p_id: deviceId(), p_sub: sub.toJSON(), p_beeps: beeps };
  const key = JSON.stringify(body);
  if (key === lastSent) return;
  try { const r = await rpc('pp_save', body); if (r.ok) lastSent = key; } catch (e) { /* offline: try next time */ }
}

// Clear old pet notifications when the app is opened.
export async function clearShown() {
  try {
    reg = reg || (await navigator.serviceWorker.getRegistration());
    (await reg?.getNotifications())?.forEach((n) => n.close());
  } catch (e) { /* ignore */ }
}
