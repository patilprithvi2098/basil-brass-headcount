// Reads an uploaded Excel file, new (.xlsx) or old (.xls), into
// [{ sheet, data: rows of cells }] with blank cells as null, the shape validate() expects.
import readExcelFile from 'read-excel-file/node';
import { read, utils } from 'xlsx';

// .xls files start with the OLE2 signature; anything else goes to the .xlsx reader.
const isXls = (buf) => buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));

export async function readWorkbook(buf) {
  if (!isXls(buf)) return readExcelFile(buf);
  const book = read(buf, { type: 'buffer', dense: true });
  return book.SheetNames.map((sheet) => ({
    sheet,
    data: utils.sheet_to_json(book.Sheets[sheet], { header: 1, raw: true, defval: null, blankrows: false }),
  }));
}
