// Egyfelhasználós szerver: titkosított adatot tárol, és a megadott időpontokban titkosított értesítést küld.
// Az első csatlakozó kódja lefoglalja; onnantól csak azzal a kóddal érhető el.
import { DurableObject } from 'cloudflare:workers';
import { b64, encryptPush, newVapid, vapidHeader } from './push.js';

const MAX_BODY = 1_900_000, MAX_PUSHES = 600, MAX_TEXT = 3000;
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.APP_ORIGIN, Vary: 'Origin',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    let status = 200, body;
    try {
      if (Number(req.headers.get('Content-Length')) > MAX_BODY) throw new HttpError(413, 'too large');
      const input = req.method === 'PUT' || req.method === 'POST' ? await req.json().catch(() => { throw new HttpError(400, 'bad json'); }) : null;
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
      const res = await env.VAULT.getByName('me').handle(req.method, new URL(req.url).pathname, token, input);
      ({ status, body } = res);
    } catch (e) {
      status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      body = { error: status === 500 ? 'server error' : e.message };
    }
    return Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
  },
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const need = (ok, message = 'bad request') => { if (!ok) throw new HttpError(400, message); };

export class Vault extends DurableObject {
  // Az RPC-határon a hibaosztály elveszne, ezért sima objektumot adunk vissza.
  async handle(method, path, token, input) {
    try { return { status: 200, body: await this.route(method, path, token, input) }; } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message } };
      throw e;
    }
  }

  async route(method, path, token, input) {
    const db = this.ctx.storage;
    if (method === 'GET' && path === '/key') return { key: (await this.vapid()).pub };
    if (!/^[\w-]{43}$/.test(token)) throw new HttpError(401, 'unauthorized');
    const hash = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
    const owner = await db.get('owner');
    if (owner && owner !== hash) throw new HttpError(403, 'claimed');
    if (!owner && !(method === 'PUT' && path === '/data')) throw new HttpError(404, 'empty');

    if (method === 'GET' && path === '/data') return { data: await db.get('data'), saved: await db.get('saved') };
    if (method === 'PUT' && path === '/data') return this.store(hash, input);
    if (method === 'POST' && path === '/test') {
      need(typeof input?.body === 'string' && input.body.length <= MAX_TEXT);
      return { sent: await this.send(input.body) };
    }
    if (method === 'DELETE' && path === '/data') {
      await db.deleteAlarm();
      await db.deleteAll();
      return {};
    }
    throw new HttpError(404, 'not found');
  }

  async store(hash, input) {
    const db = this.ctx.storage, now = Date.now();
    need(input && typeof input.data === 'string' && typeof input.device === 'string' && Array.isArray(input.pushes));
    if (input.data.length > MAX_BODY) throw new HttpError(413, 'too large');
    need(input.pushes.length <= MAX_PUSHES && input.pushes.every((p) =>
      Number.isSafeInteger(p?.at) && typeof p.body === 'string' && p.body.length <= MAX_TEXT));
    if (input.sub) need(this.goodSub(input.sub), 'bad subscription');
    // Egyszerre egy készülék írhat; új fő készülék csak kifejezett átvétellel lehet.
    const writer = await db.get('writer');
    if (writer && writer !== input.device && input.takeover !== true) throw new HttpError(409, 'other device');

    const waiting = ((await db.get('pushes')) || []).filter((p) => p.at <= now); // esedékes, de még nem ment ki
    const pushes = [...waiting, ...input.pushes.filter((p) => p.at > now).map(({ at, body }) => ({ at, body }))].sort((a, b) => a.at - b.at);
    await db.put({ owner: hash, writer: input.device, data: input.data, saved: now, pushes });
    if (input.sub) await db.put('sub', { endpoint: input.sub.endpoint, keys: { p256dh: input.sub.keys.p256dh, auth: input.sub.keys.auth } });
    else if (writer !== input.device || input.sub === null) await db.delete('sub');
    await this.arm(pushes);
    return { saved: now };
  }

  goodSub(sub) {
    try {
      const url = new URL(sub.endpoint);
      const host = this.env.DEV_PUSH_HOST ? url.host === this.env.DEV_PUSH_HOST : url.protocol === 'https:' && PUSH_HOSTS.test(url.hostname);
      return host && /^[\w-]{87}=?$/.test(sub.keys.p256dh) && /^[\w-]{22}(==)?$/.test(sub.keys.auth);
    } catch { return false; }
  }

  async vapid() {
    let v = await this.ctx.storage.get('vapid');
    if (!v) { v = await newVapid(); await this.ctx.storage.put('vapid', v); }
    return v;
  }

  // 'ok' | 'gone' (nincs érvényes feliratkozás) | 'retry'
  async send(body) {
    const sub = await this.ctx.storage.get('sub');
    if (!sub) return 'gone';
    let res;
    try {
      res = await fetch(sub.endpoint, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: await vapidHeader(await this.vapid(), sub.endpoint, this.env.APP_URL),
          'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
        },
        body: await encryptPush(sub, body),
      });
    } catch (e) { console.error('push', e.message); return 'retry'; }
    if (res.ok) return 'ok';
    console.error('push', res.status, (await res.text()).slice(0, 200));
    if (res.status === 404 || res.status === 410) { await this.ctx.storage.delete('sub'); return 'gone'; }
    return res.status === 429 || res.status >= 500 ? 'retry' : 'gone';
  }

  async arm(pushes, delay = 0) {
    if (pushes.length) await this.ctx.storage.setAlarm(Math.max(pushes[0].at, Date.now() + delay));
    else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const due = ((await this.ctx.storage.get('pushes')) || []).filter((p) => p.at <= Date.now());
    let delay = 0;
    for (const p of due) {
      // Átmeneti hibánál 5 percenként újrapróbáljuk, legfeljebb egy napig.
      if (await this.send(p.body) === 'retry' && Date.now() - p.at < 864e5) { delay = 3e5; break; }
      const left = ((await this.ctx.storage.get('pushes')) || []);
      const i = left.findIndex((q) => q.at === p.at && q.body === p.body);
      if (i >= 0) { left.splice(i, 1); await this.ctx.storage.put('pushes', left); }
    }
    await this.arm((await this.ctx.storage.get('pushes')) || [], delay);
  }
}
