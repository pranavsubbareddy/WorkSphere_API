const fs = require('fs');
const path = require('path');
const { pipelinePromise } = require('./streamUtils');

function setDownloadHeaders(res, { fileName, mimeType, size }) {
  const safeName = path.basename(fileName || 'download').replace(/["\r\n]/g, '_');
  const encoded = encodeURIComponent(safeName);
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encoded}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (size !== undefined && size !== null) res.setHeader('Content-Length', size);
}

function setFileStreamHeaders(res, { fileName, mimeType, size }) {
  const safeName = path.basename(fileName || 'file').replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (size !== undefined && size !== null) res.setHeader('Content-Length', size);
}

/**
 * Streams a file to the response with backpressure. The stream is destroyed if
 * the client disconnects early.
 */
async function streamFileToResponse(res, filePath, options = {}) {
  const stat = await fs.promises.stat(filePath);
  if (options.download === false) {
    setFileStreamHeaders(res, { ...options, size: stat.size });
  } else {
    setDownloadHeaders(res, { ...options, size: stat.size });
  }

  const readStream = fs.createReadStream(filePath);
  res.on('close', () => {
    if (!readStream.destroyed) readStream.destroy();
  });

  await pipelinePromise(readStream, res);
}

module.exports = { streamFileToResponse, setDownloadHeaders, setFileStreamHeaders };
