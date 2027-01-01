/*
 * YEH FILE KYA KARTI HAI: Excel (.xlsx) ya CSV file ko browser mein hi padhkar uski lines deta hai.
 *   File server par nahi jaati.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - readSheet: file ki pehli sheet ko lines aur khaanon mein deta hai
 * - parseCsv: CSV text ko lines mein todta hai
 * - push: ek khaana poora karke line mein jodta hai
 * - unzip: .xlsx ke andar ki files nikaalta hai (.xlsx asal mein zip hoti hai)
 * - inflate: compress ki hui file ko kholta hai, size ki had ke saath
 * - parseXlsx: .xlsx ki pehli sheet padhta hai
 * - xml: XML text ko padhne layak banata hai
 * - textOf: ek khaane ke saare text tukde jodta hai
 * - columnOf: "C7" jaise naam se column ka number nikaalta hai
 */

const MAX_FILE = 5 * 1024 * 1024;
const MAX_TEXT = 40 * 1024 * 1024; // what a small file may unpack to
const MAX_COLUMNS = 100;

/** The first sheet of an .xlsx or .csv file, as rows of text. */
export async function readSheet(file: File): Promise<string[][]> {
  if (file.size > MAX_FILE) throw new Error('This file is too big. Keep it under 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zipped && /\.xls$/i.test(file.name))
    throw new Error('This is the old .xls format. Save it as .xlsx or CSV and try again.');
  const rows = zipped ? await parseXlsx(bytes) : parseCsv(new TextDecoder().decode(bytes));
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.slice(0, source.search(/[\r\n]|$/));
  // Excel writes ";" in some regions, and a copied sheet has tabs
  const separator = [',', ';', '\t'].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  )[0];

  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const push = () => {
    rows.at(-1)!.push(cell);
    cell = '';
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) push();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      push();
      rows.push([]);
    } else cell += c;
  }
  push();
  return rows;
}

async function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the list of files sits at the end, before an optional comment
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');

  const files = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('broken zip');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, async () => {
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      return new TextDecoder().decode(method === 0 ? data : await inflate(data));
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

async function inflate(data: Uint8Array) {
  const stream = new Blob([new Uint8Array(data)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = stream.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_TEXT) throw new Error('too big');
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}

async function parseXlsx(bytes: Uint8Array): Promise<string[][]> {
  try {
    const files = await unzip(bytes);
    const read = async (name: string) => xml((await files.get(name)?.()) ?? '<empty/>');

    const book = await read('xl/workbook.xml');
    const relId = book.getElementsByTagName('sheet')[0]?.getAttribute('r:id');
    const links = (await read('xl/_rels/workbook.xml.rels')).getElementsByTagName('Relationship');
    const target = [...links].find((l) => l.getAttribute('Id') === relId)?.getAttribute('Target');
    const path = target?.startsWith('/')
      ? target.slice(1)
      : `xl/${target ?? 'worksheets/sheet1.xml'}`;
    if (!files.has(path)) throw new Error('no sheet');

    const shared = [...(await read('xl/sharedStrings.xml')).getElementsByTagName('si')].map(textOf);
    const sheet = await read(path);
    return [...sheet.getElementsByTagName('row')].map((row) => {
      const cells: string[] = [];
      for (const [i, c] of [...row.getElementsByTagName('c')].entries()) {
        const column = columnOf(c.getAttribute('r')) ?? i;
        if (column >= MAX_COLUMNS) continue;
        const value = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const type = c.getAttribute('t');
        cells[column] =
          type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? textOf(c) : value;
      }
      return Array.from(cells, (cell) => cell ?? '');
    });
  } catch {
    throw new Error('Could not read this Excel file. Save it as CSV and try again.');
  }
}

const xml = (text: string) => new DOMParser().parseFromString(text, 'text/xml');

const textOf = (node: Element) =>
  [...node.getElementsByTagName('t')]
    // pronunciation hints in Asian text repeat the word
    .filter((t) => t.parentElement?.tagName !== 'rPh')
    .map((t) => t.textContent ?? '')
    .join('');

function columnOf(ref: string | null) {
  const letters = ref?.match(/^[A-Z]+/)?.[0];
  if (!letters) return undefined;
  return [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}
