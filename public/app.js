// Basil & Brass dashboard. Everything shown from an uploaded file goes through esc() or textContent.
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ist = (d, opts) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts });

// ---- events remembered in this browser (no login, so no shared list of everyone's events) ----
const KEY = 'bb-events';
const saved = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } },
  add(id) { try { localStorage.setItem(KEY, JSON.stringify([id, ...this.get().filter((x) => x !== id)].slice(0, 20))); } catch { /* private mode: still shown this visit */ } },
};

// ---- a clearly labelled sample so the page is never empty ----
const SAMPLE = (() => {
  const names = ['Neha Joshi', 'Priya Nair', 'Vikram Sathe', 'Farhan Shaikh', 'Sandeep Gokhale', 'Ananya Rao', 'Kabir Mehta', 'Ishaan Bhosale', 'Tanvi Kapoor', 'Rahul Pawar', 'Sneha Patil', 'Arjun Menon', 'Pooja Shetty', 'Nikhil Agarwal', 'Kavya Reddy', 'Omkar Jadhav', 'Ritika Sen', 'Aditya Chavan', 'Meghna Das', 'Yash Thakur', 'Zoya Qureshi', 'Harsh Vora', 'Divya Pillai', 'Rohan Kulkarni'];
  const plan = [['ATTENDING', 2, 'vegetarian'], ['ATTENDING', 1], ['NO_REPLY', 0], ['ATTENDING', 3, 'jain'], ['ATTENDING', 2], ['DECLINED', 0], ['ATTENDING', 4, 'vegan'], ['ATTENDING', 1], ['WAITLISTED', 0], ['ATTENDING', 2, 'nut allergy']];
  const guests = names.map((name, i) => {
    const [final_status, final_seats, diet] = plan[i % plan.length];
    return {
      guest_code: `G${String(i + 1).padStart(3, '0')}`, name, vip: i < 3, state: final_status === 'ATTENDING' ? 'yes' : 'no',
      party_size: final_seats, first_yes_at: null, final_status, final_seats,
      dietary: diet ? [{ requirement: diet, count: 1 }] : [],
      last_reply: final_status === 'ATTENDING' ? (final_seats > 1 ? `Yes, we'll be ${final_seats} of us.` : 'Yes, see you there!') : null,
      last_outcome: final_status === 'ATTENDING' ? 'attending' : null,
    };
  });
  const closed = new Date(Date.now() - 864e5).toISOString();
  return { sample: true, event: { id: 'sample', code: 'SAMPLE', name: 'Annual Client Dinner (sample)', capacity: 40, host_email: 'host@example.com', closes_at: closed, closed_at: closed }, guests };
})();

// ---- derived numbers: provisional before close, final after ----
function view(d) {
  const closed = !!d.event.closed_at;
  const order = d.guests.filter((g) => g.state === 'yes')
    .sort((a, b) => (b.vip - a.vip) || (new Date(a.first_yes_at) - new Date(b.first_yes_at)));
  let left = d.event.capacity;
  const seated = closed ? d.guests.filter((g) => g.final_status === 'ATTENDING') : order.filter((g) => (g.party_size <= left ? ((left -= g.party_size), true) : false));
  const seats = (g) => (closed ? g.final_seats : g.party_size);
  const count = seated.reduce((n, g) => n + seats(g), 0);
  const diet = new Map();
  for (const g of seated) for (const x of g.dietary ?? []) {
    const k = String(x.requirement).toLowerCase();
    diet.set(k, (diet.get(k) ?? 0) + Math.max(1, x.count | 0));
  }
  const silentVips = d.guests.filter((g) => g.vip && (closed ? g.final_status === 'NO_REPLY' : g.state === 'pending'));
  return { closed, seated, seats, count, diet: [...diet].sort((a, b) => b[1] - a[1]), silentVips };
}

const LABEL = { pending: 'No reply yet', yes: 'Said yes', no: 'Declined', unclear: 'Unclear', optout: 'Opted out' };
const statusOf = (g, closed) => (closed ? [g.final_status, g.final_status] : [g.state, LABEL[g.state]]);

// ---- state ----
let events = [SAMPLE];
let sel = 0;
let planOpen = false;
let shown = { id: null, count: 0 };
let poll;

