import * as L from './logic.js';
import * as S from './sync.js';

const KEY = 'celtabla', SEEN = 'celtabla-seen';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID();
const today = () => L.ymd(new Date());
const huf = (n) => `<span class="num">${L.formatEuro(n)} €</span>`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const fmt = (s, o) => L.toDate(s).toLocaleDateString('hu-HU', o);

const REMIND = { '': 'Nincs', 0: 'Az időpontban', 60: '1 órával előtte', 1440: '1 nappal előtte', 4320: '3 nappal előtte', 10080: '1 héttel előtte', '10080+1440': '1 héttel és 1 nappal előtte' };
const REPEAT = { '': 'Egyszeri', daily: 'Naponta', weekly: 'Hetente', monthly: 'Havonta', yearly: 'Évente' };
const HORIZON = { month: 'Havi cél', year: 'Éves cél', five: '5 éves terv', ten: '10 éves terv' };
const DAYS = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat'];
const TYPE = { goals: 'cél', ideas: 'ötlet', workouts: 'edzés', todos: 'teendő', bills: 'fizetnivaló', savings: 'félretétel' };
const TABS = {
  today: ['Ma', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19"/>'],
  goals: ['Célok', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01"/>'],
  todos: ['Teendők', '<path d="m3 6 2 2 3-4M3 17l2 2 3-4M12 6h9M12 18h9"/>'],
  money: ['Pénz', '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M15 15h2"/>'],
  training: ['Edzés', '<path d="M7 7v10M4 9.5v5M17 7v10M20 9.5v5M7 12h10"/>'],
  ideas: ['Ötletek', '<path d="M9 18h6M10 21.5h4M8.5 15C6.7 13.8 6 12 6 9.5a6 6 0 0 1 12 0c0 2.5-.7 4.3-2.5 5.5z"/>'],
  settings: ['Beállítások', '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>'],
};

/* ---- Állapot ---- */
let state = L.emptyState();
let tab = 'today';
let broken = false;

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  try { state = L.cleanState(JSON.parse(raw)); } catch {
    // Ne írjuk felül azt, amit nem tudtunk elolvasni.
    localStorage.setItem(`${KEY}-serult`, raw);
    broken = true;
  }
}
const linked = () => S.available && S.info();
const viewer = () => linked()?.role === 'viewer';
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {
    toast('Nem sikerült menteni: betelt vagy le van tiltva a tárhely.');
    return false;
  }
  if (linked() && !viewer()) { S.setInfo({ dirty: true }); pushSoon(); }
  return true;
}
// Módosítás visszavonási lehetőséggel.
function change(fn, message, action) {
  if (viewer()) { toast('Ezen a készüléken csak nézni tudod. Írni a telefonodon lehet.'); return; }
  const before = structuredClone(state);
  fn();
  const ok = save();
  render();
  if (ok && message) {
    toast(message, action || ['Visszavonás', () => { state = before; save(); render(); }]);
  }
}
const find = (type, id) => state[type].find((x) => x.id === id);
const drop = (type, id) => { state[type] = state[type].filter((x) => x.id !== id); };

let toastTimer;
function toast(text, action) {
  const el = $('#toast');
  el.replaceChildren(Object.assign(document.createElement('span'), { textContent: text }));
  if (action) {
    const b = Object.assign(document.createElement('button'), { textContent: action[0] });
    b.onclick = () => { el.hidden = true; action[1](); };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
}

/* ---- Megjelenítés ---- */
function when(due, time) {
  const n = L.daysBetween(today(), due);
  const near = { '-1': 'tegnap', 0: 'ma', 1: 'holnap' }[n];
  const year = due.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric';
  const text = near || fmt(due, { year, month: 'short', day: 'numeric', weekday: n > 0 && n < 7 ? 'long' : undefined });
  return cap(text) + (time ? ` ${time}` : '');
}
const meta = (x) => [x.due && when(x.due, x.time), x.repeat && REPEAT[x.repeat].toLowerCase(), x.remind && 'emlékeztetővel'].filter(Boolean).join(' · ');
const isLate = (x) => !x.done && x.due && (x.due < today() || (x.due === today() && x.time && L.toDate(x.due, x.time) < new Date()));
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.time || '99').localeCompare(b.time || '99');
const check = (act, id, done, label, extra = '') =>
  `<button class="check" role="checkbox" aria-checked="${done}" aria-label="${esc(label)}" data-act="${act}" data-id="${esc(id)}" ${extra}><i></i></button>`;

function row(type, x) {
  const act = { todos: 'todo', bills: 'pay' }[type];
  const label = type === 'bills' ? `Kifizetve: ${x.title}` : x.title;
  const small = meta(x);
  return `<li class="row ${x.done ? 'done' : ''}">
    ${act ? check(act, x.id, !!x.done, label) : ''}
    <button class="open" data-act="edit" data-type="${type}" data-id="${esc(x.id)}"><b>${esc(x.title)}</b>
      ${small ? `<small class="${isLate(x) ? 'late' : ''}">${esc(small)}${isLate(x) ? ' · lejárt' : ''}</small>` : ''}</button>
    ${type === 'bills' ? huf(x.amount) : ''}
    ${type === 'savings' ? huf(Math.max(0, x.target - x.saved)) : ''}</li>`;
}
const list = (type, items) => `<ul class="list">${items.map((x) => row(type, x)).join('')}</ul>`;
const empty = (t) => `<p class="empty">${t}</p>`;
const add = (type, text = 'Új', extra = '') => `<button class="btn text" data-act="new" data-type="${type}" ${extra} aria-label="Új ${TYPE[type]}">+ ${text}</button>`;
const sec = (title, body, button = '') => `<section><div class="sec"><h2>${title}</h2>${button}</div>${body}</section>`;

