// One "tick": send due emails, read new replies, close finished events. Safe to run concurrently:
// every email is claimed by a unique row before sending, and every reply by its unique IMAP uid.
import { sql } from './db.js';
import { send, fetchNew } from './mail.js';
import { readReply } from './claude.js';
import { applyReply, reminderDue, allocate, finalReport } from './rules.js';
import { guestEmail, hostFinal, hostEscalation, QUESTION_TEXT } from './emails.js';

async function attempt(id) {
  const [m] = await sql`
    select m.*, (select i.message_id from messages i where i.guest_id = m.guest_id and i.kind = 'invite' and m.kind <> 'invite') as thread
    from messages m where id = ${id}`;
  try {
    const messageId = await send({ to: m.to_email, subject: m.subject, text: m.body, inReplyTo: m.thread });
    await sql`update messages set status = 'sent', message_id = ${messageId}, sent_at = now(), attempts = attempts + 1, error = null where id = ${id}`;
    return true;
  } catch (err) {
    await sql`update messages set status = 'failed', attempts = attempts + 1, error = ${String(err.message).slice(0, 300)} where id = ${id}`;
    return false;
  }
}

// Returns false if this email was already claimed (sent or being sent) by another run.
async function deliver(event, guest, kind, to, { subject, text }) {
  const [row] = await sql`
    insert into messages (event_id, guest_id, kind, to_email, subject, body)
    values (${event.id}, ${guest?.id ?? null}, ${kind}, ${to}, ${subject}, ${text})
    on conflict do nothing returning id`;
  if (!row) return false;
  await attempt(row.id);
  return true;
}

async function sendInvites(event) {
  const guests = await sql`
    select g.* from guests g where g.event_id = ${event.id}
    and not exists (select 1 from messages m where m.guest_id = g.id and m.kind = 'invite')`;
  for (const g of guests) await deliver(event, g, 'invite', g.email, guestEmail('invite', event, g));
}

async function sendReminders(event, now) {
  const guests = await sql`select * from guests where event_id = ${event.id} and state = 'pending' and reminders < 2`;
  for (const g of guests) {
    const kind = reminderDue(g, event, now);
    if (kind && (await deliver(event, g, kind, g.email, guestEmail(kind, event, g)))) {
      await sql`update guests set reminders = reminders + 1, last_reminder_at = now() where id = ${g.id}`;
    }
  }
}

async function matchGuest(mail) {
  if (mail.refs.length) {
    const [g] = await sql`
      select g.* from messages m join guests g on g.id = m.guest_id
      where m.message_id in ${sql(mail.refs)} order by m.created_at desc limit 1`;
    if (g) return g;
  }
  const code = mail.subject.match(/\[([^\]]+)\]/)?.[1] ?? null;
  const [g] = await sql`
    select g.* from guests g join events e on e.id = g.event_id
    where lower(g.email) = ${mail.from} and (${code}::text is null or e.code = ${code})
    order by (e.closed_at is null) desc, e.created_at desc limit 1`;
  return g ?? null;
}

async function handleMail(mail, log) {
  if (mail.auto || mail.from === process.env.GMAIL_USER.toLowerCase()) return;
  const guest = await matchGuest(mail);
  const [reply] = await sql`
    insert into replies (event_id, guest_id, imap_uid, from_email, subject, body)
    values (${guest?.event_id ?? null}, ${guest?.id ?? null}, ${mail.uid}, ${mail.from}, ${mail.subject}, ${mail.text})
    on conflict (imap_uid) do nothing returning id`;
  if (!reply) return; // another run took it
  if (!guest) return void (await sql`update replies set outcome = 'no matching guest' where id = ${reply.id}`);

  const [event] = await sql`select * from events where id = ${guest.event_id}`;
  if (event.closed_at) return void (await sql`update replies set outcome = 'arrived after RSVPs closed' where id = ${reply.id}`);

  const [last] = await sql`select body from messages where guest_id = ${guest.id} and status = 'sent' order by created_at desc limit 1`;
  const reading = mail.text
    ? await readReply({ question: last?.body ?? QUESTION_TEXT, reply: mail.text })
    : { intent: 'unclear', companions: 0, dietary: [], note: 'empty reply' };
  const result = applyReply(guest, reading);
  if (result.update) {
    const u = { ...result.update, replied_at: new Date() };
    if (u.dietary) u.dietary = sql.json(u.dietary);
    await sql`update guests set ${sql(u)} where id = ${guest.id}`;
  }
  await sql`update replies set reading = ${sql.json(reading)}, outcome = ${result.outcome} where id = ${reply.id}`;
  if (result.send) {
    const seats = result.update?.party_size ?? guest.party_size;
    await deliver(event, guest, result.send, guest.email, guestEmail(result.send, event, guest, { seats }));
  }
  log.push(`${event.code} ${guest.guest_code}: ${result.outcome}`);
}

