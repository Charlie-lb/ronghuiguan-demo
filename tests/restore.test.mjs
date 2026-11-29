import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createApplication } from '../server.mjs';

// Every database is synthetic and inside a verified OS-temp directory.
// Each restore operation receives an explicit temporary data directory.
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RESTORE = path.join(ROOT, 'tools', 'restore.mjs');
const TOKEN = 'a'.repeat(64);
const digest = value => createHash('sha256').update(value).digest('hex');

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rhg-restore-test-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('rhg-restore-test-'));
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return directory;
}

function command(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: ROOT, windowsHide: true, ...options });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data.toString('utf8'); });
    child.stderr.on('data', data => { stderr += data.toString('utf8'); });
    child.on('error', reject);
    const timeout = setTimeout(() => { child.kill(); reject(Error('Synthetic test subprocess timed out')); }, 20000);
    child.on('close', (status, signal) => { clearTimeout(timeout); resolve({ status, signal, stdout, stderr, pid: child.pid }); });
  });
}

async function fixtures(t) {
  const directory = temporary(t);
  const sourceDir = path.join(directory, '备份来源');
  const targetDir = path.join(directory, '恢复目标');
  // End the creator process before restore to guarantee all Windows SQLite handles are gone.
  const made = await command(process.execPath, [path.join(ROOT, 'tests', 'restore_fixture.mjs'), directory]);
  assert.equal(made.status, 0, made.stderr);
  const manifest = JSON.parse(made.stdout);
  const source = path.join(sourceDir, 'backups', manifest.filename);
  const current = path.join(targetDir, 'ronghuiguan.sqlite');
  return { directory, source, manifest, targetDir, current, currentHash: digest(fs.readFileSync(current)) };
}

const cli = f => command(process.execPath, [RESTORE, f.source, f.targetDir]);
const readDatabase = (file, callback) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return callback(db); } finally { db.close(); }
};
function rewriteManifest(source, updates = {}) {
  const manifest = JSON.parse(fs.readFileSync(source + '.json', 'utf8'));
  fs.writeFileSync(source + '.json', JSON.stringify({ ...manifest, sha256: digest(fs.readFileSync(source)), ...updates }));
}
function assertUnchanged(f) {
  assert.equal(digest(fs.readFileSync(f.current)), f.currentHash, 'Current database changed despite rejected restore');
  assert.equal(readDatabase(f.current, db => db.prepare('SELECT name FROM customers').get().name), '恢复前的合成顾客');
}

test('real restore CLI validates a real app backup, preserves the current database and invalidates old sessions', async t => {
  const f = await fixtures(t);
  const sourceHash = digest(fs.readFileSync(f.source));
  const result = await cli(f);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(digest(fs.readFileSync(f.source)), sourceHash, 'Backup source was modified');
  readDatabase(f.current, db => {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
    assert.equal(db.prepare('SELECT name FROM customers').get().name, '备份中的合成顾客');
    assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n, 0);
    const audit = db.prepare("SELECT * FROM audit WHERE action='restore'").get();
    assert.equal(JSON.parse(audit.detail).backupSha256, sourceHash);
  });
  const before = fs.readdirSync(path.join(f.targetDir, 'backups')).filter(name => /^before-restore-.*\.sqlite$/.test(name));
  const replaced = fs.readdirSync(path.join(f.targetDir, 'backups')).filter(name => /^replaced-.*\.sqlite$/.test(name));
  assert.equal(before.length, 1); assert.equal(replaced.length, 1);
  const retained = path.join(f.targetDir, 'backups', before[0]);
  assert.equal(readDatabase(retained, db => db.prepare('SELECT name FROM customers').get().name), '恢复前的合成顾客');
  assert.equal(JSON.parse(fs.readFileSync(retained + '.json', 'utf8')).sha256, digest(fs.readFileSync(retained)));
  assert.equal(fs.existsSync(path.join(f.targetDir, 'server.pid.json')), false);
  const app = createApplication({ dataDir: f.targetDir });
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
  try {
    const session = await fetch(`http://127.0.0.1:${app.server.address().port}/api/session`, { headers: { Cookie: `rhg_demo_session=${TOKEN}` } });
    assert.equal((await session.json()).user, null, 'A restored backup session still authenticated');
  } finally {
    await new Promise(resolve => { app.server.close(resolve); app.server.closeAllConnections(); });
  }
});

test('manifest SHA mismatch is rejected without changing the current database', async t => {
  const f = await fixtures(t);
  rewriteManifest(f.source, { sha256: '0'.repeat(64) });
  const result = await cli(f);
  assert.notEqual(result.status, 0); assert.match(result.stderr, /校验值不匹配/);
  assertUnchanged(f);
  assert.equal(fs.existsSync(path.join(f.targetDir, 'server.pid.json')), false);
});

test('corrupt SQLite content with an internally matching manifest is rejected before replacement', async t => {
  const f = await fixtures(t);
  fs.writeFileSync(f.source, 'synthetic non-SQLite content'); rewriteManifest(f.source);
  const result = await cli(f);
  assert.notEqual(result.status, 0); assertUnchanged(f);
});

test('incompatible database schema is rejected without changing the current database', async t => {
  const f = await fixtures(t);
  const db = new DatabaseSync(f.source); db.exec("UPDATE meta SET value='999' WHERE key='schema_version'"); db.close();
  rewriteManifest(f.source);
  const result = await cli(f);
  assert.notEqual(result.status, 0); assert.match(result.stderr, /不兼容/); assertUnchanged(f);
});

test('foreign-key violations in an otherwise intact backup are rejected', async t => {
  const f = await fixtures(t);
  const db = new DatabaseSync(f.source); db.exec("PRAGMA foreign_keys=OFF; UPDATE sessions SET user_id='nonexistent-user'"); db.close();
  rewriteManifest(f.source);
  const result = await cli(f);
  assert.notEqual(result.status, 0, 'Restore accepted a source with broken relationships'); assertUnchanged(f);
});

test('a live PID lock blocks restore and is never removed by the rejected operation', async t => {
  const f = await fixtures(t);
  const lock = path.join(f.targetDir, 'server.pid.json');
  const contents = JSON.stringify({ pid: process.pid, operation: 'synthetic-test-owner' });
  fs.writeFileSync(lock, contents);
  const result = await cli(f);
  assert.notEqual(result.status, 0); assert.match(result.stderr, /仍在运行|进程状态/); assertUnchanged(f);
  assert.equal(fs.readFileSync(lock, 'utf8'), contents);
});

test('invalid PID locks fail closed and preserve the current database', async t => {
  const f = await fixtures(t);
  const lock = path.join(f.targetDir, 'server.pid.json');
  fs.writeFileSync(lock, JSON.stringify({ pid: 0 }));
  const result = await cli(f);
  assert.notEqual(result.status, 0); assert.match(result.stderr, /进程锁无效/); assertUnchanged(f);
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, 0);
});

test('a verified dead PID lock is replaced for restore and cleaned on completion', async t => {
  const f = await fixtures(t);
  const exited = await command(process.execPath, ['-e', 'process.exit(0)']);
  assert.throws(() => process.kill(exited.pid, 0), { code: 'ESRCH' });
  fs.writeFileSync(path.join(f.targetDir, 'server.pid.json'), JSON.stringify({ pid: exited.pid }));
  const result = await cli(f);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(f.targetDir, 'server.pid.json')), false);
});

test('using the current database itself as the backup is rejected', async t => {
  const f = await fixtures(t); f.source = f.current;
  const result = await cli(f);
  assert.notEqual(result.status, 0); assert.match(result.stderr, /不能与当前数据库相同/); assertUnchanged(f);
});