function periodLabel(g) {
  if (g.horizon === 'month') return cap(fmt(`${g.period}-01`, { year: 'numeric', month: 'long' }));
  return g.horizon === 'year' ? g.period : `${g.period}-ig`;
}
function goalCard(g) {
  const n = g.steps.filter((s) => s.done).length;
  const late = L.goalLate(g, new Date());
  return `<article class="card ${g.done ? 'done' : ''}">
    <div class="top">${check('goal', g.id, g.done, g.title)}
      <div><h3>${esc(g.title)}</h3><p class="sub ${late ? 'late' : ''}">${esc(periodLabel(g))}${late ? ' · lejárt' : ''}${g.steps.length ? ` · ${n}/${g.steps.length} lépés` : ''}</p></div>
      <button class="btn text" data-act="edit" data-type="goals" data-id="${esc(g.id)}" aria-label="${esc(g.title)} szerkesztése">Szerkesztés</button></div>
    ${g.steps.length ? `<progress max="${g.steps.length}" value="${n}" aria-label="Haladás"></progress>` : ''}
    ${g.note ? `<p class="note sub">${esc(g.note)}</p>` : ''}
    ${g.done ? '' : `<ul class="steps">${g.steps.map((s) => `<li class="${s.done ? 'is-done' : ''}">${check('step', g.id, s.done, s.text, `data-step="${esc(s.id)}"`)}<span>${esc(s.text)}</span>
      <button class="x" data-act="delstep" data-id="${esc(g.id)}" data-step="${esc(s.id)}" aria-label="${esc(s.text)} törlése">×</button></li>`).join('')}</ul>
    <form class="quick" data-form="step" data-id="${esc(g.id)}"><input name="text" maxlength="200" placeholder="Következő lépés" aria-label="Új lépés ehhez: ${esc(g.title)}" autocomplete="off" required><button class="btn">Hozzáad</button></form>
    ${late ? `<button class="btn text" data-act="moveon" data-id="${esc(g.id)}">Átviszem a mostani időszakra</button>` : ''}`}
  </article>`;
}

// day: 1 = hétfő … 7 = vasárnap, 0 = bármikor
const dayName = (d) => (d ? cap(DAYS[d % 7]) : 'Bármikor');
const weekLog = (week) => state.trainLog.find((l) => l.week === week)?.done || [];
const weekRange = (m) => `${fmt(m, { month: 'short', day: 'numeric' })} – ${fmt(L.addDays(m, 6), { month: 'short', day: 'numeric' })}`;
function workoutCard(w, tick) {
  const done = tick && weekLog(L.monday(today())).includes(w.id);
  return `<article class="card ${done ? 'done' : ''}"><div class="top ${tick ? '' : 'plain'}">${tick ? check('train', w.id, done, `Megvolt: ${w.title}`) : ''}
    <div><h3>${esc(w.title)}</h3><p class="sub">${dayName(w.day)}${done ? ' · megvolt' : ''}</p></div>
    <button class="btn text" data-act="edit" data-type="workouts" data-id="${esc(w.id)}" aria-label="${esc(w.title)} szerkesztése">Szerkesztés</button></div>
    ${w.note ? `<p class="note">${esc(w.note)}</p>` : ''}</article>`;
}

