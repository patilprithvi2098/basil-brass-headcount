# Basil & Brass headcount

**Live app:** https://basil-brass-headcount-cyan.vercel.app (public, no login)

Basil & Brass, an events agency in Pune, loses ₹40,000 to ₹60,000 whenever a hand-counted headcount is wrong and the caterer over-orders. This app takes an event's guest list, runs the whole RSVP process by email, and gives the host a reliable final headcount and dietary summary. It talks to guests and the host only; it never contacts the caterer.

## How it works

1. **Upload** the Excel file (template: [`public/BasilBrass_Input_Template.xlsx`](public/BasilBrass_Input_Template.xlsx)) with a `Guests` sheet (`guest_id, name, email, vip`) and an `Event` sheet (`event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes`).
2. **The file is checked first.** A missing sheet, empty guest list, guest without email, event without host email or other nonsense is listed by sheet and row; the host is emailed the list when the file names a valid host; **no guest is emailed**.
3. **Every guest is invited** by email, asking whether they are coming, whether they bring anyone, and any dietary requirements.
4. **Replies are read by Claude** (`claude-opus-5-5`, structured output) into yes / no / unclear / opt-out, companions and dietary needs. Everything else is plain code.
5. **Rules:** at most two reminders, each a full `reminder_gap_minutes` after the previous email; an unclear reply gets one clarifying email, then counts as not attending; a guest who declines or asks to be left alone is never emailed again; a clear yes gets "received, final seat confirmation when RSVPs close".
6. **When the window closes** (`rsvp_window_minutes` after upload, automatically): companions take seats; VIPs are seated first, then guests in the order of their first clear yes; a party that does not fit is waitlisted whole and told. A silent VIP is not counted and the host gets `[EV-01] ESCALATION [G004]`. The host gets one `[EV-01] Final headcount` email:

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount: 2
Venue capacity: 60

Dietary requirements:
Vegetarian: 1
```

Every subject starts with the event ID, e.g. `[EV-01]`.

## API

- `POST /api/upload` with the file in form field `file`. Returns `{ ok: true, eventId, closesAt, event, guests }`, or `{ ok: false, errors: [{ sheet, row, message }], hostNotified }` with status 4xx.
- `GET /api/event?id=<eventId>` returns the event, each guest's status, seats, dietary needs and last reply.

## Architecture

| Part | What it does |
|---|---|
| `public/` | Dashboard: upload, event card flow, live headcount, round-table seating plan, guest / dietary / escalation details |
| `api/upload.js` | Validates the file, stores the event, starts invites |
| `api/tick.js` | Called every minute by Supabase `pg_cron` + `pg_net`; secret checked against the database |
| `lib/engine.js` | Sends due emails, reads the inbox (IMAP), applies replies, closes events. Each email is claimed by a unique row first, so nothing is sent twice |
| `lib/rules.js` | Pure rules: reply handling, reminders, seat allocation, final report |
| `lib/claude.js` | Reads a reply; the reply is treated as data, never instructions |
| Supabase Postgres | `events`, `guests`, `messages`, `replies`; row-level security on, no public access |
| Gmail | Sends and receives as the agency mailbox (app password) |

## Run locally

```
npm install
npm test            # rules and file checks
npm run test:e2e    # browser tests in Google Chrome
npm run dev         # http://localhost:4317, reads .env.local
```

`.env.local` needs `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ANTHROPIC_API_KEY` and `DATABASE_URL`.

## Limits

- No login, as the brief requires. Each browser only lists the events it uploaded; an event is reachable only by its unguessable ID.
- To stop misuse of a public page that sends email: at most 150 guests per file, 120 uploads and 450 invited guests a day.
- Matching replies relies on email threading (`In-Reply-To`) and the guest's address, as any email RSVP does.
