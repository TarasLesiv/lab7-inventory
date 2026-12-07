import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import pgPromise from 'pg-promise';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { Command } from 'commander';
import { createApp } from './app.js';

const program = new Command();
program
  .name('inventory-service')
  .description('Inventory service with PostgreSQL and photo uploads')
  .helpOption('--help', 'display help')
  .requiredOption('-h, --host <address>', 'server listen address')
  .requiredOption('-p, --port <number>', 'server port')
  .requiredOption('-d, --photo-dir <path>', 'directory for uploaded photos');
program.parse(process.argv);
const options = program.opts();
const port = Number(options.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Invalid port: expected an integer from 1 to 65535');
  process.exit(1);
}
const photoDir = path.resolve(options.photoDir);
await fs.mkdir(photoDir, { recursive: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const specText = await fs.readFile(path.resolve(__dirname, '../openapi.yaml'), 'utf8');
const openapiDocument = YAML.parse(specText);
const pgp = pgPromise();
const db = pgp(process.env.DATABASE_URL || {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'inventory',
  user: process.env.DB_USER || 'inventory',
  password: process.env.DB_PASSWORD || 'replace-this-password'
});

const app = createApp({ db, express, photoDir, swaggerUi, openapiDocument });
const server = app.listen(port, options.host, () => {
  console.log(`Inventory server listening on http://${options.host}:${port}`);
  console.log(`Photos directory: ${photoDir}`);
  console.log(`Swagger UI: http://localhost:${port}/docs`);
});

async function shutdown() {
  server.close(async () => {
    await pgp.end();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
