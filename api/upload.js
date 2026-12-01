import readExcelFile from 'read-excel-file/node';
import { validate } from '../lib/validate.js';

const MAX_BYTES = 1_000_000;
const reject = (status, message) =>
  Response.json({ ok: false, errors: [{ sheet: null, row: null, message }] }, { status });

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
      sheets = await readExcelFile(Buffer.from(await file.arrayBuffer()));
    } catch {
      return reject(400, 'This is not a readable .xlsx file.');
    }

    const result = validate(sheets);
    if (result.errors.length) return Response.json({ ok: false, errors: result.errors }, { status: 422 });
    return Response.json({ ok: true, event: result.event, guests: result.guests });
  },
};