const views = {
  training() {
    const m = L.monday(today()), type = L.weekType(state.weekA, m), other = type === 'A' ? 'B' : 'A';
    const of = (k) => state.workouts.filter((w) => w.week === k).sort(L.byWeekday);
    const now = of(type), next = of(other), n = now.filter((w) => weekLog(m).includes(w.id)).length;
    const past = state.trainLog.filter((l) => l.week < m && l.done.length).sort((a, b) => b.week.localeCompare(a.week)).slice(0, 12);
    return `<header class="head"><h1>Edzés</h1><button class="btn" data-act="pasteplan">Terv beillesztése</button></header>
      <div class="cols"><div>
      ${sec(`Ez a hét: ${type} hét`, `<div class="between sub"><span>${esc(weekRange(m))}</span>${now.length ? `<span>${n}/${now.length} edzés megvolt</span>` : ''}</div>
        ${now.length ? `<progress max="${now.length}" value="${n}" aria-label="Heti edzések"></progress>${now.map((w) => workoutCard(w, true)).join('')}` : `<br>${empty(`Az ${type} hétre még nincs edzés.`.replace('Az B', 'A B'))}`}
        <button class="btn text" data-act="swapweek">Ez a hét inkább ${other} hét</button>`, add('workouts', 'Edzés', `data-horizon="${type}"`))}
      </div><div>
      ${sec(`Jövő hét: ${other} hét`, next.map((w) => workoutCard(w, false)).join('') || empty('Erre a hétre még nincs edzés.'), add('workouts', 'Edzés', `data-horizon="${other}"`))}
      ${past.length ? `<details data-key="w"><summary>Korábbi hetek</summary><ul class="list">${past.map((l) => `<li class="row"><div class="open"><b>${esc(weekRange(l.week))}</b><small>${L.weekType(state.weekA, l.week)} hét</small></div><span class="num">${l.done.length} edzés</span></li>`).join('')}</ul></details>` : ''}
      </div></div>`;
  },
  today() {
    const t = today(), soon = L.addDays(t, 7);
    const pick = (from, to) => ['todos', 'bills', 'savings'].flatMap((type) => state[type]
      .filter((x) => x.due && !x.done && x.due > from && x.due <= to && !(type === 'savings' && x.saved >= x.target))
      .map((x) => ({ type, x }))).sort((a, b) => byDue(a.x, b.x));
    const show = (items) => `<ul class="list">${items.map((i) => row(i.type, i.x)).join('')}</ul>`;
    const now = pick('', t), next = pick(t, soon);
    const month = state.goals.filter((g) => g.horizon === 'month' && g.period === t.slice(0, 7));
    const train = state.workouts.filter((w) => w.day === (L.toDate(t).getDay() || 7) && w.week === L.weekType(state.weekA, t));
    const over = state.goals.filter((g) => g.horizon === 'month' && L.goalLate(g, new Date()));
    return `<header class="head"><h1>${cap(fmt(t, { month: 'long', day: 'numeric', weekday: 'long' }))}</h1>
      <button class="gear" data-tab="settings" aria-label="Beállítások"><svg viewBox="0 0 24 24" aria-hidden="true">${TABS.settings[1]}</svg></button></header>
      ${broken ? '<p class="empty late">A korábbi adataidat nem sikerült beolvasni. Egy másolatot megőriztünk belőlük ezen a készüléken; ha van biztonsági mentésed, a Beállításokban visszatöltheted.</p><br>' : ''}
      ${over.length ? sec('Lezárult a hónap', over.map((g) => `<article class="card"><h3>${esc(g.title)}</h3><p class="sub">${esc(periodLabel(g))}. Mi legyen vele?</p>
        <div class="actions"><button class="btn main" data-act="moveon" data-id="${esc(g.id)}">Átviszem</button><button class="btn" data-act="goal" data-id="${esc(g.id)}">Elértem</button><button class="btn" data-act="letgo" data-id="${esc(g.id)}">Elengedem</button></div></article>`).join('')) : ''}
      ${train.length ? sec('Mai edzés', train.map((w) => workoutCard(w, true)).join('')) : ''}
      <div class="cols"><div>
      ${sec('Mára', now.length ? show(now) : empty('Mára nincs semmi. Jöhet valami a havi célodból.'), add('todos', 'Teendő'))}
      ${sec('A következő 7 nap', next.length ? show(next) : empty('A héten még nincs teendő vagy fizetnivaló.'))}
      </div><div>
      ${sec('E havi célok', month.map(goalCard).join('') || empty('Mit szeretnél elérni ebben a hónapban?'), add('goals', 'Cél', 'data-horizon="month"'))}
      </div></div>`;
  },
  goals() {
    const now = new Date();
    const hint = {
      month: 'Mit szeretnél elérni ebben a hónapban?', year: 'Mi legyen meg az év végéig?',
      five: 'Hol szeretnél tartani öt év múlva?', ten: 'Milyen életet szeretnél tíz év múlva?',
    };
    const part = (h) => {
      const all = state.goals.filter((g) => g.horizon === h).sort((a, b) => a.period.localeCompare(b.period));
      const open = all.filter((g) => !g.done), done = all.filter((g) => g.done);
      return sec(HORIZON[h], (open.map(goalCard).join('') || empty(hint[h]))
        + (done.length ? `<details data-key="g-${h}"><summary>Elért célok (${done.length})</summary>${done.map(goalCard).join('')}</details>` : ''),
      add('goals', 'Cél', `data-horizon="${h}"`));
    };
    return `<header class="head"><h1>Célok</h1></header>
      <div class="cols"><div>${part('month')}${part('year')}</div><div>${part('five')}${part('ten')}</div></div>`;
  },
  todos() {
    const open = state.todos.filter((x) => !x.done).sort(byDue), done = state.todos.filter((x) => x.done);
    const dated = open.filter((x) => x.due), free = open.filter((x) => !x.due);
    return `<header class="head"><h1>Teendők</h1><button class="btn" data-act="new" data-type="todos">Határidővel</button></header>
      <form class="quick" data-form="todo"><input id="quick-todo" name="title" maxlength="200" placeholder="Mit kell megcsinálni?" aria-label="Új teendő" autocomplete="off" required><button class="btn main">Hozzáad</button></form>
      ${open.length ? '' : empty('Nincs nyitott teendőd. Írd be fent az elsőt.')}
      ${dated.length ? sec('Határidős', list('todos', dated)) : ''}
      ${free.length ? sec('Határidő nélkül', list('todos', free)) : ''}
      ${done.length ? `<details data-key="t"><summary>Elvégezve (${done.length})</summary>${list('todos', done)}<button class="btn danger" data-act="cleardone">Elvégzettek törlése</button></details>` : ''}`;
  },
  money() {
    const t = today(), bills = [...state.bills].sort(byDue), savings = [...state.savings].sort(byDue);
    const paid = state.payments.filter((p) => p.date.slice(0, 7) === t.slice(0, 7));
    const fixed = L.fixedCosts(bills);
    const sum = (a) => a.reduce((s, p) => s + p.amount, 0);
    return `<header class="head"><h1>Pénz</h1></header>
      <div class="sum"><div><span class="sub">Állandó havi kiadás</span><strong>${huf(fixed.monthly)}</strong>${fixed.average !== fixed.monthly ? `<span class="sub">az éves és heti tételekkel átlagosan ${huf(fixed.average)}</span>` : ''}</div>
      <div><span class="sub">Fizetnivaló 30 napon belül</span><strong>${huf(L.totalDue(bills, L.addDays(t, 30)))}</strong></div>
      <div><span class="sub">Félretennivaló havonta</span><strong>${huf(savings.reduce((s, x) => s + L.monthlyNeed(x, t), 0))}</strong></div></div>
      <div class="cols"><div>
      ${sec('Ki kell fizetni', bills.length ? list('bills', bills) : empty('Lakbér, rezsi, biztosítás: írd be, mennyi és mikor esedékes.'), add('bills', 'Tétel'))}
      ${paid.length ? `<details data-key="p"><summary>Ebben a hónapban kifizetve: ${huf(sum(paid))}</summary><ul class="list">${paid.reverse().map((p) => `<li class="row"><div class="open"><b>${esc(p.title)}</b><small>${esc(when(p.date))}</small></div>${huf(p.amount)}</li>`).join('')}</ul></details>` : ''}
      </div><div>
      ${sec('Félre kell tenni', savings.map((s) => {
        const need = L.monthlyNeed(s, t), ready = s.saved >= s.target;
        return `<article class="card"><div class="between"><h3>${esc(s.title)}</h3><span class="sub ${!ready && isLate(s) ? 'late' : ''}">${s.due ? esc(when(s.due)) : ''}</span></div>
          <progress max="${Math.max(1, s.target)}" value="${Math.min(s.saved, s.target)}" aria-label="Összegyűlt"></progress>
          <div class="between sub"><span>${huf(s.saved)} / ${huf(s.target)}</span><span>${ready ? 'Összegyűlt!' : need ? `havi ${huf(need)}` : ''}</span></div>
          <div class="actions">${ready ? '' : `<button class="btn" data-act="deposit" data-id="${esc(s.id)}">Félretettem</button>`}<button class="btn text" data-act="edit" data-type="savings" data-id="${esc(s.id)}">Szerkesztés</button></div></article>`;
      }).join('') || empty('Nyaralás, új laptop, vésztartalék: mire gyűjtesz?'), add('savings', 'Gyűjtés'))}
      </div></div>`;
  },
  ideas() {
    return `<header class="head"><h1>Ötletek</h1></header>
      <form class="quick" data-form="idea"><input id="quick-idea" name="title" maxlength="200" placeholder="Mi jutott eszedbe?" aria-label="Új ötlet" autocomplete="off" required><button class="btn main">Hozzáad</button></form>
      ${[...state.ideas].reverse().map((i) => `<article class="card"><h3>${esc(i.title)}</h3>
        ${i.created ? `<p class="sub">${esc(when(i.created))}</p>` : ''}
        ${i.note ? `<p class="note">${esc(i.note)}</p>` : ''}
        <div class="actions"><button class="btn" data-act="edit" data-type="ideas" data-id="${esc(i.id)}">${i.note ? 'Szerkesztés' : 'Részletek'}</button><button class="btn text" data-act="togoal" data-id="${esc(i.id)}">Cél lesz belőle</button></div></article>`).join('')
        || empty('Írd be, mielőtt elfelejted. Például: autómosó nyitása.')}`;
  },
  settings() {
    const perm = 'Notification' in window ? Notification.permission : 'none';
    const text = {
      granted: 'Be van kapcsolva. Az app akkor tud szólni, amikor nyitva van.',
      denied: 'Le van tiltva. A böngésző vagy a telefon beállításaiban tudod újra engedélyezni.',
      default: 'Még nincs engedélyezve.',
      none: 'Itt nem érhető el. iPhone-on előbb tedd ki az appot a főképernyőre, és onnan nyisd meg.',
    }[perm];
    const info = linked();
    const nudge = viewer() ? '' : `<div class="card"><label class="inline"><input type="checkbox" name="nudge" ${state.nudge ? 'checked' : ''}> Heti egy értesítés a céljaimról</label><p class="sub">Véletlen időben, 9:00 és 21:30 között. Havonta egyszer egy régebbi ötleted jön helyette.</p></div>`;
    const local = `<div class="card"><p>${text}</p>${perm === 'default' ? '<div class="actions"><button class="btn main" data-act="notify">Értesítések engedélyezése</button></div>' : ''}</div>`;
    const calendarCard = `<div class="card"><h3>Hogy bezárt appnál is szóljon</h3><p class="sub">Tedd át az emlékeztetőket a telefonod naptárába. Ha később módosítasz valamit, tedd át újra.</p>
        <div class="actions"><button class="btn" data-act="icsall">Összes emlékeztető a naptárba</button></div></div>`;
    const off = `<div class="card"><h3>Bezárt appnál is szóljon</h3><p class="sub">Az adataid titkosítva kerülnek a szerverre, és csak a saját kódoddal olvashatók.</p>
        ${perm === 'none' ? `<p>${text}</p>` : ''}
        <div class="actions">${perm === 'none' ? '' : '<button class="btn main" data-act="syncstart">Bekapcsolom ezen a telefonon</button>'}<button class="btn" data-act="syncjoin">Van már kódom</button></div></div>`;
    const on = () => `<div class="card"><h3>${info.role === 'viewer' ? 'Ezen a készüléken csak nézed' : 'Be van kapcsolva'}</h3>
        <p class="sub">${esc(syncStatus())}</p>
        ${info.role !== 'viewer' && perm !== 'granted' ? `<p class="late">${perm === 'default' ? 'Az értesítések még nincsenek engedélyezve.' : text}</p>` : ''}
        <div class="actions">${info.role === 'viewer' ? '<button class="btn" data-act="syncnow">Frissítés</button>' : perm === 'default' ? '<button class="btn main" data-act="notify">Értesítések engedélyezése</button>' : '<button class="btn" data-act="synctest">Próbaértesítés</button>'}<button class="btn" data-act="synccode">Kód megmutatása</button><button class="btn text danger" data-act="syncoff">Kikapcsolás</button></div></div>`;
    return `<header class="head"><h1>Beállítások</h1></header><div class="cols"><div>
      ${sec('Értesítések', !S.available ? local + calendarCard + nudge : info ? on() + nudge : off + nudge)}
      </div><div>
      ${sec('Telepítés', `<div class="card">${installEvent ? '<div class="actions"><button class="btn main" data-act="install">Telepítés erre a készülékre</button></div><br>' : ''}
        <p><b>iPhone:</b> Safari, Megosztás gomb, Főképernyőhöz adás.</p><br><p><b>Android:</b> Chrome, ⋮ menü, Telepítés.</p><br><p><b>MacBook:</b> Safari, Fájl menü, Hozzáadás a Dockhoz. Chrome-ban a címsor végén lévő telepítés ikon.</p></div>`)}
      ${sec('Adatok', `<div class="card"><p>${info ? 'Az adataid ezen a készüléken és titkosítva a szerveren vannak.' : 'Minden adatod csak ezen a készüléken van.'}</p>
        <div class="actions"><button class="btn" data-act="export">Mentés fájlba</button>${viewer() ? '' : '<button class="btn" data-act="import">Visszatöltés</button>'}</div></div>`)}
      </div></div>`;
  },
};

