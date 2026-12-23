// Tiszta logika, DOM nélkül. A dátumok helyi idő szerinti 'ÉÉÉÉ-HH-NN' szövegek.
const p2 = (n) => String(n).padStart(2, '0');
export const DEFAULT_TIME = '09:00';
export const HORIZONS = ['month', 'year', 'five', 'ten'];
export const REPEATS = ['', 'daily', 'weekly', 'monthly', 'yearly'];
export const REMINDS = ['', '0', '60', '1440', '4320', '10080', '10080+1440']; // perccel előtte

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
export const monday = (s) => addDays(s, -((toDate(s).getDay() + 6) % 7));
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

// Állandó kiadás: a havi tételek összege, és az átlag a többi ismétlődővel (éves, heti, napi) együtt.
export function fixedCosts(bills) {
  const perYear = { daily: 365, weekly: 52, monthly: 12, yearly: 1 };
  const sum = (list, f) => cents(list.reduce((n, b) => n + f(b), 0));
  return {
    monthly: sum(bills.filter((b) => b.repeat === 'monthly'), (b) => b.amount),
    average: sum(bills, (b) => (b.amount * (perYear[b.repeat] || 0)) / 12),
  };
}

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

export function reminderTimes(item) {
  if (!item.due || !item.remind || item.done) return [];
  return item.remind.split('+').map((m) => new Date(toDate(item.due, item.time || DEFAULT_TIME) - Number(m) * 6e4));
}

// Fizetnivalónál csak az egyszeri és az éves tétel szól magától.
export const defaultRemind = (repeat) => (repeat === '' || repeat === 'yearly' ? '10080+1440' : '');

/* ---- Értesítési terv ---- */
const NUDGE_FROM = 9 * 60, NUDGE_TO = 21 * 60 + 30, NUDGE_WEEKS = 26, IDEA_AGE = 14;

// Heti egy értesítés: véletlen nap és perc, legalább 4 nap különbséggel. A kisorsolt időpontok megmaradnak.
// Havonta egyszer (15-e után először) célok helyett ötlet kerül sorra.
export function extendNudges(nudges, now, rand = Math.random) {
  const list = nudges.filter((n) => n.at > now - 40 * 864e5).sort((a, b) => a.at - b.at);
  const today = ymd(now), end = addDays(today, NUDGE_WEEKS * 7);
  let last = list.length ? ymd(new Date(list.at(-1).at)) : '';
  let week = last ? addDays(monday(last), 7) : monday(today);
  if (week < monday(today)) week = monday(today);
  for (; week <= end; week = addDays(week, 7)) {
    const from = [week, addDays(today, 1), last && addDays(last, 4)].sort().at(-1);
    const room = daysBetween(from, addDays(week, 6)) + 1;
    if (room < 1) continue;
    const day = addDays(from, Math.floor(rand() * room));
    const min = NUDGE_FROM + Math.floor(rand() * (NUDGE_TO - NUDGE_FROM + 1));
    const idea = day.slice(8) >= '15' && !list.some((n) => n.idea && ymd(new Date(n.at)).slice(0, 7) === day.slice(0, 7));
    list.push({ at: +toDate(day, `${p2(Math.floor(min / 60))}:${p2(min % 60)}`), idea });
    last = day;
  }
  return list;
}

function nudgeText(state, n) {
  const at = new Date(n.at), day = ymd(at);
  if (n.idea) {
    const old = state.ideas.filter((i) => !i.created || daysBetween(i.created, day) >= IDEA_AGE);
    if (old.length) {
      const pick = old[(at.getFullYear() * 12 + at.getMonth()) % old.length];
      return { title: `Még érdekel? ${pick.title}`, body: pick.note.slice(0, 200) || 'Egy korábbi ötleted. Lehet belőle cél?' };
    }
  }
  const names = (h, period) => state.goals.filter((g) => !g.done && g.horizon === h && g.period === period).map((g) => g.title).join(', ').slice(0, 300);
  const month = names('month', day.slice(0, 7));
  if (month) return { title: 'Hogy állsz a havi céljaiddal?', body: month };
  const year = names('year', day.slice(0, 4));
  if (year) return { title: 'Mit teszel ebben a hónapban az éves célodért?', body: year };
  return { title: 'Mi legyen a célod erre a hónapra?', body: 'Írd be most, amíg eszedbe jut.' };
}

