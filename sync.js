// Kapcsolat a háttérszerverrel. A kód és az olvasható adat sosem hagyja el a készüléket.
import { SERVER } from './config.js';

const LOCAL = 'celtabla-sync';
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const enc = new TextEncoder(), dec = new TextDecoder();

export const available = !!SERVER;
export const info = () => { try { return JSON.parse(localStorage.getItem(LOCAL)); } catch { return null; } };
export const setInfo = (patch) => { const i = info(); if (i) localStorage.setItem(LOCAL, JSON.stringify({ ...i, ...patch })); };

const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/* ---- Helyreállító kód: 25 véletlen jel, 125 bit ---- */
export function newCode() {
  const chars = [...crypto.getRandomValues(new Uint8Array(25))].map((b) => ABC[b & 31]).join('');
  return chars.match(/.{5}/g).join('-');
}
export function parseCode(text) {
  const s = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === 25 && [...s].every((c) => ABC.includes(c)) ? s.match(/.{5}/g).join('-') : null;
}
let cached = {};
async function keys(code) {
  if (cached.code === code) return cached;
  const root = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const alg = (label) => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('celtabla'), info: enc.encode(label) });
  cached = {
    code,
    token: b64(new Uint8Array(await crypto.subtle.deriveBits(alg('auth'), root, 256))),
    key: await crypto.subtle.deriveKey(alg('data'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
  return cached;
}
async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + body.length);
  out.set(iv); out.set(body, 12);
  return b64(out);
}
async function unseal(key, text) {
  const raw = unb64(text);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, key, raw.subarray(12))));
}

// A kulcsot a service worker is eléri, hogy az értesítést vissza tudja fejteni.
function shareKey(key) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('celtabla', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', 'readwrite');
      if (key) tx.objectStore('kv').put(key, 'key'); else tx.objectStore('kv').delete('key');
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function api(method, path, code, body) {
  const headers = {};
  if (code) headers.Authorization = `Bearer ${(await keys(code)).token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(SERVER + path, { method, headers, body: body && JSON.stringify(body) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

async function subscription() {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !('PushManager' in window)) return null;
  const { key } = await api('GET', '/key');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const current = sub?.options.applicationServerKey;
  if (sub && current && b64(new Uint8Array(current)) !== key) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(key) });
  return sub.toJSON();
}

export async function upload(state, plan, { code, device, takeover } = info()) {
  const { key } = await keys(code);
  let sub, pushProblem = false;
  // Hálózati hibánál a sub undefined marad, így a szerver megtartja a korábbit.
  try { sub = await subscription(); } catch { pushProblem = true; }
  const pushes = await Promise.all(plan.map(async (p) => ({ at: +p.at, body: await seal(key, { title: p.title, body: p.body }) })));
  await api('PUT', '/data', code, { device, takeover, data: await seal(key, state), pushes, sub });
  return { push: !!sub, pushProblem };
}
export async function download(code = info().code) {
  const { data } = await api('GET', '/data', code);
  return unseal((await keys(code)).key, data);
}
export async function test() {
  const { code } = info();
  const body = await seal((await keys(code)).key, { title: 'Működik!', body: 'Bezárt appnál is így fognak jönni az értesítések.' });
  return (await api('POST', '/test', code, { body })).sent === 'ok';
}
export async function connect(code, role, device) {
  await shareKey((await keys(code)).key);
  localStorage.setItem(LOCAL, JSON.stringify({ code, role, device, synced: Date.now(), dirty: false }));
}
export async function disconnect(erase) {
  const i = info();
  if (erase) await api('DELETE', '/data', i.code).catch((e) => { if (e.status !== 404) throw e; });
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager?.getSubscription())?.unsubscribe();
  localStorage.removeItem(LOCAL);
  await shareKey(null);
}