function render() {
  document.body.classList.toggle('viewer', !!viewer());
  const open = new Set([...document.querySelectorAll('details[open]')].map((d) => d.dataset.key));
  $('#nav').innerHTML = `<div class="brand"><img src="icons/icon.svg" alt="">Céltábla</div>${Object.entries(TABS).map(([k, [name, svg]]) =>
    `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>${name}</button>`).join('')}`;
  $('#main').innerHTML = views[tab]();
  document.querySelectorAll('details').forEach((d) => { d.open = open.has(d.dataset.key); });
}
function go(name) {
  tab = name in TABS ? name : 'today';
  render();
  scrollTo(0, 0);
}

/* ---- Űrlapok ---- */
const options = (map, value) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === String(value) ? 'selected' : ''}>${esc(v)}</option>`).join('');
const field = (label, html) => `<label class="f">${label}${html}</label>`;
const amount = (name, label, v) => field(label, `<input name="${name}" inputmode="decimal" autocomplete="off" value="${v === undefined ? '' : L.formatEuro(v)}" required>`);

function periodOptions(h, value) {
  const now = new Date(), y = now.getFullYear();
  const vals = h === 'month'
    ? Array.from({ length: 12 }, (_, i) => L.ymd(new Date(y, now.getMonth() + i, 1)).slice(0, 7))
    : Array.from({ length: h === 'year' ? 5 : 11 }, (_, i) => String(y + i));
  if (value && !vals.includes(value)) vals.unshift(value);
  return vals.map((v) => `<option ${v === (value || L.goalPeriod(h, now)) ? 'selected' : ''} value="${v}">${esc(periodLabel({ horizon: h, period: v }))}</option>`).join('');
}

function dialog(title, body, onsubmit, { remove, submit = 'Mentés' } = {}) {
  const d = $('#dialog');
  d.innerHTML = `<h2 id="dialog-title">${esc(title)}</h2><form method="dialog" novalidate>${body}<p class="late" role="alert" hidden></p>
    <div class="actions">${remove ? '<button type="button" class="btn danger" data-x="remove">Törlés</button>' : ''}<button type="button" class="btn" data-x="close">Mégse</button><button class="btn main">${submit}</button></div></form>`;
  const form = d.querySelector('form'), error = form.querySelector('[role=alert]');
  form.onsubmit = (e) => {
    e.preventDefault();
    const problem = onsubmit(Object.fromEntries(new FormData(form)));
    if (typeof problem === 'string') { error.textContent = problem; error.hidden = false; } else d.close();
  };
  d.onclick = (e) => {
    const x = e.target.dataset.x;
    if (x === 'close') d.close();
    if (x === 'remove') { d.close(); remove(); }
  };
  d.showModal();
  return form;
}

// idea: ebből az ötletből lesz cél; mentéskor az ötlet átkerül a célok közé.
function openForm(type, item, horizon = 'month', idea = null) {
  const x = item || idea || {};
  let body = field(type === 'goals' ? 'Mi a cél?' : type === 'ideas' ? 'Mi az ötlet?' : type === 'workouts' ? 'Mi az edzés neve?' : type === 'savings' ? 'Mire gyűjtesz?' : type === 'bills' ? 'Mit kell kifizetni?' : 'Mi a teendő?',
    `<input name="title" maxlength="200" value="${esc(x.title || '')}" autocomplete="off" autofocus required>`);
  if (type === 'goals') {
    const h = x.horizon || horizon;
    body += `<div class="two">${field('Időtáv', `<select name="horizon">${options(HORIZON, h)}</select>`)}
      ${field('Meddig?', `<select name="period">${periodOptions(h, x.period)}</select>`)}</div>
      ${field('Jegyzet', `<textarea name="note" maxlength="2000" placeholder="Miért fontos? Miből látod, hogy sikerült?">${esc(x.note || '')}</textarea>`)}`;
  } else if (type === 'workouts') {
    body += `<div class="two">${field('Melyik hét?', `<select name="week">${options({ A: 'A hét', B: 'B hét' }, x.week || horizon)}</select>`)}
      ${field('Nap', `<select name="day">${[0, 1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}" ${d === (x.day || 0) ? 'selected' : ''}>${dayName(d)}</option>`).join('')}</select>`)}</div>
      ${field('Gyakorlatok', `<textarea name="note" rows="8" maxlength="4000" placeholder="Fekvenyomás 4×8&#10;Evezés 4×10">${esc(x.note || '')}</textarea>`)}`;
  } else if (type === 'ideas') {
    body += field('Részletek', `<textarea name="note" rows="6" maxlength="2000" placeholder="Hol, kinek, mennyiből? Mi lenne az első lépés?">${esc(x.note || '')}</textarea>`);
  } else {
    if (type === 'bills') body += amount('amount', 'Összeg (€)', x.amount);
    if (type === 'savings') body += `<div class="two">${amount('target', 'Cél (€)', x.target)}${amount('saved', 'Már megvan (€)', x.saved ?? 0)}</div>`;
    const date = field(type === 'bills' ? 'Esedékes' : type === 'savings' ? 'Mikorra kell?' : 'Határidő', `<input type="date" name="due" min="2000-01-01" max="2099-12-31" value="${x.due || ''}">`);
    const remind = field('Emlékeztető', `<select name="remind">${options(REMIND, x.remind ?? (type === 'bills' ? L.defaultRemind('') : ''))}</select>`);
    body += `<div class="two">${date}${field('Időpont', `<input type="time" name="time" value="${x.time || ''}">`)}</div>`;
    body += type === 'savings' ? remind : `<div class="two">${remind}${field('Ismétlődés', `<select name="repeat">${options(REPEAT, x.repeat || '')}</select>`)}</div>`;
  }
  const form = dialog(item ? `${cap(TYPE[type])} szerkesztése` : `Új ${TYPE[type]}`, body, (v) => {
    const title = v.title.trim();
    if (!title) return 'Írj be egy megnevezést.';
    const data = { ...v, title };
    for (const [k, label] of [['amount', 'összeget'], ['target', 'célösszeget'], ['saved', 'félretett összeget']]) {
      if (!(k in v)) continue;
      data[k] = L.parseAmount(v[k]);
      if (Number.isNaN(data[k]) || (k !== 'saved' && !data[k])) return `Számmal add meg a(z) ${label}, például 12,50.`;
    }
    if (type === 'workouts') data.day = Number(v.day);
    if ('due' in v) {
      if (type === 'bills' && !v.due) return 'Add meg, mikor esedékes.';
      if (!v.due && (v.remind || v.repeat || v.time)) return 'Időponthoz, emlékeztetőhöz és ismétlődéshez dátum is kell.';
      if (v.due && !/^20\d\d-/.test(v.due)) return 'Ellenőrizd a dátumot.';
      // Ha a dátum nem változott, az eredeti nap (pl. 31.) maradjon meg.
      data.day = item && item.due === v.due ? item.day : Number(v.due.slice(8)) || 0;
    }
    const id = item ? item.id : uid();
    change(() => {
      if (item) Object.assign(find(type, id), data);
      else state[type].push({ id, ...(type === 'goals' && { done: false, steps: [] }), ...(type === 'todos' && { done: false }), ...(type === 'savings' && { repeat: '' }), ...data });
      if (idea) drop('ideas', idea.id);
    }, idea ? 'Átkerült a célok közé' : 'Mentve', data.remind && !S.available ? ['Naptárba is', () => calendar([entry(type, find(type, id))])] : undefined);
    if (data.remind) checkReminders();
  }, { remove: item && (() => change(() => drop(type, item.id), 'Törölve')) });
  if (type === 'bills' && !item) {
    // Új tételnél az ismétlődés dönti el, szóljon-e, amíg kézzel át nem állítod.
    let touched = false;
    form.remind.onchange = () => { touched = true; };
    form.repeat.onchange = () => { if (!touched) form.remind.value = L.defaultRemind(form.repeat.value); };
  }
  if (type === 'goals') form.horizon.onchange = () => { form.period.innerHTML = periodOptions(form.horizon.value); };
}