// Minden értesítés (from, until] között, időrendben. A szövegben nincs „ma” vagy „holnap”, mert előre készül.
export function buildPlan(state, from, until) {
  const plan = [];
  const label = (due, time) => toDate(due).toLocaleDateString('hu-HU', { month: 'long', day: 'numeric', weekday: 'long' }) + (time ? `, ${time}` : '');
  const each = (type, title, body, skip = () => false) => {
    for (const x of state[type]) {
      if (!x.remind || skip(x)) continue;
      let due = x.due;
      for (let i = 0; due && i < 60; i++, due = nextDue(due, x.repeat, x.day)) {
        const times = reminderTimes({ ...x, due }).filter((t) => t > from && t <= until);
        for (const at of times) plan.push({ at, key: `${x.id}|${+at}`, title: title(x), body: body(x, label(due, x.time)) });
        if (toDate(due) - 8 * 864e5 > until) break;
      }
    }
  };
  each('todos', (x) => x.title, (x, when) => `Határidő: ${when}`);
  each('bills', (x) => `Fizetni: ${x.title}`, (x, when) => `${formatEuro(x.amount)} € · ${when}`);
  each('savings', (x) => `Gyűjtés: ${x.title}`, (x, when) => `Még hiányzik ${formatEuro(x.target - x.saved)} € · ${when}`, (x) => x.saved >= x.target);
  if (state.nudge) {
    for (const n of state.nudges) if (n.at > from && n.at <= until) plan.push({ at: new Date(n.at), key: `heti|${n.at}`, ...nudgeText(state, n) });
  }
  return plan.sort((a, b) => a.at - b.at).slice(0, 500);
}

/* ---- Edzésterv: A és B hét felváltva ---- */
export const weekType = (weekA, day) => (Math.round(daysBetween(monday(weekA), monday(day)) / 7) % 2 === 0 ? 'A' : 'B');
export const byWeekday = (a, b) => (a.day || 8) - (b.day || 8);

// Beillesztett terv: üres sor választja el az edzéseket, az első sor a név, a többi a gyakorlat.
// Az „A hét” / „B hét” sor onnantól átvált a másik hétre, a név eleji napot felismerjük.
export function parseWorkouts(text, week = 'A') {
  const names = ['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'];
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^([ab])[\s.-]*hét\s*:?$/i.exec(line);
    if (head) { week = head[1].toUpperCase(); cur = null; } else if (!line) cur = null;
    else if (cur) cur.lines.push(line);
    else {
      const day = names.findIndex((n) => line.toLowerCase().startsWith(n)) + 1;
      const rest = day ? line.slice(names[day - 1].length).replace(/^[\s:.,–-]+/, '') : line;
      cur = { week, day, title: (rest || line).slice(0, 200), lines: [] };
      out.push(cur);
    }
  }
  return out.map(({ lines, ...w }) => ({ ...w, note: lines.join('\n').slice(0, 4000) }));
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
    for (const m of it.remind ? it.remind.split('+') : []) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(it.title)}`,
        `TRIGGER:-PT${Number(m)}M`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

const WEEK_A = '2026-12-21'; // egy A hét hétfője

/* ---- Állapot és biztonsági mentés ---- */
export const emptyState = () => ({
  version: 1, goals: [], ideas: [], todos: [], bills: [], savings: [], payments: [],
  rules: 2, nudge: true, nudges: [],
  workouts: [], trainLog: [], weekA: WEEK_A,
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
  // 2-es szabály: a havi számla nem szól, a többi korábbi alapértéke 1 hét + 1 nap lett.
  const billRules = (b) => {
    if (raw.rules === 2 || b.remind !== '1440') return b;
    return { ...b, remind: defaultRemind(b.repeat) };
  };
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
    bills: list(raw.bills, (b) => ({ id: id(b.id), title: str(b.title, 200), amount: num(b.amount), ...billRules(timed(b)) })).filter((b) => b.due),
    savings: list(raw.savings, (s) => ({
      id: id(s.id), title: str(s.title, 200), target: num(s.target), saved: num(s.saved), ...timed(s), repeat: '',
    })),
    payments: list(raw.payments, (p) => ({ id: id(p.id), title: str(p.title, 200), amount: num(p.amount), date: date(p.date) })).filter((p) => p.date),
    workouts: list(raw.workouts, (w) => ({
      id: id(w.id), title: str(w.title, 200), note: str(w.note, 4000), week: one(w.week, ['A', 'B']),
      day: Number.isInteger(w.day) && w.day >= 1 && w.day <= 7 ? w.day : 0,
    })),
    trainLog: list(raw.trainLog, (l) => ({ week: date(l.week), done: Array.isArray(l.done) ? l.done.filter((x) => typeof x === 'string') : [] })).filter((l) => l.week),
    weekA: date(raw.weekA) || WEEK_A,
    rules: 2, nudge: raw.nudge !== false,
    nudges: list(raw.nudges, (n) => ({ at: Number.isSafeInteger(n.at) ? n.at : 0, idea: n.idea === true })).filter((n) => n.at > 0),
  };
}
