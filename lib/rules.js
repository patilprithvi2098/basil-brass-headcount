// Pure RSVP rules: no I/O, so they are easy to test.

export const STATUS = { ATTENDING: 'ATTENDING', DECLINED: 'DECLINED', WAITLISTED: 'WAITLISTED', NO_REPLY: 'NO_REPLY' };

// What a newly read reply does to a guest. Returns the fields to update and which email (if any) to send.
export function applyReply(guest, reading, now = new Date()) {
  if (guest.state === 'optout') return { outcome: 'ignored: guest asked to be left alone' };
  if (reading.intent === 'optout') return { outcome: 'opted out', update: { state: 'optout', party_size: 0, ever_declined: true } };
  if (reading.intent === 'no') return { outcome: 'declined', update: { state: 'no', party_size: 0, ever_declined: true } };
  if (reading.intent === 'yes') {
    const update = {
      state: 'yes',
      party_size: 1 + Math.min(Math.max(reading.companions | 0, 0), 10),
      dietary: reading.dietary ?? [],
      first_yes_at: guest.first_yes_at ?? now,
    };
    // a guest who had declined is never emailed again, but a change of mind still counts
    return { outcome: guest.ever_declined ? 'attending (changed mind; no email, they declined before)' : 'attending', update, send: guest.ever_declined ? null : 'ack' };
  }
  // unclear
  if (guest.state === 'yes') return { outcome: 'unclear, kept earlier yes' };
  if (guest.state === 'no') return { outcome: 'unclear, kept earlier no' };
  if (!guest.clarified) return { outcome: 'unclear, asked once', update: { state: 'unclear', clarified: true }, send: 'clarify' };
  return { outcome: 'still unclear after clarification: not attending', update: { state: 'no', party_size: 0, ever_declined: true } };
}

// Which reminder a silent guest is due, if any: max two, each a full gap after the previous email, never after close.
export function reminderDue(guest, event, now = new Date()) {
  if (guest.state !== 'pending' || guest.reminders >= 2) return null;
  const since = new Date(guest.last_reminder_at ?? event.created_at).getTime();
  const due = new Date(since + event.gap_min * 60_000);
  if (now < due || now >= new Date(event.closes_at)) return null;
  return `reminder${guest.reminders + 1}`;
}

// Final statuses at window close: VIPs first, then by time of first clear yes; a party that does not fit is waitlisted whole.
export function allocate(guests, capacity) {
  const order = guests
    .filter((g) => g.state === 'yes')
    .sort((a, b) => (b.vip - a.vip) || (new Date(a.first_yes_at) - new Date(b.first_yes_at)) || a.guest_code.localeCompare(b.guest_code));
  let left = capacity;
  const seated = new Map();
  for (const g of order) {
    if (g.party_size <= left) {
      left -= g.party_size;
      seated.set(g.id, true);
    }
  }
  return guests.map((g) => {
    if (g.state === 'yes') return { id: g.id, status: seated.has(g.id) ? STATUS.ATTENDING : STATUS.WAITLISTED, seats: seated.has(g.id) ? g.party_size : 0 };
    if (g.state === 'pending') return { id: g.id, status: STATUS.NO_REPLY, seats: 0, escalate: g.vip };
    return { id: g.id, status: STATUS.DECLINED, seats: 0 }; // no, optout, unclear
  });
}

export function dietaryCounts(guests, finals) {
  const attending = new Set(finals.filter((f) => f.status === STATUS.ATTENDING).map((f) => f.id));
  const counts = new Map();
  for (const g of guests) {
    if (!attending.has(g.id)) continue;
    for (const d of g.dietary ?? []) {
      const key = String(d.requirement).trim().toLowerCase();
      if (key) counts.set(key, (counts.get(key) ?? 0) + Math.max(1, d.count | 0));
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function finalReport(event, guests, finals) {
  const byId = new Map(finals.map((f) => [f.id, f]));
  const lines = [...guests]
    .sort((a, b) => a.guest_code.localeCompare(b.guest_code, undefined, { numeric: true }))
    .map((g) => `${g.guest_code} | ${byId.get(g.id).status} | ${byId.get(g.id).seats}`);
  const total = finals.reduce((n, f) => n + f.seats, 0);
  const diet = dietaryCounts(guests, finals);
  return [
    ...lines,
    '',
    `Total headcount: ${total}`,
    `Venue capacity: ${event.capacity}`,
    '',
    'Dietary requirements:',
    ...(diet.length ? diet.map(([k, n]) => `${k[0].toUpperCase()}${k.slice(1)}: ${n}`) : ['None reported']),
  ].join('\n');
}