/* ---- Naptár, fájlok ---- */
function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const entry = (type, x) => ({
  ...x, title: type === 'bills' ? `Fizetni: ${x.title} (${L.formatEuro(x.amount)} €)` : type === 'savings' ? `Meg kell lennie: ${x.title}` : x.title,
});
const calendar = (items) => download('celtabla.ics', 'text/calendar;charset=utf-8', L.makeIcs(items, new Date()));
const reminders = () => ['todos', 'bills', 'savings'].flatMap((type) => state[type]
  .filter((x) => L.reminderTimes(x).length && !(type === 'savings' && x.saved >= x.target)).map((x) => entry(type, x)));

function exportAll() {
  const items = reminders();
  if (items.length) calendar(items);
  else toast('Még nincs emlékeztetős tételed.');
}
function importFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    try {
      const next = L.cleanState(JSON.parse(await input.files[0].text()));
      const n = next.goals.length + next.ideas.length + next.workouts.length + next.todos.length + next.bills.length + next.savings.length;
      dialog('Visszatöltés', `<p>A mentésben ${n} tétel van. Ezek lecserélik mindazt, ami most ezen a készüléken van.</p>`,
        () => { broken = false; change(() => { state = next; }, 'Visszatöltve'); }, { submit: 'Lecserélés' });
    } catch { toast('Ezt a fájlt nem lehet visszatölteni. Céltábla-mentést válassz.'); }
  };
  input.click();
}

