import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import readExcelFile from 'read-excel-file/node';
import { validate } from '../lib/validate.js';
import upload from '../api/upload.js';

const template = await readFile(new URL('../public/BasilBrass_Input_Template.xlsx', import.meta.url));
const sheets = () => readExcelFile(template);
const post = (bytes) => {
  const body = new FormData();
  if (bytes) body.append('file', new Blob([bytes]), 'in.xlsx');
  return upload.fetch(new Request('http://x/api/upload', { method: 'POST', body }));
};

test('the official template is accepted', async () => {
  const data = validate(await sheets()); // validate only: the API would store it and email the guest
  assert.deepEqual(data.errors, []);
  assert.equal(data.event.venue_capacity, 60);
  assert.deepEqual(data.guests, [{ guest_id: 'G001', name: 'Neha Joshi', email: 'neha.joshi@example.com', vip: true }]);
});

test('missing sheet, empty list, missing emails are named', async () => {
  const [guests, event] = await sheets();
  assert.deepEqual(validate([guests]).errors.map((e) => e.message), ['The "Event" sheet is missing.']);
  assert.match(validate([{ ...guests, data: [guests.data[0]] }, event]).errors[0].message, /empty/);

  const noEmail = { ...guests, data: [guests.data[0], ['G001', 'Neha', null, 'Yes']] };
  assert.deepEqual(validate([noEmail, event]).errors, [{ sheet: 'Guests', row: 2, message: 'email is empty.' }]);

  const noHost = { ...event, data: [event.data[0], event.data[1].map((v, i) => (i === 3 ? null : v))] };
  assert.match(validate([guests, noHost]).errors[0].message, /host_email is empty/);
});

test('nonsense values are rejected', async () => {
  const [guests, event] = await sheets();
  const bad = { ...guests, data: [guests.data[0], ['G001', 'A', 'a@b.com', 'maybe'], ['G001', 'B', 'not-an-email', 'No']] };
  const badEvent = { ...event, data: [event.data[0], ['EV-01', 'Dinner', -5, 'h@x.com', 'soon', 1.5]] };
  assert.equal(validate([bad, badEvent]).errors.length, 6);
});

test('non-Excel and missing files get a clear error, not a crash', async () => {
  assert.equal((await post(Buffer.from('hello'))).status, 400);
  assert.equal((await post(null)).status, 400);
  assert.equal((await post(Buffer.alloc(1_100_000))).status, 413);
});

test('header spellings and VIP values a host might use are accepted', async () => {
  const [, event] = await sheets();
  const guests = { sheet: 'guests', data: [['Guest ID', 'Name', 'Email', 'VIP'], ['G001', 'A', 'a@b.com', 'TRUE'], ['G002', 'B', 'b@b.com', null], ['G003', 'C', 'c@b.com', 'n']] };
  const r = validate([guests, event]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.guests.map((g) => g.vip), [true, false, false]);
});

test('an old .xls copy of the template reads the same as the .xlsx', async () => {
  const { read, write, utils } = await import('xlsx');
  const xls = write(read(template, { type: 'buffer' }), { type: 'buffer', bookType: 'biff8' });
  const { readWorkbook } = await import('../lib/workbook.js');
  const fromXls = validate(await readWorkbook(xls));
  assert.deepEqual(fromXls, validate(await sheets()));

  // a broken .xls gets the same named error through the API (no Event sheet: nobody to email, nothing stored)
  const book = read(template, { type: 'buffer' });
  const guestsOnly = utils.book_new();
  utils.book_append_sheet(guestsOnly, book.Sheets.Guests, 'Guests');
  const res = await post(write(guestsOnly, { type: 'buffer', bookType: 'biff8' }));
  assert.equal(res.status, 422);
  assert.equal((await res.json()).errors[0].message, 'The "Event" sheet is missing.');
});

test('a bad file still names the host to tell, when the Event sheet allows it', async () => {
  const [guests, event] = await sheets();
  const r = validate([{ ...guests, data: [guests.data[0]] }, event]);
  assert.deepEqual(r.contact, { code: 'EV-01', host_email: 'host@example.com' });
});
