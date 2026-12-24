const { Transform } = require('stream');
const { Readable } = require('stream');
const { Parser } = require('json2csv');

function escapeCsvValue(value) {
  if (value === null || value === undefined) return '';
  const stringValue = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\r\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

/**
 * Transform stream that converts object rows into CSV text with proper escaping.
 * Writes a header row on the first chunk. Supports backpressure through the
 * standard Transform highWaterMark mechanism.
 */
class CsvRowTransform extends Transform {
  constructor(fields = [], options = {}) {
    super({ writableObjectMode: true, readableObjectMode: false, highWaterMark: options.highWaterMark || 16 });
    this.fields = fields;
    this.headerWritten = false;
    this.includeHeader = options.includeHeader !== false;
  }

  _writeHeader() {
    if (this.includeHeader && this.fields.length) {
      this.push(`${this.fields.map(escapeCsvValue).join(',')}\n`);
    }
    this.headerWritten = true;
  }

  _transform(row, encoding, callback) {
    try {
      if (!this.headerWritten) {
        if (!this.fields.length) this.fields = Object.keys(row).filter((key) => key !== '_id' && key !== '__v');
        this._writeHeader();
      }
      const line = this.fields.map((field) => escapeCsvValue(row[field])).join(',');
      callback(null, `${line}\n`);
    } catch (error) {
      callback(error);
    }
  }

  _flush(callback) {
    try {
      if (!this.headerWritten) {
        if (!this.fields.length) this.fields = [];
        this._writeHeader();
      }
      callback();
    } catch (error) {
      callback(error);
    }
  }
}

function createCsvTransform(fields, options = {}) {
  return new CsvRowTransform(fields, options);
}

/**
 * Helper to serialize a small result set with json2csv (used by reports).
 */
function objectsToCsv(rows, fields = []) {
  const effectiveFields = fields.length ? fields : rows.length ? Object.keys(rows[0]) : [];
  if (!effectiveFields.length) return '';
  const parser = new Parser({ fields: effectiveFields, eol: '\n' });
  return parser.parse(rows);
}

function csvStringStream(csvText) {
  const readable = new Readable({ read() {} });
  readable.push(csvText);
  readable.push(null);
  return readable;
}

module.exports = { CsvRowTransform, createCsvTransform, objectsToCsv, csvStringStream, escapeCsvValue };
