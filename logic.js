// Tiszta logika, DOM nélkül. A dátumok helyi idő szerinti 'ÉÉÉÉ-HH-NN' szövegek.
const p2 = (n) => String(n).padStart(2, '0');
export const DEFAULT_TIME = '09:00';
export const HORIZONS = ['month', 'year', 'five', 'ten'];
export const REPEATS = ['', 'daily', 'weekly', 'monthly', 'yearly'];
export const REMINDS = ['', '0', '60', '1440', '4320', '10080']; // perccel előtte

export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const toDate = (s, time = '00:00') => {
  const [y, m, d] = s.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};
export const addDays = (s, n) => {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);

// A `day` az eredeti nap: 31-e februárban 28-a lesz, de márciusban újra 31-e.
export function addMonths(s, n, day = Number(s.slice(8))) {
  const [y, m] = s.split('-').map(Number);
  const last = new Date(y, m - 1 + n + 1, 0);
  return ymd(new Date(last.getFullYear(), last.getMonth(), Math.min(day, last.getDate())));
}

export function nextDue(due, repeat, day) {
  if (repeat === 'daily') return addDays(due, 1);
  if (repeat === 'weekly') return addDays(due, 7);
  if (repeat === 'monthly') return addMonths(due, 1, day);
  if (repeat === 'yearly') return addMonths(due, 12, day);
  return null;
}

export function nextDueAfter(item, today) {
  let due = nextDue(item.due, item.repeat, item.day);
  while (due && due <= today) due = nextDue(due, item.repeat, item.day);
  return due;
}

// Hányszor esedékes a tétel `until` napig (az elmaradtakat is beleértve).
export function occurrences(item, until) {
  let n = 0;
  for (let due = item.due; due && due <= until; due = nextDue(due, item.repeat, item.day)) n++;
  return n;
}
export const totalDue = (bills, until) =>
  cents(bills.reduce((sum, b) => sum + b.amount * occurrences(b, until), 0));

// Mennyit kell havonta félretenni, hogy a határidőre meglegyen.
export function monthlyNeed(s, today) {
  const left = Math.round(Math.max(0, s.target - s.saved) * 100);
  if (!left || !s.due) return 0;
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = s.due.split('-').map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) + (d2 > d1 ? 1 : 0);
  return Math.ceil(left / Math.max(1, months)) / 100;
}

