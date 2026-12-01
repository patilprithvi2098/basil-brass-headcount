import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReply, reminderDue, allocate, finalReport } from '../lib/rules.js';

const g = (code, o = {}) => ({ id: code, guest_code: code, vip: false, state: 'pending', party_size: 0, dietary: [], reminders: 0, clarified: false, ...o });
const t = (min) => new Date(Date.UTC(2026, 11, 1, 10, min));

test('"will bring my wife" is 2 seats and gets an acknowledgement', () => {
  const r = applyReply(g('G1'), { intent: 'yes', companions: 1, dietary: [{ requirement: 'vegetarian', count: 2 }] }, t(5));
  assert.equal(r.update.party_size, 2);
  assert.equal(r.send, 'ack');
  assert.deepEqual(r.update.first_yes_at, t(5));
});

test('maybe gets one clarification, then counts as not attending', () => {
  const first = applyReply(g('G1'), { intent: 'unclear' });
  assert.equal(first.send, 'clarify');
  const second = applyReply(g('G1', first.update), { intent: 'unclear' });
  assert.equal(second.send, undefined);
  assert.equal(second.update.state, 'no');
});

test('declined and opted-out guests are never emailed again', () => {
  assert.equal(applyReply(g('G1'), { intent: 'no' }).send, undefined);
  assert.equal(applyReply(g('G1'), { intent: 'optout' }).update.state, 'optout');
  assert.equal(applyReply(g('G1', { state: 'optout' }), { intent: 'yes', companions: 0 }).update, undefined);
  const declined = applyReply(g('G1'), { intent: 'no' });
  assert.equal(declined.update.ever_declined, true);
  const changed = applyReply(g('G1', declined.update), { intent: 'yes', companions: 0 });
  assert.equal(changed.update.state, 'yes');
  assert.equal(changed.send, null);
});

test('reminders: at most two, spaced by the gap, never after close', () => {
  const event = { created_at: t(0), gap_min: 15, closes_at: t(45) };
  assert.equal(reminderDue(g('G1'), event, t(10)), null);
  assert.equal(reminderDue(g('G1'), event, t(15)), 'reminder1');
  assert.equal(reminderDue(g('G1', { reminders: 1, last_reminder_at: t(15) }), event, t(29)), null);
  assert.equal(reminderDue(g('G1', { reminders: 1, last_reminder_at: t(15) }), event, t(30)), 'reminder2');
  // a late first reminder (timer outage) still leaves a full gap before the second
  assert.equal(reminderDue(g('G1', { reminders: 1, last_reminder_at: t(28) }), event, t(30)), null);
  assert.equal(reminderDue(g('G1', { reminders: 2 }), event, t(44)), null);
  assert.equal(reminderDue(g('G1', { reminders: 1, last_reminder_at: t(30) }), event, t(45)), null);
  assert.equal(reminderDue(g('G1', { state: 'unclear' }), event, t(20)), null);
});

test('capacity: VIPs first, then reply order; a party that does not fit is waitlisted whole', () => {
  const guests = [
    g('G1', { state: 'yes', party_size: 2, first_yes_at: t(1) }),
    g('G2', { state: 'yes', party_size: 2, first_yes_at: t(2) }), // does not fit after G1 + VIP
    g('G3', { state: 'yes', party_size: 1, first_yes_at: t(3) }), // fits the last seat
    g('G4', { state: 'yes', party_size: 1, first_yes_at: t(9), vip: true }), // late VIP still first
    g('G5', { vip: true }), // silent VIP
    g('G6'), // silent guest
    g('G7', { state: 'unclear' }),
    g('G8', { state: 'optout' }),
  ];
  const f = Object.fromEntries(allocate(guests, 4).map((x) => [x.id, x]));
  assert.deepEqual([f.G4.status, f.G1.status, f.G2.status, f.G3.status], ['ATTENDING', 'ATTENDING', 'WAITLISTED', 'ATTENDING']);
  assert.equal(f.G2.seats, 0);
  assert.deepEqual([f.G5.status, f.G5.escalate], ['NO_REPLY', true]);
  assert.deepEqual([f.G6.status, f.G6.escalate], ['NO_REPLY', false]);
  assert.equal(f.G7.status, 'DECLINED');
  assert.equal(f.G8.status, 'DECLINED');
  assert.equal(Object.values(f).reduce((n, x) => n + x.seats, 0), 4);
});

test('final report has one line per guest, total and dietary counts', () => {
  const guests = [
    g('G002', { state: 'no' }),
    g('G001', { state: 'yes', party_size: 2, first_yes_at: t(1), dietary: [{ requirement: 'Vegetarian', count: 2 }] }),
    g('G010', { state: 'yes', party_size: 1, first_yes_at: t(2), dietary: [{ requirement: 'vegetarian', count: 1 }, { requirement: 'nut allergy', count: 1 }] }),
  ];
  const report = finalReport({ capacity: 60 }, guests, allocate(guests, 60));
  assert.equal(report.split('\n').slice(0, 3).join('\n'), 'G001 | ATTENDING | 2\nG002 | DECLINED | 0\nG010 | ATTENDING | 1');
  assert.match(report, /Total headcount: 3/);
  assert.match(report, /Vegetarian: 3\nNut allergy: 1/);
});

test('quoted history is removed, including Gmail\'s wrapped "On ... wrote:" line', async () => {
  const { cleanReply } = await import('../lib/mail.js');
  const reply = "Maybe, let me check.\n\nOn Tue, Dec 1, 2026 at 7:27 PM Basil & Brass Events <\nbasilbrass2@gmail.com> wrote:\n\n> Dear Maybe guest,\n> You are invited";
  assert.equal(cleanReply(reply), 'Maybe, let me check.');
  assert.equal(cleanReply('Yes!\n> quoted'), 'Yes!');
});
