// Checks an uploaded workbook (as returned by read-excel-file) before anyone is emailed.
export const MAX_GUESTS = 150;
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]+$/;
const GUEST_COLS = ['guest_id', 'name', 'email', 'vip'];
const EVENT_COLS = ['event_id', 'event_name', 'venue_capacity', 'host_email', 'reminder_gap_minutes', 'rsvp_window_minutes'];
const NUMBERS = ['venue_capacity', 'reminder_gap_minutes', 'rsvp_window_minutes'];
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const header = (h) => text(h).toLowerCase().replace(/[\s-]+/g, '_'); // "Guest ID" and "guest-id" both mean guest_id
const YES = /^(yes|y|true|1)$/i, NO = /^(no|n|false|0)$/i;

export function validate(sheets) {
  const errors = [];
  const fail = (sheet, row, message) => errors.push({ sheet, row, message });

  const table = (name, cols) => {
    const found = sheets.find((s) => text(s.sheet).toLowerCase() === name.toLowerCase());
    if (!found) return void fail(name, null, `The "${name}" sheet is missing.`);
    const [head = [], ...body] = found.data;
    const heads = head.map(header);
    const missing = cols.filter((c) => !heads.includes(c));
    if (missing.length) return void fail(name, 1, `Missing column(s): ${missing.join(', ')}.`);
    return body
      .map((r, i) => ({ row: i + 2, ...Object.fromEntries(cols.map((c) => [c, text(r[heads.indexOf(c)])])) }))
      .filter((r) => cols.some((c) => r[c] !== ''));
  };

  const guests = table('Guests', GUEST_COLS) ?? null;
  const events = table('Event', EVENT_COLS) ?? null;

  if (guests) {
    if (!guests.length) fail('Guests', null, 'The guest list is empty.');
    if (guests.length > MAX_GUESTS) fail('Guests', null, `Too many guests: ${guests.length}. The limit is ${MAX_GUESTS}.`);
    const seen = new Set();
    for (const g of guests) {
      for (const c of GUEST_COLS) if (c !== 'vip' && !g[c]) fail('Guests', g.row, `${c} is empty.`);
      if (g.email && !EMAIL.test(g.email)) fail('Guests', g.row, `"${g.email}" is not a valid email address.`);
      if (g.vip && !YES.test(g.vip) && !NO.test(g.vip)) fail('Guests', g.row, `vip must be Yes or No, not "${g.vip}".`); // blank means No
      if (g.guest_id) {
        if (seen.has(g.guest_id.toLowerCase())) fail('Guests', g.row, `guest_id ${g.guest_id} appears more than once.`);
        seen.add(g.guest_id.toLowerCase());
      }
    }
  }

  if (events) {
    if (events.length !== 1) fail('Event', null, `The Event sheet needs exactly one event row; it has ${events.length}.`);
    const e = events[0];
    if (e) {
      for (const c of EVENT_COLS) if (!e[c]) fail('Event', e.row, `${c} is empty.`);
      if (e.host_email && !EMAIL.test(e.host_email)) fail('Event', e.row, `"${e.host_email}" is not a valid host email address.`);
      for (const c of NUMBERS) {
        if (e[c] && !(Number.isInteger(Number(e[c])) && Number(e[c]) > 0)) fail('Event', e.row, `${c} must be a whole number above 0, not "${e[c]}".`);
      }
    }
  }

  if (errors.length) {
    // who to tell, if the Event sheet at least names a valid host
    const e = Array.isArray(events) ? events[0] : null;
    return { errors, contact: e && EMAIL.test(e.host_email) ? { code: e.event_id, host_email: e.host_email } : null };
  }
  const { row, ...event } = events[0];
  for (const c of NUMBERS) event[c] = Number(event[c]);
  return {
    errors,
    event,
    guests: guests.map(({ row: _, vip, ...g }) => ({ ...g, vip: YES.test(vip) })),
  };
}