// Az összegek euróban, centre kerekítve tárolódnak.
export const cents = (n) => Math.round(n * 100) / 100;
export const formatEuro = (n) => {
  const v = cents(n);
  return v.toLocaleString('hu-HU', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};
// Elfogadja: 12,50 · 12.50 · 1 250 · 1.250 · 1.250,50 · 12 €
export function parseAmount(text) {
  let s = String(text).replace(/\s/g, '').replace(/^€|(€|eur|euró)$/i, '');
  if (s.includes(',') || !/^\d+\.\d{1,2}$/.test(s)) {
    if (s.includes('.') && !/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) return NaN;
    s = s.replace(/\./g, '').replace(',', '.');
  }
  return /^\d{1,10}(\.\d{0,2})?$/.test(s) ? Number(s) : NaN;
}

export function goalPeriod(horizon, now) {
  const y = now.getFullYear();
  return { month: ymd(now).slice(0, 7), year: String(y), five: String(y + 5), ten: String(y + 10) }[horizon];
}
export const goalLate = (g, now) =>
  !g.done && g.period < (g.horizon === 'month' ? ymd(now).slice(0, 7) : String(now.getFullYear()));

export function reminderAt(item) {
  if (!item.due || !item.remind || item.done) return null;
  return new Date(toDate(item.due, item.time || DEFAULT_TIME) - Number(item.remind) * 6e4);
}

// A heti célátnézés legutóbbi időpontja.
export function lastReview(review, now) {
  const d = toDate(ymd(now), review.time);
  d.setDate(d.getDate() - ((d.getDay() - review.day + 7) % 7));
  if (d > now) d.setDate(d.getDate() - 7);
  return d;
}

/* ---- Naptárfájl (iCalendar) ---- */
const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');
const icsLocal = (d) => `${ymd(d).replaceAll('-', '')}T${p2(d.getHours())}${p2(d.getMinutes())}00`;

function fold(line) {
  // Az RFC 5545 legfeljebb 75 bájtos sorokat enged.
  const enc = new TextEncoder();
  let out = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 73) { out += '\r\n '; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

function rrule(item) {
  const day = item.day || Number(item.due.slice(8));
  const month = Number(item.due.slice(5, 7));
  // 28-a után a hónap utolsó létező napja kell, különben a rövid hónapok kimaradnának.
  const days = day > 28 ? Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',') : day;
  const by = `;BYMONTHDAY=${days}${day > 28 ? ';BYSETPOS=-1' : ''}`;
  return {
    daily: 'FREQ=DAILY',
    weekly: 'FREQ=WEEKLY',
    monthly: `FREQ=MONTHLY${by}`,
    yearly: `FREQ=YEARLY;BYMONTH=${month}${by}`,
  }[item.repeat];
}

// items: { id, title, due, time, repeat, day, remind }
export function makeIcs(items, now) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Celtabla//HU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const it of items) {
    const start = toDate(it.due, it.time || DEFAULT_TIME);
    lines.push('BEGIN:VEVENT', `UID:${it.id}@celtabla`, `DTSTAMP:${stamp}`,
      `SEQUENCE:${Math.floor(now / 1000) % 2147483647}`,
      `DTSTART:${icsLocal(start)}`, `DTEND:${icsLocal(new Date(+start + 15 * 6e4))}`,
      `SUMMARY:${icsText(it.title)}`);
    if (it.repeat) lines.push(`RRULE:${rrule(it)}`);
    if (it.remind) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(it.title)}`,
        `TRIGGER:-PT${Number(it.remind)}M`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ---- Állapot és biztonsági mentés ---- */
export const emptyState = () => ({
  version: 1, goals: [], ideas: [], todos: [], bills: [], savings: [], payments: [],
  review: { on: false, day: 0, time: '18:00' },
});

// Mentésből vagy tárolóból jövő adat ellenőrzése: csak ismert, helyes típusú mezők maradnak.
export function cleanState(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1) throw new Error('Ez nem Céltábla-mentés.');
  const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v) => (Number.isFinite(v) && v >= 0 ? cents(v) : 0);
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && ymd(toDate(v)) === v ? v : '');
  const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
  const one = (v, list) => (list.includes(v) ? v : list[0]);
  const id = (v) => str(v, 60) || crypto.randomUUID();
  const list = (v, fn) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map(fn) : []);
  const timed = (x) => {
    const due = date(x.due);
    return {
      due, time: time(x.time), remind: due ? one(x.remind, REMINDS) : '', repeat: due ? one(x.repeat, REPEATS) : '',
      day: Number.isInteger(x.day) && x.day >= 1 && x.day <= 31 ? x.day : Number(due.slice(8)) || 0,
    };
  };
  const review = raw.review || {};
  return {
    version: 1,
    goals: list(raw.goals, (g) => {
      const horizon = one(g.horizon, HORIZONS);
      const ok = (horizon === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/).test(g.period);
      return {
        id: id(g.id), title: str(g.title, 200), note: str(g.note), horizon,
        period: ok ? g.period : goalPeriod(horizon, new Date()), done: g.done === true,
        steps: list(g.steps, (s) => ({ id: id(s.id), text: str(s.text, 200), done: s.done === true })),
      };
    }),
    ideas: list(raw.ideas, (i) => ({ id: id(i.id), title: str(i.title, 200), note: str(i.note), created: date(i.created) })),
    todos: list(raw.todos, (t) => ({ id: id(t.id), title: str(t.title, 200), done: t.done === true, ...timed(t) })),
    bills: list(raw.bills, (b) => ({ id: id(b.id), title: str(b.title, 200), amount: num(b.amount), ...timed(b) })).filter((b) => b.due),
    savings: list(raw.savings, (s) => ({
      id: id(s.id), title: str(s.title, 200), target: num(s.target), saved: num(s.saved), ...timed(s), repeat: '',
    })),
    payments: list(raw.payments, (p) => ({ id: id(p.id), title: str(p.title, 200), amount: num(p.amount), date: date(p.date) })).filter((p) => p.date),
    review: {
      on: review.on === true,
      day: Number.isInteger(review.day) && review.day >= 0 && review.day <= 6 ? review.day : 0,
      time: time(review.time) || '18:00',
    },
  };
}