async function load(id) {
  try {
    const r = await fetch(`/api/event?id=${encodeURIComponent(id)}`);
    const d = await r.json();
    return d.ok ? d : null;
  } catch {
    return null;
  }
}

// ---- card flow ----
function renderCards() {
  const stage = $('stage');
  stage.innerHTML = events.map((d, i) => {
    const v = view(d);
    const day = ist(d.event.closes_at, { day: '2-digit' });
    const mon = ist(d.event.closes_at, { month: 'short' }).toUpperCase();
    return `<button class="card" data-i="${i}"><span class="date">${esc(day)}<br>${esc(mon)}</span>
      <div class="tag">${esc(d.event.code)} · ${v.closed ? 'Closed' : 'RSVPs open'}</div><h3>${esc(d.event.name)}</h3>
      <div class="bar"><i style="width:${Math.min(100, (v.count / d.event.capacity) * 100)}%"></i></div><div>${v.count} of ${d.event.capacity} seats</div></button>`;
  }).join('');
  stage.querySelectorAll('.card').forEach((c) => (c.onclick = () => go(+c.dataset.i)));
  place();
}

function place() {
  const n = events.length, h = n >> 1;
  $('stage').querySelectorAll('.card').forEach((c, j) => {
    const o = n > 1 ? ((j - sel + h + n) % n) - h : 0, a = Math.abs(o);
    const jump = c.dataset.o !== undefined && Math.abs(o - c.dataset.o) > 1; // a card wrapping round moves without flying across
    c.dataset.o = o;
    c.style.transition = jump ? 'none' : '';
    c.style.transform = `translateX(${o * 190}px) translateZ(${-a * 170}px) rotateY(${-o * 14}deg) scale(${o ? 1 : 1.04})`;
    c.style.zIndex = 10 - a;
    c.style.opacity = a > 2 ? 0 : 1;
    c.setAttribute('aria-pressed', !o);
  });
}

function go(i) {
  sel = (i + events.length) % events.length;
  place();
  renderDetail(true);
  clearInterval(poll);
  if (!events[sel].sample) poll = setInterval(refreshSelected, 15000);
}

async function refreshSelected() {
  const cur = events[sel];
  if (cur.sample) return;
  const fresh = await load(cur.event.id);
  if (!fresh || events[sel] !== cur) return;
  if (JSON.stringify(fresh) === JSON.stringify(cur)) return;
  events[sel] = fresh;
  renderCards();
  renderDetail(false); // update in place: animate only what changed
  if (fresh.event.closed_at && !cur.event.closed_at) clearInterval(poll);
}

