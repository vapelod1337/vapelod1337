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
  assert.equal(+L.reminderAt({ due: '2026-12-24', time: '10:00', remind: '1440' }), +new Date(2026, 11, 23, 10));
  assert.equal(+L.reminderAt({ due: '2026-12-24', remind: '0' }), +new Date(2026, 11, 24, 9));
  assert.equal(L.reminderAt({ due: '2026-12-24', remind: '' }), null);
});
test('heti átnézés legutóbbi időpontja', () => {
  const r = { day: 0, time: '18:00' };
  assert.equal(+L.lastReview(r, new Date(2026, 11, 23, 12)), +new Date(2026, 11, 20, 18));
  assert.equal(+L.lastReview(r, new Date(2026, 11, 20, 17)), +new Date(2026, 11, 13, 18));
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
