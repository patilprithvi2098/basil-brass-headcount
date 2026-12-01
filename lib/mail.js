import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

const user = process.env.GMAIL_USER;
const pass = (process.env.GMAIL_APP_PASSWORD ?? '').replace(/\s+/g, '');
// short timeouts: a stalled Gmail connection must fail fast (and be retried) instead of blocking a run for minutes
const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });

export const FROM = `"Basil & Brass Events" <${user}>`;

export async function send({ to, subject, text, inReplyTo }) {
  const info = await transport.sendMail({
    from: FROM, to, subject, text,
    ...(inReplyTo ? { inReplyTo, references: inReplyTo } : {}),
  });
  return info.messageId;
}

// Keeps only the new part of a reply (drops quoted history and signatures marked with "-- ").
export function cleanReply(text = '') {
  // Gmail can wrap its "On <date>, <name> wrote:" line over two lines
  text = text.replace(/\r/g, '').replace(/\nOn [^\n]*\n?[^\n]*wrote:\s*\n[\s\S]*$/, '\n');
  const out = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^On .+wrote:\s*$/i.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From: .+/i.test(line) || line === '-- ') break;
    if (line.startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

// New inbox messages since lastUid. First run returns the current position without reading old mail.
export async function fetchNew(lastUid) {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 30_000 });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    const top = client.mailbox.uidNext - 1;
    if (lastUid == null) return { lastUid: top, mails: [] };
    if (top <= lastUid) return { lastUid, mails: [] };
    const mails = [];
    for await (const msg of client.fetch(`${lastUid + 1}:*`, { uid: true, source: true }, { uid: true })) {
      if (msg.uid <= lastUid) continue;
      const p = await simpleParser(msg.source);
      mails.push({
        uid: msg.uid,
        from: (p.from?.value?.[0]?.address ?? '').toLowerCase(),
        subject: p.subject ?? '',
        refs: [p.inReplyTo, ...(Array.isArray(p.references) ? p.references : [p.references])].filter(Boolean),
        auto: /auto-(replied|generated)/i.test(String(p.headers.get('auto-submitted') ?? '')),
        text: cleanReply(p.text ?? ''),
      });
    }
    return { lastUid: Math.max(lastUid, ...mails.map((m) => m.uid)), mails };
  } finally {
    lock.release();
    await client.logout();
  }
}