async function readInbox(log) {
  const [row] = await sql`select value from settings where key = 'last_uid'`;
  const { lastUid, mails } = await fetchNew(row ? Number(row.value) : null);
  for (const mail of mails) {
    try {
      await handleMail(mail, log);
    } catch (err) {
      log.push(`reply ${mail.uid} failed: ${err.message}`); // stays recorded; does not block other replies
    }
  }
  await sql`insert into settings (key, value) values ('last_uid', ${String(lastUid)})
    on conflict (key) do update set value = excluded.value where settings.value::bigint < excluded.value::bigint`;
}

async function finish(event) {
  const guests = await sql`select * from guests where event_id = ${event.id}`;
  const finals = allocate(guests, event.capacity);
  for (const f of finals) await sql`update guests set final_status = ${f.status}, final_seats = ${f.seats} where id = ${f.id}`;
  const byId = new Map(guests.map((g) => [g.id, g]));
  for (const f of finals.filter((x) => x.escalate)) {
    await deliver(event, byId.get(f.id), 'escalation', event.host_email, hostEscalation(event, byId.get(f.id)));
  }
  await deliver(event, null, 'final', event.host_email, hostFinal(event, finalReport(event, guests, finals)));
  for (const f of finals) {
    const g = byId.get(f.id);
    if (g.ever_declined) continue; // a guest who declined or opted out is never emailed again, even after changing their mind
    if (f.status === 'ATTENDING') await deliver(event, g, 'confirmed', g.email, guestEmail('confirmed', event, g, { seats: f.seats }));
    if (f.status === 'WAITLISTED') await deliver(event, g, 'waitlisted', g.email, guestEmail('waitlisted', event, g));
  }
}

// One run at a time: a 4-minute lease in the database, so overlapping calls (minute timer + uploads) cannot pile up.
export async function tick(opts = {}) {
  const [lease] = await sql`
    insert into settings (key, value) values ('tick_lease', now()::text)
    on conflict (key) do update set value = now()::text where settings.value::timestamptz < now() - interval '4 minutes'
    returning value`;
  if (!lease) return ['another run is in progress'];
  try {
    return await run(opts);
  } finally {
    await sql`update settings set value = '-infinity' where key = 'tick_lease'`;
  }
}

async function run({ now = new Date() } = {}) {
  const log = [];
  const open = await sql`select * from events where closed_at is null`;
  for (const e of open) await sendInvites(e);
  try {
    await readInbox(log);
  } catch (err) {
    log.push(`inbox failed: ${err.message}`);
  }
  for (const e of open) {
    const [closing] = await sql`update events set closed_at = now() where id = ${e.id} and closed_at is null and closes_at <= ${now} returning *`;
    if (!closing) await sendReminders(e, now);
  }
  // closed events whose report never went out (just closed, or a run that crashed mid-way)
  const unfinished = await sql`
    select e.* from events e where e.closed_at is not null and e.closed_at > now() - interval '1 day'
    and not exists (select 1 from messages m where m.event_id = e.id and m.kind = 'final' and m.status = 'sent')`;
  for (const e of unfinished) {
    await finish(e);
    log.push(`${e.code}: closed and reported`);
  }
  const retry = await sql`select id from messages where (status = 'failed' and attempts < 3) or (status = 'pending' and created_at < now() - interval '5 minutes') order by id limit 50`;
  for (const r of retry) await attempt(r.id);
  return log;
}
