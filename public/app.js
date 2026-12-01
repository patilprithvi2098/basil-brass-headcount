const form = document.getElementById('form');
const input = document.getElementById('file');
const button = form.querySelector('button');
const result = document.getElementById('result');

// textContent only: everything here comes from an uploaded file
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function showErrors(errors) {
  const box = el('section', undefined, 'panel bad');
  const list = el('ul');
  for (const e of errors) {
    const where = [e.sheet && `${e.sheet} sheet`, e.row && `row ${e.row}`].filter(Boolean).join(', ');
    list.append(el('li', where ? `${where}: ${e.message}` : e.message));
  }
  box.append(el('h2', 'This file needs fixing'), el('p', 'No guest was emailed.'), list);
  result.replaceChildren(box);
}

function showEvent({ event, guests, closesAt }) {
  const box = el('section', undefined, 'panel good');
  const table = el('table');
  const head = el('tr');
  for (const h of ['ID', 'Name', 'Email', 'VIP']) head.append(el('th', h));
  table.append(head);
  for (const g of guests) {
    const row = el('tr');
    row.append(el('td', g.guest_id, 'num'), el('td', g.name), el('td', g.email), el('td', g.vip ? 'Yes' : 'No'));
    table.append(row);
  }
  const wrap = el('div', undefined, 'table');
  wrap.append(table);
  box.append(
    el('h2', 'Invites are going out'),
    el('p', `${event.event_id} · ${event.event_name} · ${guests.length} guest(s) · ${event.venue_capacity} seats`),
    el('p', `RSVPs close at ${new Date(closesAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST. The final headcount will be emailed to ${event.host_email}. Silent guests get up to two reminders, ${event.reminder_gap_minutes} min apart.`, 'mute'),
    wrap,
  );
  result.replaceChildren(box);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (button.disabled) return;
  const file = input.files[0];
  if (!file) return showErrors([{ message: 'Choose an .xlsx file first.' }]);
  if (file.size > 1_000_000) return showErrors([{ message: 'The file is larger than 1 MB.' }]);
  button.disabled = true;
  result.replaceChildren(el('p', 'Checking the file…', 'note'));
  try {
    const body = new FormData();
    body.append('file', file);
    const response = await fetch('/api/upload', { method: 'POST', body });
    const data = await response.json();
    if (data.ok) showEvent(data);
    else showErrors(data.errors);
  } catch {
    showErrors([{ message: 'The server could not be reached. Try again.' }]);
  } finally {
    button.disabled = false;
  }
});
