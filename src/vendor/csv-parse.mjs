export const MAX_CSV_CHARS = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 20_000;
export const MAX_CSV_COLUMNS = 100;

const isLineBreak = character => character === '\r' || character === '\n';

export function parseCSV(text) {
  if (typeof text !== 'string') throw new Error('Expected CSV text.');
  if (text.length > MAX_CSV_CHARS) {
    throw new Error('This CSV exceeds the 2,097,152-character limit.');
  }

  let offset = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
  let line = 1;
  let headers;
  const rows = [];

  function readLineBreak() {
    if (text[offset] === '\r' && text[offset + 1] === '\n') offset += 1;
    offset += 1;
    line += 1;
  }

  function readQuotedField() {
    const firstLine = line;
    offset += 1;
    const start = offset;
    let hasDoubledQuote = false;

    while (offset < text.length) {
      if (text[offset] === '"') {
        if (text[offset + 1] === '"') {
          hasDoubledQuote = true;
          offset += 2;
          continue;
        }
        const field = text.slice(start, offset);
        offset += 1;
        return hasDoubledQuote ? field.replaceAll('""', '"') : field;
      }
      if (isLineBreak(text[offset])) readLineBreak();
      else offset += 1;
    }
    throw new Error(`A quoted CSV field on line ${firstLine} has no closing quote.`);
  }

  function readUnquotedField() {
    const start = offset;
    while (offset < text.length && text[offset] !== ',' && !isLineBreak(text[offset])) {
      if (text[offset] === '"') throw new Error(`Unexpected quote in a CSV field on line ${line}.`);
      offset += 1;
    }
    return text.slice(start, offset);
  }

  function readRecord(firstLine) {
    const fields = [];
    const maxColumns = headers?.length ?? MAX_CSV_COLUMNS;

    for (;;) {
      if (fields.length === maxColumns) {
        if (headers) throw new Error(`CSV row on line ${firstLine} has more than ${maxColumns} fields.`);
        throw new Error(`The CSV header has more than ${MAX_CSV_COLUMNS} columns.`);
      }

      fields.push(text[offset] === '"' ? readQuotedField() : readUnquotedField());
      const delimiter = text[offset];

      if (delimiter === ',') {
        offset += 1;
        continue;
      }
      if (isLineBreak(delimiter)) readLineBreak();
      else if (offset < text.length) {
        throw new Error(`Unexpected text after a closing quote on line ${line}.`);
      }
      return fields;
    }
  }

  while (offset < text.length) {
    if (isLineBreak(text[offset])) {
      readLineBreak();
      continue;
    }
    if (rows.length === MAX_CSV_ROWS) throw new Error('This CSV exceeds the 20,000-data-row limit.');

    const firstLine = line;
    const fields = readRecord(firstLine);
    if (!headers) {
      if (fields.some(field => !field.trim())) throw new Error('The CSV header contains a blank column name.');
      if (new Set(fields).size !== fields.length) throw new Error('The CSV header contains duplicate column names.');
      headers = fields;
    } else {
      if (fields.length !== headers.length) {
        throw new Error(`CSV row on line ${firstLine} has ${fields.length} fields. The header defines ${headers.length}.`);
      }
      rows.push(fields);
    }
  }

  if (!headers) throw new Error('The CSV needs a header row.');
  return { headers, rows };
}
