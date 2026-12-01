// Every subject starts with the event code, e.g. [EV-01].
const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
const sign = '\n\nWarm regards,\nBasil & Brass Events, Pune';
const QUESTIONS = 'Could you reply to this email and let us know:\n1. Will you be attending?\n2. Will you bring anyone? If so, how many people?\n3. Any dietary requirements (for you and anyone you bring)?';

export function guestEmail(kind, event, guest, extra = {}) {
  const tag = `[${event.code}]`;
  const hi = `Dear ${guest.name},\n\n`;
  switch (kind) {
    case 'invite':
      return { subject: `${tag} You're invited: ${event.name}`, text: `${hi}You are invited to ${event.name}.\n\n${QUESTIONS}\n\nPlease reply by ${when(event.closes_at)}. If you'd rather not receive these emails, just reply "stop".${sign}` };
    case 'reminder1':
    case 'reminder2':
      return { subject: `${tag} Reminder: RSVP for ${event.name}`, text: `${hi}A gentle reminder: we haven't heard from you about ${event.name}.\n\n${QUESTIONS}\n\nRSVPs close at ${when(event.closes_at)}.${sign}` };
    case 'clarify':
      return { subject: `${tag} Quick check on your RSVP for ${event.name}`, text: `${hi}Thank you for your reply. We want to be sure we count you correctly: could you reply with a clear yes or no, and how many people in total (including you) will attend?\n\nIf we don't get a clear answer, we'll count you as not attending.${sign}` };
    case 'ack':
      return { subject: `${tag} RSVP received: ${event.name}`, text: `${hi}Thank you, we've noted your reply (${extra.seats} seat${extra.seats === 1 ? '' : 's'}). We'll confirm your seat when RSVPs close at ${when(event.closes_at)}.${sign}` };
    case 'confirmed':
      return { subject: `${tag} Your seat is confirmed: ${event.name}`, text: `${hi}Good news: your place at ${event.name} is confirmed for ${extra.seats} ${extra.seats === 1 ? 'person' : 'people'}. We look forward to seeing you.${sign}` };
    case 'waitlisted':
      return { subject: `${tag} You're on the waitlist: ${event.name}`, text: `${hi}Thank you for wanting to join ${event.name}. The venue is now full, so you are on the waitlist. We will contact you if a seat becomes available.${sign}` };
    default:
      throw new Error(`unknown email kind ${kind}`);
  }
}

export const QUESTION_TEXT = QUESTIONS;

export function hostFinal(event, report) {
  return { subject: `[${event.code}] Final headcount`, text: `Final headcount for ${event.name} (RSVPs closed ${when(event.closes_at)}):\n\n${report}\n\nThis goes to you only. Basil & Brass never contacts the caterer.` };
}

export function hostEscalation(event, guest) {
  return { subject: `[${event.code}] ESCALATION [${guest.guest_code}]`, text: `VIP ${guest.name} (${guest.guest_code}, ${guest.email}) did not reply before RSVPs closed for ${event.name}.\n\nThey are NOT counted in the headcount. It's your call whether to follow up.` };
}

export function hostFileProblem(code, errors) {
  const list = errors.map((e) => `- ${[e.sheet && `${e.sheet} sheet`, e.row && `row ${e.row}`].filter(Boolean).join(', ') || 'File'}: ${e.message}`).join('\n');
  return { subject: `[${code || 'Basil & Brass'}] Guest list problem: nothing was sent`, text: `We could not start RSVPs because the uploaded file has problems:\n\n${list}\n\nNo guest was emailed. Please fix the file and upload it again.` };
}
