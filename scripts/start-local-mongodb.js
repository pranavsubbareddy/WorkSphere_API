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
const { MongoBinary } = require('mongodb-memory-server-core');

const host = process.env.MONGODB_LOCAL_HOST || '127.0.0.1';
const port = Number(process.env.MONGODB_LOCAL_PORT || 27017);
const dataDir = path.resolve(process.env.MONGODB_LOCAL_DATA_DIR || path.join(__dirname, '..', '.mongodb-data'));
const logDir = path.join(__dirname, '..', '.mongodb-logs');
const logFile = path.join(logDir, 'mongod.log');

function isListening() {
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
  if (await isListening()) {
    console.log(`MongoDB is already running at mongodb://${host}:${port}`);
    return;
  }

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
    if (await isListening()) {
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
