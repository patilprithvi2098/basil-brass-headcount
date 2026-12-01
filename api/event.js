import { sql } from '../lib/db.js';

const UUID = /^[0-9a-f-]{36}$/i;

export default {
  async fetch(request) {
    const id = new URL(request.url).searchParams.get('id') ?? '';
    if (!UUID.test(id)) return Response.json({ ok: false, error: 'Unknown event.' }, { status: 404 });
    const [event] = await sql`select id, code, name, capacity, host_email, gap_min, window_min, created_at, closes_at, closed_at from events where id = ${id}`;
    if (!event) return Response.json({ ok: false, error: 'Unknown event.' }, { status: 404 });
    const guests = await sql`
      select g.guest_code, g.name, g.vip, g.state, g.first_yes_at, g.party_size, g.dietary, g.reminders, g.clarified, g.final_status, g.final_seats,
        (select r.body from replies r where r.guest_id = g.id order by r.id desc limit 1) as last_reply,
        (select r.outcome from replies r where r.guest_id = g.id order by r.id desc limit 1) as last_outcome
      from guests g where g.event_id = ${id} order by g.guest_code`;
    return Response.json({ ok: true, event, guests });
  },
};
