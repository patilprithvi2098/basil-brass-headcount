import { timingSafeEqual } from 'node:crypto';
import { sql } from '../lib/db.js';
import { waitUntil } from '@vercel/functions';
import { tick } from '../lib/engine.js';

// The secret lives only in the database; Supabase's minute timer sends it in the x-tick-secret header.
async function authorised(request) {
  const given = Buffer.from(request.headers.get('x-tick-secret') ?? '');
  const [row] = await sql`select value from settings where key = 'tick_secret'`;
  const expected = Buffer.from(row?.value ?? '');
  return expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected);
}

export default {
  async fetch(request) {
    if (request.method !== 'POST' || !(await authorised(request))) return Response.json({ ok: false }, { status: 401 });
    // answer the timer at once and keep working, so a slow run never blocks the next minute's call
    waitUntil(tick().then((log) => log.length && console.log(log.join('\n'))).catch((err) => console.error('tick failed', err)));
    return Response.json({ ok: true, started: true });
  },
};