// ---- selected event ----
function renderDetail(entering) {
  const d = events[sel], v = view(d), cap = d.event.capacity;
  const from = shown.id === d.event.id ? shown.count : 0;
  shown = { id: d.event.id, count: v.count };
  const state = v.closed ? 'Closed' : `closes ${ist(d.event.closes_at, { hour: '2-digit', minute: '2-digit' })} IST`;
  const what = v.closed ? `of ${cap} seats · ${state}` : `seats held so far, of ${cap} · ${state}`;

  const rows = [...d.guests].sort((a, b) => a.guest_code.localeCompare(b.guest_code, undefined, { numeric: true })).map((g) => {
    const [cls, label] = statusOf(g, v.closed);
    const n = v.closed ? g.final_seats ?? 0 : g.state === 'yes' ? g.party_size : 0;
    return `<div class="row" data-name="${esc(g.name)}"><span class="num">${esc(g.guest_code)}</span><span>${esc(g.name)}${g.vip ? ' (VIP)' : ''}</span><span class="${esc(cls)}">${esc(label)}</span><span class="num r">${n}</span></div>`;
  }).join('') || '<p class="mute">No guests.</p>';
  const diet = v.diet.length ? v.diet.map(([k, n]) => `<div class="row"><span></span><span>${esc(k[0].toUpperCase() + k.slice(1))}</span><span></span><span class="num r">${n}</span></div>`).join('') : `<p class="mute">${v.closed ? 'None reported.' : 'None reported yet.'}</p>`;
  const needs = v.silentVips.length
    ? v.silentVips.map((g) => `<p>${esc(g.name)} (${esc(g.guest_code)}) ${v.closed ? 'did not reply and is not counted. An ESCALATION email went to the host.' : 'is a VIP with no reply yet.'}</p>`).join('')
    : '<p class="mute">Nothing needs you.</p>';
  const replies = d.guests.filter((g) => g.last_reply).map((g) => `<div class="reply"><strong>${esc(g.guest_code)} ${esc(g.name)}</strong><q>${esc(g.last_reply.slice(0, 300))}</q><span class="mute">Read as: ${esc(g.last_outcome ?? 'pending')}</span></div>`).join('') || '<p class="mute">No replies yet.</p>';

  const keep = new Set([...$('detail').querySelectorAll('details')].map((x) => (x.open ? x.id : null)).filter(Boolean));
  const open = (id, dflt) => ((entering ? dflt : keep.has(id)) ? ' open' : '');
  $('detail').className = entering ? 'in' : '';
  $('detail').innerHTML = `
    <div class="hero"><button class="countbtn" id="planbtn" aria-expanded="${planOpen}" aria-controls="plan"><span class="big" id="count">${calm() || !entering ? v.count : from}</span><span>${esc(what)}</span><span class="hint">${planOpen ? 'Hide' : 'Show'} seating plan</span></button>
      <div class="seats" aria-hidden="true">${Array.from({ length: Math.min(cap, 400) }, (_, k) => `<i class="${k < v.count ? 'on' : ''}${k < v.count && k >= from ? ' new' : ''}" style="animation-delay:${Math.round(((k - from) * 500) / Math.max(1, v.count - from))}ms"></i>`).join('')}</div></div>
    <div class="split${planOpen ? ' open' : ''}" id="split"><div id="plan"${planOpen ? '' : ' hidden'}></div><aside>
      <details id="guestbox"${open('guestbox', true)}><summary>Guests<span>${esc(d.event.code)} ${esc(d.event.name)}</span></summary><div class="body list">${rows}</div></details>
      <details id="dietbox"${open('dietbox', false)}><summary>Dietary needs<span>${v.diet.length} type${v.diet.length === 1 ? '' : 's'}</span></summary><div class="body">${diet}</div></details>
      <details id="needbox"${open('needbox', v.silentVips.length > 0)}><summary>Needs you<span class="${v.silentVips.length ? 'NO_REPLY' : ''}">${v.silentVips.length ? `${v.silentVips.length} silent VIP${v.silentVips.length === 1 ? '' : 's'}` : 'nothing'}</span></summary><div class="body">${needs}</div></details>
      <details id="replybox"${open('replybox', false)}><summary>How replies were read<span>by Claude</span></summary><div class="body">${replies}</div></details>
    </aside></div>`;
  $('main').classList.toggle('wide', planOpen);
  if (planOpen) $('plan').innerHTML = seatPlan(d, v, entering);
  if (entering && !calm() && v.count !== from) countUp($('count'), from, v.count);
}

function countUp(node, from, to) {
  const t0 = performance.now();
  (function tick(t) {
    const p = Math.min(1, Math.max(0, (t - t0) / 900));
    node.textContent = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
    if (p < 1 && node.isConnected) requestAnimationFrame(tick);
  })(t0);
}

// ---- seating plan: round tables of 8, VIP parties first, a party always sits together ----
function seatPlan(d, v, animate) {
  const tables = [];
  for (const g of v.seated) {
    const first = g.name.split(' ')[0];
    const size = v.seats(g);
    const party = Array.from({ length: size }, (_, k) => ({ name: k ? (size > 2 ? `${first}'s guest ${k}` : `${first}'s guest`) : g.name, host: g.name, vip: g.vip }));
    for (let i = 0; i < party.length; i += 8) {
      const chunk = party.slice(i, i + 8);
      let t = tables.find((x) => x.length + chunk.length <= 8);
      if (!t) tables.push((t = []));
      t.push(...chunk);
    }
  }
  if (!tables.length) return `<p class="mute">${v.closed ? 'Nobody is attending.' : 'No one has said yes yet. Tables fill in as replies arrive.'}</p>`;
  let k = 0;
  return `<div class="tables${animate ? '' : ' still'}">${tables.map((t, ti) => `<div class="table"><div class="round" style="--td:${ti * 120}ms">Table ${ti + 1}</div>${Array.from({ length: 8 }, (_, s) => {
    const g = t[s], a = (s / 8) * 2 * Math.PI - Math.PI / 2, c = Math.cos(a), si = Math.sin(a), side = c > 0.3 ? 'r' : c < -0.3 ? 'l' : 'm';
    const pos = `left:calc(50% + ${(c * 72).toFixed(1)}px);top:calc(50% + ${(si * 72).toFixed(1)}px)`;
    return g
      ? `<div class="seat${g.vip ? ' vip' : ''}" style="${pos};--d:${400 + k++ * 80}ms"><button class="pick ${side}" data-host="${esc(g.host)}" style="--y:${side === 'm' ? (si * 24).toFixed(0) : 0}px"><i></i><span>${esc(g.name)}</span></button></div>`
      : `<div class="seat empty" style="${pos}"><i></i></div>`;
  }).join('')}</div>`).join('')}</div>
  <div class="legend"><span>● Guest</span><span>◉ VIP</span><span>○ Empty seat</span><span>${v.closed ? 'Final seating' : 'Provisional until RSVPs close'}. Click a name to find them in the guest list.</span></div>`;
}

