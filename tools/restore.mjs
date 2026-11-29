import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { createHash } from 'node:crypto';

// Run only after stopping the application. A known backup is validated before replacing anything.
const args = process.argv.slice(2);
if (args.length !== 2) throw Error('用法：node tools/restore.mjs <备份.sqlite完整路径> <数据目录>');
const source = path.resolve(args[0]);
const dataDir = path.resolve(args[1]);
const dest = path.join(dataDir, 'ronghuiguan.sqlite');
if (source === dest) throw Error('备份不能与当前数据库相同');
const lock = path.join(dataDir, 'server.pid.json');
if (fs.existsSync(lock)) {
  const pid = JSON.parse(fs.readFileSync(lock, 'utf8')).pid;
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('进程锁无效，请检查后重试');
  let running = true;
  try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') running = false; }
  if (running) throw Error('系统仍在运行，或进程状态无法验证。请先停止系统。');
  fs.unlinkSync(lock);
}
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, operation: 'restore' }), { flag: 'wx' });
process.on('exit', () => { try { if (JSON.parse(fs.readFileSync(lock, 'utf8')).pid === process.pid) fs.unlinkSync(lock); } catch {} });
const manifest = JSON.parse(fs.readFileSync(source + '.json', 'utf8'));
const digest = createHash('sha256').update(fs.readFileSync(source)).digest('hex');
if (manifest.sha256 !== digest) throw Error('备份校验值不匹配，停止恢复');
const src = new DatabaseSync(source, { readOnly: true });
try {
  if (src.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('备份数据库损坏');
  if (src.prepare('PRAGMA foreign_key_check').all().length) throw Error('备份包含无效的数据关联，停止恢复');
  if (src.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value !== '1') throw Error('不兼容的数据库版本');
  for (const table of ['users', 'customers', 'employees', 'projects', 'visits', 'transactions', 'appointments', 'audit', 'legacy_reviews']) src.prepare(`SELECT count(*) FROM ${table}`).get();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (fs.existsSync(dest)) {
    const current = new DatabaseSync(dest);
    const previous = path.join(dataDir, 'backups', `before-restore-${stamp}.sqlite`);
    try {
      await backup(current, previous);
      current.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      fs.writeFileSync(previous + '.json', JSON.stringify({ filename: path.basename(previous), createdAt: new Date().toISOString(), sha256: createHash('sha256').update(fs.readFileSync(previous)).digest('hex'), schemaVersion: 1 }, null, 2));
    } finally { current.close(); }
  }
  const staging = path.join(dataDir, 'restore-staging-' + stamp + '.sqlite');
  await backup(src, staging);
  const restored = new DatabaseSync(staging);
  try {
    restored.exec('DELETE FROM sessions;');
    restored.prepare('INSERT INTO audit(user_id,actor,action,entity,record_id,detail,created_at) VALUES(NULL,?,?,?,?,?,?)').run('本机管理员', 'restore', 'system', path.basename(source), JSON.stringify({ backupSha256: digest }), new Date().toISOString());
    restored.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally { restored.close(); }
  // Same-volume rename; original is retained for rollback, never recursively deleted.
  const replaced = path.join(dataDir, 'backups', `replaced-${stamp}.sqlite`);
  if (fs.existsSync(dest)) fs.renameSync(dest, replaced);
  try { fs.renameSync(staging, dest); } catch (e) { if (fs.existsSync(replaced) && !fs.existsSync(dest)) fs.renameSync(replaced, dest); throw e; }
  console.log('恢复完成。原数据库已保留，所有旧登录会话已退出，请重新启动系统。');
} finally { src.close(); }
