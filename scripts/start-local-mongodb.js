#!/usr/bin/env node
/**
 * Starts a persistent local MongoDB server on 127.0.0.1:27017 using the
 * mongod binary provided by mongodb-memory-server. Data is stored in
 * .mongodb-data/ (gitignored) and logs in .mongodb-logs/mongod.log.
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const ifLocalOnly = process.argv.includes('--if-local');
const dataDir = path.resolve(process.env.MONGODB_LOCAL_DATA_DIR || path.join(__dirname, '..', '.mongodb-data'));
const logDir = path.join(__dirname, '..', '.mongodb-logs');
const logFile = path.join(logDir, 'mongod.log');

function parseLocalMongoTarget(mongoUri) {
  if (!mongoUri) return { host: '127.0.0.1', port: 27017 };
  if (!mongoUri.startsWith('mongodb://')) return null;

  const withoutScheme = mongoUri.slice('mongodb://'.length);
  const authority = withoutScheme.split('/')[0].split('?')[0];
  const hostPart = authority.includes('@') ? authority.split('@').pop() : authority;
  if (hostPart.includes(',')) return null;

  let host;
  let port = 27017;
  if (hostPart.startsWith('[')) {
    const closeIdx = hostPart.indexOf(']');
    if (closeIdx === -1) return null;
    host = hostPart.slice(1, closeIdx);
    const rest = hostPart.slice(closeIdx + 1);
    if (rest.startsWith(':')) port = Number(rest.slice(1));
  } else {
    const [h, p] = hostPart.split(':');
    host = h;
    if (p) port = Number(p);
  }

  const normalized = String(host || '').toLowerCase();
  if (!['127.0.0.1', 'localhost', '::1'].includes(normalized)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host: normalized === 'localhost' ? '127.0.0.1' : normalized, port };
}

function resolveTarget() {
  const localTarget = parseLocalMongoTarget(process.env.MONGODB_URI);
  if (ifLocalOnly) {
    if (process.env.NODE_ENV === 'production' || !localTarget) return null;
    return {
      host: process.env.MONGODB_LOCAL_HOST || localTarget.host,
      port: Number(process.env.MONGODB_LOCAL_PORT || localTarget.port),
    };
  }
  return {
    host: process.env.MONGODB_LOCAL_HOST || (localTarget ? localTarget.host : '127.0.0.1'),
    port: Number(process.env.MONGODB_LOCAL_PORT || (localTarget ? localTarget.port : 27017)),
  };
}

function isListening(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function main() {
  const target = resolveTarget();
  if (!target) {
    return;
  }

  const { host, port } = target;
  if (await isListening(host, port)) {
    console.log(`MongoDB is already running at mongodb://${host}:${port}`);
    return;
  }

  const { MongoBinary } = require('mongodb-memory-server-core');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  const binary = await MongoBinary.getPath({ version: process.env.MONGOMS_VERSION || '8.2.3' });
  const child = spawn(
    binary,
    [
      '--dbpath', dataDir,
      '--port', String(port),
      '--bind_ip', host,
      '--logpath', logFile,
      '--logappend',
    ],
    { detached: true, stdio: 'ignore', windowsHide: true }
  );
  child.unref();

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await isListening(host, port)) {
      console.log(`Started local MongoDB at mongodb://${host}:${port} (PID ${child.pid})`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`MongoDB did not become ready. Check ${logFile}`);
}

main().catch((error) => {
  console.error('Failed to start local MongoDB:', error.message);
  process.exit(1);
});