/* ---- Értesítések nyitott app mellett ---- */
let checking = false;
async function checkReminders() {
  if (checking || linked() || !('Notification' in window) || Notification.permission !== 'granted') return;
  checking = true;
  try {
    const now = new Date();
    let seen;
    try { seen = new Set(JSON.parse(localStorage.getItem(SEEN)) || []); } catch { seen = new Set(); }
    const due = L.buildPlan(state, new Date(now - 864e5), now);
    // Egy napnál régebbi emlékeztetővel már nem zavarunk, a Ma oldalon úgyis látszik.
    const fresh = due.filter((x) => !seen.has(x.key));
    if (!fresh.length) return;
    const reg = await navigator.serviceWorker.ready;
    const show = fresh.length > 3
      ? [{ title: `${fresh.length} emlékeztetőd van`, body: fresh.map((x) => x.title).join(', '), key: 'csoport' }] : fresh;
    for (const x of show) await reg.showNotification(x.title, { body: x.body, tag: x.key, icon: 'icons/icon-192.png' });
    fresh.forEach((x) => seen.add(x.key));
    localStorage.setItem(SEEN, JSON.stringify([...seen].slice(-300)));
  } finally { checking = false; }
}

/* ---- Szinkron ---- */
function refreshNudges() {
  if (viewer()) return;
  const next = L.extendNudges(state.nudges, new Date());
  if (JSON.stringify(next) === JSON.stringify(state.nudges)) return;
  state.nudges = next;
  save();
}
const horizon = () => L.buildPlan(state, new Date(), new Date(Date.now() + 182 * 864e5));
let pushTimer, syncing = null, syncError = '';
function pushSoon() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => sync(), 1500);
}
function syncStatus() {
  if (syncError) return syncError;
  const i = S.info();
  return i.dirty ? 'Feltöltésre vár' : `Utoljára frissítve: ${new Date(i.synced).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
}
const showStatus = () => { if (tab === 'settings' && !$('#dialog').open) render(); };

// Fő készülék: feltölt, ha van változás, és naponta egyszer. Néző: 5 percenként letölt.
function sync(force) {
  syncing ||= runSync(force).finally(() => { syncing = null; });
  return syncing;
}
async function runSync(force) {
  const i = linked();
  if (!i) return;
  const age = Date.now() - i.synced;
  if (!force && !i.dirty && age < (i.role === 'viewer' ? 3e5 : 864e5)) return;
  try {
    if (i.role === 'viewer') {
      const next = L.cleanState(await S.download());
      if (JSON.stringify(next) !== JSON.stringify(state)) {
        state = next;
        localStorage.setItem(KEY, JSON.stringify(state));
        if (!$('#dialog').open) render();
      }
      S.setInfo({ synced: Date.now() });
    } else {
      refreshNudges();
      S.setInfo({ dirty: false });
      try { await S.upload(state, horizon()); } catch (e) { S.setInfo({ dirty: true }); throw e; }
      S.setInfo({ synced: Date.now() });
    }
    syncError = '';
  } catch (e) {
    if (e.status === 409) {
      // Egy másik készülék átvette az írást; innentől itt csak nézni lehet.
      S.setInfo({ role: 'viewer', dirty: false, synced: 0 });
      toast('Egy másik készüléked lett a fő készülék. Itt mostantól csak nézni tudod.');
    } else if (e.status === 404 || e.status === 403) syncError = 'A szerveren már nincs meg az adatod. Kapcsold ki, majd be újra.';
    else syncError = 'Most nem érhető el a szerver. Magától újrapróbáljuk.';
  }
  showStatus();
}

function showCode(code, title, submit, done) {
  dialog(title, `<p>Ezzel kapod vissza az adataidat, ha elveszik a telefonod, és ezzel nézheted meg őket a MacBookon. Mentsd el a Jelszavak appba. Ha elvész, senki sem tudja pótolni.</p>
    <p class="code">${code}</p><button type="button" class="btn" data-x="copy">Másolás</button>`, done, { submit });
  $('#dialog [data-x=copy]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.textContent = await navigator.clipboard.writeText(code).then(() => 'Másolva', () => 'Jelöld ki, és másold kézzel');
  });
}
async function syncstart() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Az értesítés nincs engedélyezve. A telefon beállításaiban tudod bekapcsolni.'); render(); return; }
  const code = S.newCode();
  showCode(code, 'A helyreállító kódod', 'Elmentettem', () => begin(code));
}
async function begin(code, takeover = false) {
  const device = uid();
  toast('Kapcsolódás…');
  try {
    refreshNudges();
    const r = await S.upload(state, horizon(), { code, device, takeover });
    await S.connect(code, 'writer', device);
    syncError = '';
    toast(r.push ? 'Kész, mostantól bezárt appnál is szólunk.' : 'Az adataid mentve vannak, de az értesítés nem kapcsolódott be. Próbáld a Próbaértesítés gombot.');
  } catch (e) {
    toast(e.status === 403 ? 'Ehhez a szerverhez már tartozik egy kód. Válaszd a „Van már kódom” gombot.' : 'Nem sikerült kapcsolódni. Próbáld újra később.');
  }
  render();
}
function syncjoin() {
  dialog('Van már kódom', `${field('Helyreállító kód', '<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" required>')}
    ${field('Mire használod ezt a készüléket?', '<select name="role"><option value="viewer">Csak nézem rajta (MacBook)</option><option value="writer">Ez az új fő telefonom</option></select>')}
    <p class="sub">Az itteni adatokat lecseréli a szerveren lévő mentés.</p>`, (v) => {
    const code = S.parseCode(v.code);
    if (!code) return 'A kód 25 betűből és számból áll. Ellenőrizd, hogy teljes-e.';
    join(code, v.role);
  }, { submit: 'Kapcsolódás' });
}
async function join(code, role) {
  // Az engedélykérésnek közvetlenül a gombnyomás után kell jönnie.
  if (role === 'writer' && 'Notification' in window) await Notification.requestPermission();
  let next;
  try { next = L.cleanState(await S.download(code)); } catch (e) {
    toast(e.status === 403 || e.status === 404 ? 'Ehhez a kódhoz nem tartozik mentés.' : 'Nem sikerült kapcsolódni. Próbáld újra később.');
    return;
  }
  state = next;
  localStorage.setItem(KEY, JSON.stringify(state));
  if (role === 'writer') return begin(code, true);
  await S.connect(code, 'viewer', uid());
  render();
  toast('Kész, itt mostantól az aktuális adataidat látod.');
}
function syncoff() {
  const watch = viewer();
  dialog('Kikapcsolás', `<p>${watch ? 'Ez a készülék nem frissül tovább. A telefonodon minden marad.' : 'Bezárt appnál nem jön több értesítés, és a szerveren tárolt mentés törlődik. Az adataid ezen a készüléken megmaradnak.'}</p>`, () => {
    clearTimeout(pushTimer);
    S.disconnect(!watch).then(() => { syncError = ''; toast('Kikapcsolva'); render(); }, () => toast('Nem sikerült elérni a szervert, ezért még be van kapcsolva.'));
  }, { submit: 'Kikapcsolom' });
}

/* ---- Események ---- */
const actions = {
  new: (d) => openForm(d.type, null, d.horizon),
  edit: (d) => openForm(d.type, find(d.type, d.id)),
  todo(d) {
    const x = find('todos', d.id);
    const next = !x.done && L.nextDueAfter(x, today());
    change(() => { if (next) x.due = next; else x.done = !x.done; }, next ? `Kész. Legközelebb: ${when(next)}` : x.done ? 'Újra nyitva' : 'Kész');
  },
  pay(d) {
    const x = find('bills', d.id), next = L.nextDue(x.due, x.repeat, x.day);
    change(() => {
      state.payments.push({ id: uid(), title: x.title, amount: x.amount, date: today() });
      if (next) x.due = next; else drop('bills', x.id);
    }, next ? `Kifizetve. Legközelebb: ${when(next)}` : 'Kifizetve');
  },
  goal(d) { const g = find('goals', d.id); change(() => { g.done = !g.done; }, g.done ? 'Újra nyitva' : 'Elérted, gratulálunk!'); },
  step(d) { const s = find('goals', d.id).steps.find((q) => q.id === d.step); change(() => { s.done = !s.done; }); },
  delstep(d) { const g = find('goals', d.id); change(() => { g.steps = g.steps.filter((s) => s.id !== d.step); }, 'Lépés törölve'); },
  train(d) {
    const week = L.monday(today()), was = weekLog(week).includes(d.id);
    change(() => {
      let l = state.trainLog.find((x) => x.week === week);
      if (!l) state.trainLog.push(l = { week, done: [] });
      l.done = was ? l.done.filter((x) => x !== d.id) : [...l.done, d.id];
    }, was ? 'Pipa levéve' : 'Szép munka, megvolt!');
  },
  swapweek() {
    const m = L.monday(today());
    change(() => { state.weekA = L.weekType(state.weekA, m) === 'A' ? L.addDays(m, 7) : m; }, 'A két hét felcserélve');
  },
  pasteplan() {
    dialog('Terv beillesztése', `<p class="sub">Az edzések közé tegyél üres sort. Az első sor az edzés neve, alatta a gyakorlatok. A két hetet külön sorban jelöld: A hét, B hét.</p>
      ${field('Edzésterv', `<textarea name="plan" rows="12" placeholder="A hét&#10;&#10;Hétfő – Mell, tricepsz&#10;Fekvenyomás 4×8&#10;Tolódzkodás 3×12&#10;&#10;B hét&#10;&#10;Kedd – Láb&#10;Guggolás 5×5"></textarea>`)}`, (v) => {
      const found = L.parseWorkouts(v.plan);
      if (!found.length) return 'Illeszd be a terved szövegét.';
      change(() => state.workouts.push(...found.map((w) => ({ id: uid(), ...w }))), `${found.length} edzés hozzáadva`);
    }, { submit: 'Hozzáadás' });
  },
  togoal: (d) => openForm('goals', null, 'year', find('ideas', d.id)),
  letgo: (d) => change(() => drop('goals', d.id), 'Elengedted'),
  moveon(d) { const g = find('goals', d.id); change(() => { g.period = L.goalPeriod(g.horizon, new Date()); }, 'Átvittük'); },
  cleardone: () => change(() => { state.todos = state.todos.filter((x) => !x.done); }, 'Elvégzettek törölve'),
  deposit(d) {
    const s = find('savings', d.id), need = Math.min(L.monthlyNeed(s, today()), s.target - s.saved);
    dialog(s.title, amount('add', 'Mennyit tettél félre? (€)', need || undefined), (v) => {
      const n = L.parseAmount(v.add);
      if (!n) return 'Számmal add meg az összeget, például 12,50.';
      change(() => { s.saved = L.cents(s.saved + n); }, `${L.formatEuro(n)} € félretéve`);
    });
  },
  async notify() { await Notification.requestPermission(); render(); checkReminders(); if (linked()) sync(true); },
  async install() { const e = installEvent; installEvent = null; await e.prompt(); render(); },
  icsall: exportAll,
  // Előbb szinkronizál, hogy egy lejárt feliratkozás is megújuljon.
  synctest: async () => toast(await sync(true).then(S.test).catch(() => false) ? 'Elküldtük. Pár másodpercen belül meg kell jönnie.' : 'Nem sikerült elküldeni. Ellenőrizd a netet és az értesítések engedélyét.'),
  syncnow: () => sync(true),
  syncstart, syncjoin, syncoff,
  synccode: () => showCode(S.info().code, 'Helyreállító kód', 'Kész', () => {}),
  export: () => download(`celtabla-mentes-${today()}.json`, 'application/json', JSON.stringify(state, null, 2)),
  import: importFile,
};
let installEvent = null;

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab],[data-act]');
  if (!b) return;
  if (b.dataset.tab) { location.hash = b.dataset.tab; return; }
  const { act, id, step } = b.dataset;
  actions[act](b.dataset);
  // Újrarajzolás után maradjon a fókusz ugyanazon a gombon.
  if (id && !document.contains(b) && !$('#dialog').open) {
    const again = [...document.querySelectorAll(`[data-act="${act}"]`)].find((x) => x.dataset.id === id && x.dataset.step === step);
    (again || $('#main')).focus({ preventScroll: true });
  }
});
$('#main').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'todo' && v.title.trim()) {
    change(() => state.todos.push({ id: uid(), title: v.title.trim(), done: false, due: '', time: '', remind: '', repeat: '', day: 0 }));
    $('#quick-todo').focus();
  }
  if (f.dataset.form === 'idea' && v.title.trim()) {
    change(() => state.ideas.push({ id: uid(), title: v.title.trim(), note: '', created: today() }), 'Ötlet elmentve');
    $('#quick-idea').focus();
  }
  if (f.dataset.form === 'step' && v.text.trim()) {
    const { id } = f.dataset;
    change(() => find('goals', id).steps.push({ id: uid(), text: v.text.trim(), done: false }));
    [...document.querySelectorAll('[data-form=step]')].find((x) => x.dataset.id === id).elements.text.focus();
  }
});
$('#main').addEventListener('change', (e) => {
  if (e.target.name === 'nudge') change(() => { state.nudge = e.target.checked; }, 'Mentve');
});
addEventListener('hashchange', () => go(location.hash.slice(1)));
addEventListener('storage', (e) => { if (e.key === KEY) { load(); render(); } });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; if (tab === 'settings') render(); });

let shownDay = today();
function wake() {
  checkReminders();
  const typing = document.activeElement?.matches('input, textarea, select');
  sync();
  if (shownDay !== today() && !typing && !$('#dialog').open) { shownDay = today(); render(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
setInterval(wake, 30000);
addEventListener('online', () => sync());

load();
refreshNudges();
go(location.hash.slice(1));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => { checkReminders(); sync(); });
navigator.storage?.persist?.();
