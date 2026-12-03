import { AppError } from '@wr/contracts';

/** Hard limits for any imported CSV (A2 S1). Exceeding one rejects the whole file before parsing rows. */
export const CSV_LIMITS = { maxBytes: 2 * 1024 * 1024, maxRows: 5000, maxColumns: 40, maxField: 2000 } as const;

export interface CsvTable {
  header: string[];
  rows: string[][];
  /** 1-based physical line number of each data row's first line (for error receipts). */
  lines: number[];
}

/**
 * Strict RFC 4180 parser. UTF-8 only (invalid sequences are rejected, not replaced), optional BOM stripped, CRLF/LF,
 * quoted fields with doubled quotes and embedded commas/newlines. A bare quote inside an unquoted field, an unterminated
 * quote or text after a closing quote is an error. NUL bytes are rejected. Nothing is ever evaluated.
 */
export function parseCsv(input: Uint8Array | string, limits: Partial<typeof CSV_LIMITS> = {}): CsvTable {
  const L = { ...CSV_LIMITS, ...limits };
  let text: string;
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > L.maxBytes) throw new AppError('VALIDATION_FAILED', `CSV exceeds ${L.maxBytes} bytes`);
    text = input;
  } else {
    if (input.byteLength > L.maxBytes) throw new AppError('VALIDATION_FAILED', `CSV exceeds ${L.maxBytes} bytes`);
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(input);
    } catch {
      throw new AppError('VALIDATION_FAILED', 'CSV is not valid UTF-8');
    }
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('\u0000')) throw new AppError('VALIDATION_FAILED', 'CSV contains NUL bytes');
  const records: string[][] = [];
  const lines: number[] = [];
  let field = '';
  let rec: string[] = [];
  let i = 0;
  let line = 1;
  let recLine = 1;
  let quoted = false;
  let afterQuote = false;
  const pushField = () => {
    if (field.length > L.maxField) throw new AppError('VALIDATION_FAILED', `field longer than ${L.maxField} chars at line ${recLine}`);
    rec.push(field);
    if (rec.length > L.maxColumns) throw new AppError('VALIDATION_FAILED', `more than ${L.maxColumns} columns at line ${recLine}`);
    field = '';
    afterQuote = false;
  };
  const pushRec = () => {
    pushField();
    if (!(rec.length === 1 && rec[0] === '')) {
      records.push(rec);
      lines.push(recLine);
      if (records.length > L.maxRows + 1) throw new AppError('VALIDATION_FAILED', `more than ${L.maxRows} data rows`);
    }
    rec = [];
  };
  while (i < text.length) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        afterQuote = true;
        i++;
        continue;
      }
      if (c === '\n') line++;
      field += c;
      i++;
      continue;
    }
    if (c === ',') {
      pushField();
      i++;
      continue;
    }
    if (c === '\r' || c === '\n') {
      pushRec();
      if (c === '\r' && text[i + 1] === '\n') i++;
      i++;
      line++;
      recLine = line;
      continue;
    }
    if (afterQuote) throw new AppError('VALIDATION_FAILED', `unexpected character after closing quote at line ${line}`);
    if (c === '"') {
      if (field.length > 0) throw new AppError('VALIDATION_FAILED', `bare quote inside unquoted field at line ${line}`);
      quoted = true;
      i++;
      continue;
    }
    field += c;
    i++;
  }
  if (quoted) throw new AppError('VALIDATION_FAILED', 'unterminated quoted field');
  if (field.length > 0 || rec.length > 0 || afterQuote) pushRec();
  if (records.length === 0) throw new AppError('VALIDATION_FAILED', 'CSV has no header row');
  const header = records[0]!.map((h) => h.trim());
  return { header, rows: records.slice(1), lines: lines.slice(1) };
}

/**
 * Spreadsheet formula-injection neutralization for every exported CSV cell: a cell starting with = + - @ TAB or CR (or
 * any control char) is prefixed with a single quote. Then RFC 4180 quoting.
 */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}
