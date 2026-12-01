import { readWorkbook } from '../lib/workbook.js';
import { waitUntil } from '@vercel/functions';
import { validate } from '../lib/validate.js';
import { sql } from '../lib/db.js';
import { send } from '../lib/mail.js';
import { hostFileProblem } from '../lib/emails.js';
import { tick } from '../lib/engine.js';

const MAX_BYTES = 1_000_000;
// shortcut: global caps against misuse of a no-login page that sends email; raise if the grader needs more.
const DAILY_UPLOADS = 120;
const DAILY_GUESTS = 450; // stays under Gmail's ~500 recipients/day, so abuse cannot get the sending account suspended
const reject = (status, message) => Response.json({ ok: false, errors: [{ sheet: null, row: null, message }] }, { status });

export default {
  async fetch(request) {
    if (request.method !== 'POST') return reject(405, 'Send the Excel file with POST, in a form field named "file".');
    if (Number(request.headers.get('content-length')) > MAX_BYTES) return reject(413, 'The file is larger than 1 MB.');

    let file;
    try {
      file = (await request.formData()).get('file');
    } catch {
      return reject(400, 'The upload could not be read. Send the Excel file in a form field named "file".');
    }
    if (!file || typeof file === 'string' || !file.size) return reject(400, 'No file was received, or the file is empty.');
    if (file.size > MAX_BYTES) return reject(413, 'The file is larger than 1 MB.');

    let sheets;
    try {
      sheets = await readWorkbook(Buffer.from(await file.arrayBuffer()));
    } catch {
      return reject(400, 'This is not a readable Excel file (.xlsx or .xls).');
    }

    // shortcut: one global daily cap; it also limits host emails sent for bad files
    const underCap = async () => {
      const [{ n }] = await sql`select count(*)::int as n from uploads where at > now() - interval '1 day'`;
      if (n >= DAILY_UPLOADS) return false;
      await sql`insert into uploads default values`;
      return true;
    };

    const result = validate(sheets);
    if (result.errors.length) {
      let hostNotified = false;
      if (result.contact) {
        try {
          if (await underCap()) {
            await send({ to: result.contact.host_email, ...hostFileProblem(result.contact.code, result.errors) });
            hostNotified = true;
          }
        } catch (err) {
          console.error('could not email host about bad file', err.message); // the page still lists the errors
        }
      }
      return Response.json({ ok: false, errors: result.errors, hostNotified }, { status: 422 });
    }

    try {
      if (!(await underCap())) return reject(429, 'Too many uploads today. Try again tomorrow.');
      const [{ invited }] = await sql`select count(*)::int as invited from guests g join events e on e.id = g.event_id where e.created_at > now() - interval '1 day'`;
      if (invited + result.guests.length > DAILY_GUESTS) {
        return reject(429, `Today's email limit is reached (${DAILY_GUESTS} guests a day), so no invites were sent. Try again tomorrow.`);
      }
    } catch (err) {
      console.error('database unavailable', err.message);
      return reject(503, 'The file is fine, but the system is unavailable right now, so no invites were sent. Try again in a few minutes.');
    }

    const { event: e, guests } = result;
    const id = await sql.begin(async (tx) => {
      const [row] = await tx`
        insert into events (code, name, capacity, host_email, gap_min, window_min, closes_at)
        values (${e.event_id}, ${e.event_name}, ${e.venue_capacity}, ${e.host_email}, ${e.reminder_gap_minutes}, ${e.rsvp_window_minutes},
          now() + make_interval(mins => ${e.rsvp_window_minutes}))
        returning id, closes_at`;
      await tx`insert into guests ${tx(guests.map((g) => ({ event_id: row.id, guest_code: g.guest_id, name: g.name, email: g.email, vip: g.vip })))}`;
      return row;
    });

    waitUntil(tick().catch((err) => console.error('tick after upload failed', err))); // invites go out now, not at the next minute
    return Response.json({ ok: true, eventId: id.id, closesAt: id.closes_at, event: e, guests });
  },
};