document.addEventListener('click', (e) => {
  const pick = e.target.closest('.pick');
  if (pick) {
    const box = $('guestbox');
    box.open = true;
    box.querySelectorAll('.row.hit').forEach((r) => r.classList.remove('hit'));
    const row = [...box.querySelectorAll('.row')].find((r) => r.dataset.name === pick.dataset.host);
    if (row) { row.classList.add('hit'); row.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }
    return;
  }
  if (e.target.closest('#planbtn')) {
    planOpen = !planOpen;
    renderDetail(false);
    if (planOpen) $('plan').innerHTML = seatPlan(events[sel], view(events[sel]), true);
  }
});
$('prev').onclick = () => go(sel - 1);
$('next').onclick = () => go(sel + 1);
addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, summary, button')) return;
  if (e.key === 'ArrowLeft') go(sel - 1);
  if (e.key === 'ArrowRight') go(sel + 1);
});

// ---- upload ----
const form = $('form'), input = $('file'), submit = form.querySelector('button'), result = $('result');

function showErrors(errors, hostNotified) {
  const box = el('section', undefined, 'panel bad');
  const list = el('ul');
  for (const e of errors) {
    const where = [e.sheet && `${e.sheet} sheet`, e.row && `row ${e.row}`].filter(Boolean).join(', ');
    list.append(el('li', where ? `${where}: ${e.message}` : e.message));
  }
  box.append(el('h2', 'This file needs fixing'), el('p', `No guest was emailed.${hostNotified ? ' The host has been emailed this list too.' : ''}`), list);
  result.replaceChildren(box);
}

function showStarted({ event, guests, closesAt }) {
  const box = el('section', undefined, 'panel good');
  box.append(
    el('h2', 'Invites are going out'),
    el('p', `${event.event_id} · ${event.event_name} · ${guests.length} guest(s) · ${event.venue_capacity} seats`),
    el('p', `RSVPs close at ${ist(closesAt, { dateStyle: 'medium', timeStyle: 'short' })} IST. The final headcount will be emailed to ${event.host_email}. Silent guests get up to two reminders, ${event.reminder_gap_minutes} min apart.`, 'mute'),
  );
  result.replaceChildren(box);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submit.disabled) return;
  const file = input.files[0];
  if (!file) return showErrors([{ message: 'Choose an Excel file (.xlsx or .xls) first.' }]);
  if (file.size > 1_000_000) return showErrors([{ message: 'The file is larger than 1 MB.' }]);
  submit.disabled = true;
  result.replaceChildren(el('p', 'Checking the file…', 'note'));
  try {
    const body = new FormData();
    body.append('file', file);
    const data = await (await fetch('/api/upload', { method: 'POST', body })).json();
    if (!data.ok) return showErrors(data.errors, data.hostNotified);
    showStarted(data);
    form.reset();
    if (data.eventId) {
      saved.add(data.eventId);
      const fresh = await load(data.eventId);
      if (fresh) { events = [fresh, ...events.filter((x) => x.event.id !== fresh.event.id)]; renderCards(); go(0); }
    }
  } catch {
    showErrors([{ message: 'The server could not be reached. Try again.' }]);
  } finally {
    submit.disabled = false;
  }
});

// ---- start ----
renderCards();
go(0);
(async () => {
  const mine = (await Promise.all(saved.get().map(load))).filter(Boolean);
  if (mine.length) { events = [...mine, SAMPLE]; renderCards(); go(0); }
})();
