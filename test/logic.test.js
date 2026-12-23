import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

test('a hó végi ismétlődés visszatér az eredeti napra', () => {
  const feb = L.nextDue('2027-01-31', 'monthly', 31);
  assert.equal(feb, '2027-02-28');
  assert.equal(L.nextDue(feb, 'monthly', 31), '2027-03-31');
  assert.equal(L.nextDue('2028-02-29', 'yearly', 29), '2029-02-28');
  assert.equal(L.nextDue('2026-12-15', 'monthly', 15), '2027-01-15');
});
test('elmaradt ismétlődő teendő a jövőbe ugrik', () => {
  assert.equal(L.nextDueAfter({ due: '2026-12-01', repeat: 'weekly', day: 1 }, '2026-12-23'), '2026-12-29');
  assert.equal(L.nextDueAfter({ due: '2026-12-01', repeat: '' }, '2026-12-23'), null);
});
test('30 napos kiadás ismétlődésekkel', () => {
  const bills = [
    { due: '2026-12-10', repeat: 'monthly', day: 10, amount: 100 },
    { due: '2026-12-28', repeat: '', amount: 50 },
    { due: '2027-06-01', repeat: '', amount: 999 },
  ];
  assert.equal(L.totalDue(bills, '2027-01-22'), 250);
});
test('havi félretennivaló', () => {
  assert.equal(L.monthlyNeed({ target: 120000, saved: 20000, due: '2027-04-23' }, '2026-12-23'), 25000);
  assert.equal(L.monthlyNeed({ target: 100, saved: 0, due: '2026-12-24' }, '2026-12-23'), 100);
  assert.equal(L.monthlyNeed({ target: 100, saved: 200, due: '2027-12-24' }, '2026-12-23'), 0);
});
test('euróösszeg beolvasása és kiírása', () => {
  for (const [text, n] of [['12,50', 12.5], ['12.50', 12.5], ['12,5 €', 12.5], ['1 250', 1250], ['1.250', 1250], ['1.250,50', 1250.5], ['€20', 20], ['0,99', 0.99]]) {
    assert.equal(L.parseAmount(text), n, text);
  }
  for (const bad of ['-5', '', 'abc', '1.2.3', '12,505', '1,2,3']) assert.ok(Number.isNaN(L.parseAmount(bad)), bad);
  for (const n of [0.99, 12.5, 1250, 12500.05, 1234567.89]) assert.equal(L.parseAmount(L.formatEuro(n)), n);
  assert.equal(L.formatEuro(12.5), '12,50');
});
test('centek nem csúsznak el', () => {
  assert.equal(L.totalDue([{ due: '2026-12-10', amount: 0.1 }, { due: '2026-12-10', amount: 0.2 }], '2026-12-31'), 0.3);
  assert.equal(L.monthlyNeed({ target: 100, saved: 0, due: '2027-03-23' }, '2026-12-23'), 33.34);
  assert.equal(L.cleanState({ version: 1, bills: [{ title: 'x', due: '2026-12-10', amount: 12.5 }] }).bills[0].amount, 12.5);
});
test('emlékeztető időpontja', () => {
  assert.deepEqual(L.reminderTimes({ due: '2026-12-24', time: '10:00', remind: '1440' }), [new Date(2026, 11, 23, 10)]);
  assert.deepEqual(L.reminderTimes({ due: '2026-12-24', remind: '10080+1440' }), [new Date(2026, 11, 17, 9), new Date(2026, 11, 23, 9)]);
  assert.deepEqual(L.reminderTimes({ due: '2026-12-24', remind: '' }), []);
});
test('heti értesítés: 9:00-21:30, legalább 4 nap különbség, havonta egy ötlet', () => {
  for (let run = 0; run < 200; run++) {
    const now = new Date(2026, 11, 1 + (run % 28), 15);
    const first = L.extendNudges([], now), n = first.map((x) => new Date(x.at));
    assert.ok(n.length >= 25 && n.length <= 27, String(n.length));
    const perMonth = {};
    n.forEach((d, i) => {
      const min = d.getHours() * 60 + d.getMinutes();
      assert.ok(min >= 540 && min <= 1290 && d > now);
      if (i) assert.ok(L.daysBetween(L.ymd(n[i - 1]), L.ymd(d)) >= 4);
      if (first[i].idea) perMonth[L.ymd(d).slice(0, 7)] = (perMonth[L.ymd(d).slice(0, 7)] || 0) + 1;
    });
    for (const m of ['2027-01', '2027-02', '2027-03', '2027-04']) assert.equal(perMonth[m], 1);
    // Másnap nem sorsoljuk újra, egy héttel később csak a vége bővül.
    const later = L.extendNudges(first, new Date(+now + 7 * 864e5));
    assert.deepEqual(later.slice(0, first.length), first);
    assert.ok(later.length <= first.length + 2);
  }
});
test('értesítési terv', () => {
  const s = L.cleanState({
    version: 1, rules: 2, nudge: true,
    goals: [{ title: 'Edzés', horizon: 'month', period: '2027-01' }, { title: 'Angol', horizon: 'year', period: '2027' }],
    ideas: [{ title: 'Autómosó', note: '', created: '2026-12-23' }],
    bills: [{ id: 'b', title: 'Biztosítás', amount: 320.5, due: '2027-01-20', repeat: 'yearly', remind: '10080+1440' }, { title: 'Lakbér', amount: 850, due: '2027-01-05', repeat: 'monthly', remind: '' }],
    todos: [{ title: 'Kész', done: true, due: '2027-01-02', remind: '0' }, { title: 'Heti', due: '2027-01-04', repeat: 'weekly', remind: '0' }],
    nudges: [{ at: +new Date(2027, 0, 6, 12), idea: false }, { at: +new Date(2027, 0, 16, 12), idea: true }, { at: +new Date(2027, 1, 3, 12), idea: false }],
  });
  const plan = L.buildPlan(s, new Date(2026, 11, 23), new Date(2027, 1, 28));
  const text = plan.map((p) => `${L.ymd(p.at)} ${p.title} – ${p.body}`);
  assert.ok(text.some((t) => t.startsWith('2027-01-13 Fizetni: Biztosítás – 320,50 €')));
  assert.ok(text.some((t) => t.startsWith('2027-01-19 Fizetni: Biztosítás')));
  assert.ok(!text.some((t) => /Lakbér|Kész/.test(t)));
  assert.equal(text.filter((t) => t.includes('Heti –')).length, 8);
  assert.ok(text.includes('2027-01-06 Hogy állsz a havi céljaiddal? – Edzés'));
  assert.ok(text.some((t) => t.startsWith('2027-01-16 Még érdekel? Autómosó')));
  assert.ok(text.includes('2027-02-03 Mit teszel ebben a hónapban az éves célodért? – Angol'));
});
test('a régi számlák emlékeztetője egyszer igazodik az új szabályhoz', () => {
  const bills = ['monthly', 'yearly', ''].map((repeat) => ({ title: 'x', due: '2027-01-05', repeat, remind: '1440' }));
  const s = L.cleanState({ version: 1, bills });
  assert.deepEqual(s.bills.map((b) => b.remind), ['', '10080+1440', '10080+1440']);
  s.bills[0].remind = '1440';
  assert.equal(L.cleanState(s).bills[0].remind, '1440');
});
test('naptárfájl', () => {
  const ics = L.makeIcs([{ id: 'a', title: 'Lakbér, rezsi; ' + 'ő'.repeat(60), due: '2027-01-31', time: '', repeat: 'monthly', day: 31, remind: '1440' }], new Date());
  assert.match(ics, /DTSTART:20270131T090000\r\n/);
  assert.match(ics, /RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1\r\n/);
  assert.match(ics, /TRIGGER:-PT1440M\r\n/);
  assert.ok(ics.includes('Lakbér\\, rezsi\\; '));
  for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
});
test('mentés ellenőrzése', () => {
  assert.throws(() => L.cleanState({}));
  assert.throws(() => L.cleanState(null));
  const s = L.cleanState({ version: 1, todos: [{ title: 'x', due: '2026-02-31', remind: '60' }, null], bills: [{ title: 'nincs dátum' }] });
  assert.equal(s.todos.length, 1);
  assert.equal(s.todos[0].due, '');
  assert.equal(s.todos[0].remind, '');
  assert.equal(s.bills.length, 0);
  assert.deepEqual(s.ideas, []); // régi mentésben még nincs ötlet
  assert.equal(L.cleanState({ version: 1, ideas: [{ title: 'Autómosó', created: '2026-12-23' }] }).ideas[0].title, 'Autómosó');
  assert.deepEqual(L.cleanState(JSON.parse(JSON.stringify(s))), s);
});
test('A és B hét váltakozik, évfordulón is', () => {
  const types = ['2026-12-21', '2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04', '2026-12-20', '2027-03-29'].map((d) => L.weekType('2026-12-21', d));
  assert.deepEqual(types, ['A', 'A', 'B', 'B', 'A', 'B', 'A']);
});
test('edzésterv beillesztése', () => {
  const w = L.parseWorkouts('A hét\nHétfő – Mell, tricepsz\r\nFekvenyomás 4×8\nTolódzkodás\n\nHát\nEvezés\n\nB hét:\n\nKedd\nGuggolás 5×5\n');
  assert.deepEqual(w, [
    { week: 'A', day: 1, title: 'Mell, tricepsz', note: 'Fekvenyomás 4×8\nTolódzkodás' },
    { week: 'A', day: 0, title: 'Hát', note: 'Evezés' },
    { week: 'B', day: 2, title: 'Kedd', note: 'Guggolás 5×5' },
  ]);
  assert.deepEqual(L.parseWorkouts('\n \n'), []);
  const s = L.cleanState({ version: 1 });
  assert.deepEqual([s.workouts, s.trainLog, s.weekA], [[], [], '2026-12-21']);
});
test('állandó havi kiadás', () => {
  const bills = [{ amount: 850, repeat: 'monthly' }, { amount: 45.9, repeat: 'monthly' }, { amount: 120, repeat: 'yearly' }, { amount: 12, repeat: 'weekly' }, { amount: 999, repeat: '' }];
  assert.deepEqual(L.fixedCosts(bills), { monthly: 895.9, average: 957.9 });
  assert.deepEqual(L.fixedCosts([]), { monthly: 0, average: 0 });
});
