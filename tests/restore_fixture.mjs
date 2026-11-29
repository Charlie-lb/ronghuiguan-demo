import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createApplication } from '../server.mjs';

const directory = path.resolve(process.argv[2]);
assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
assert.ok(path.basename(directory).startsWith('rhg-restore-test-'));
const stamp = '2026-01-01T00:00:00.000Z';
function synthetic(folder, label) {
  const app = createApplication({ dataDir: path.join(directory, folder) });
  app.db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run('test-user', 'synthetic', '合成管理员', 'salt:unused', 'admin', 1, stamp);
  app.db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?,?,?,?)').run('test-customer', label, '', '普通', '', 1, 1, stamp, stamp);
  app.db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(createHash('sha256').update('a'.repeat(64)).digest('hex'), 'test-user', 'synthetic-csrf', Date.now() + 3600000);
  return app;
}
const source = synthetic('备份来源', '备份中的合成顾客');
const manifest = await source.makeBackup(null);
source.db.close();
const target = synthetic('恢复目标', '恢复前的合成顾客');
target.db.close();
console.log(JSON.stringify(manifest));
