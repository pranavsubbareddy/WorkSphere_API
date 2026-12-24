const csv = require('csv-parser');
const { pipelinePromise, createJsonTransform } = require('./streamUtils');

function normalizeHeader(header) {
  return String(header || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

function createCsvParserStream(options = {}) {
  return csv({
    mapHeaders: ({ header }) => normalizeHeader(header),
    mapValues: ({ value }) => (typeof value === 'string' ? value.trim() : value),
    strict: false,
    skipLines: options.skipLines || 0,
    separator: options.separator || ',',
  });
}

/**
 * Streams rows from a readable CSV source and processes each row asynchronously.
 * Rows are processed one at a time through a Transform so large files are not
 * loaded into memory and backpressure is respected.
 */
async function processCsvStream(readable, rowHandler, options = {}) {
  let processed = 0;
  const processor = createJsonTransform((row, callback) => {
    Promise.resolve()
      .then(() => rowHandler(row, processed))
      .then((result) => {
        processed += 1;
        if (options.onRow) options.onRow(result, row, processed);
        callback();
      })
      .catch(callback);
  });

  await pipelinePromise(readable, createCsvParserStream(options), processor);
  return processed;
}

async function collectCsvRows(readable, options = {}) {
  const rows = [];
  await processCsvStream(readable, (row) => rows.push(row), options);
  return rows;
}

module.exports = { createCsvParserStream, processCsvStream, collectCsvRows, normalizeHeader };
