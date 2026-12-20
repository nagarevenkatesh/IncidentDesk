import { createInterface } from 'node:readline';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { parseEnvironment } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { User } from '../src/models/User.js';
import { newPasswordSchema } from '../src/validation/password.js';

function parseOptions(args) {
  const values = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!['--name', '--email'].includes(key) || !args[index + 1]) throw new Error('Usage: npm run provision:admin --workspace server -- --name "Full Name" --email "admin@example.com"');
    values[key.slice(2)] = args[index + 1];
    index += 1;
  }
  return values;
}

function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => prompt.question(question, (answer) => { prompt.close(); resolve(answer.trim()); }));
}

function askPassword() {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') throw new Error('Run this command in an interactive terminal so the password can be entered without echo.');
  process.stdout.write('Admin password (hidden, 12+ characters): ');
  input.setEncoding('utf8');
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let password = '';
    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === '\u0003') { reject(new Error('Admin provisioning cancelled')); return; }
        if (character === '\r' || character === '\n') {
          process.stdout.write('\n');
          resolve(password);
          return;
        }
        if (character === '\u007f' || character === '\b') password = password.slice(0, -1);
        else if (character >= ' ') password += character;
      }
    };
    input.on('data', onData);
  }).finally(() => {
    input.removeAllListeners('data');
    input.setRawMode(false);
    input.pause();
  });
}

async function run() {
  const options = parseOptions(process.argv.slice(2));
  const name = options.name ?? await ask('Admin name: ');
  const email = options.email ?? await ask('Admin email: ');
  const password = await askPassword();
  const details = z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(254), password: newPasswordSchema }).parse({ name, email, password });
  const config = parseEnvironment();
  await connectDatabase(config.MONGODB_URI);
  const normalizedEmail = details.email.toLowerCase();
  if (await User.findOne({ email: normalizedEmail })) throw new Error('An account with this email already exists; no user was changed.');
  const passwordHash = await bcrypt.hash(details.password, config.BCRYPT_ROUNDS);
  await User.create({ name: details.name, email: normalizedEmail, passwordHash, passwordPolicyVersion: 2, role: 'admin', isActive: true });
  process.stdout.write('Initial admin account provisioned. No password was displayed or logged.\n');
}

try {
  await run();
} catch (error) {
  const message = /Mongo|Mongoose/.test(error.name ?? '') ? 'MongoDB is unavailable or rejected the connection.' : error.message;
  process.stderr.write(`Admin provisioning failed: ${message}\n`);
  process.exitCode = 1;
} finally {
  await disconnectDatabase().catch(() => {});
}
