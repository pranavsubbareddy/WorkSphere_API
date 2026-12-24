const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

async function pipelinePromise(...streams) {
  return pipeline(...streams);
}

function createJsonTransform(handler) {
  return new Transform({
    objectMode: true,
    highWaterMark: 16,
    transform(chunk, encoding, callback) {
      try {
        handler(chunk, callback);
      } catch (error) {
        callback(error);
      }
    },
  });
}

function bufferToReadable(buffer) {
  return Readable.from(buffer);
}

function chunkArray(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

module.exports = { pipelinePromise, createJsonTransform, bufferToReadable, chunkArray };
