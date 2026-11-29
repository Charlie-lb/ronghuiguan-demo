import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, localDate } from '../server.mjs';

// Every fixture uses synthetic records and an isolated OS temporary directory.
// Inject an empty temporary application database for each independent test.
const PASSWORD = 'SyntheticOnly937!';
function tempDirectory() {
  const root = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, 'rhg-server-test-'));
  return dir;
}
async function fixture(t, { setup = true, dataDir } = {}) {
  const dir = dataDir || tempDirectory(t);
  const app = createApplication({ dataDir: dir });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  let closed = false;
  const stop = async () => {
    if (closed) return;
    closed = true;
    await new Promise((resolve, reject) => {
      app.server.close(error => error ? reject(error) : resolve());
      app.server.closeAllConnections();
    });
  };
  t.after(async () => {
    await stop();
    const resolved = path.resolve(dir);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('rhg-server-test-'));
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (route, { method = 'GET', body, user, headers = {} } = {}) => {
    const finalHeaders = { ...user?.cookie ? { Cookie: user.cookie } : {}, ...headers };
    if (body !== undefined) finalHeaders['Content-Type'] ??= 'application/json';
    if (user?.csrfToken && !Object.hasOwn(headers, 'X-CSRF-Token')) finalHeaders['X-CSRF-Token'] = user.csrfToken;
    const response = await fetch(base + route, { method, headers: finalHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
    const raw = await response.text();
    let json; try { json = JSON.parse(raw); } catch {}
    return { status: response.status, json, raw, headers: response.headers };
  };
  const login = async username => {
    const r = await call('/api/login', { method: 'POST', body: { username, password: PASSWORD } });
    assert.equal(r.status, 200, r.raw);
    return { ...r.json, cookie: r.headers.get('set-cookie').split(';')[0] };
  };
  let admin;
  if (setup) {
    const r = await call('/api/setup', { method: 'POST', body: { username: 'owner', name: '测试管理员', password: PASSWORD } });
    assert.equal(r.status, 201, r.raw);
    admin = { ...r.json, cookie: r.headers.get('set-cookie').split(';')[0] };
  }
  const create = async (entity, body, user = admin, headers = {}) => {
    const r = await call(`/api/${entity}`, { method: 'POST', body, user, headers });
    assert.equal(r.status, 201, r.raw);
    return r.json;
  };
  const person = async (role, username = role) => {
    const record = await create('users', { username, name: `测试${role}`, role, password: PASSWORD });
    return { ...(await login(username)), id: record.id };
  };
  const catalog = async ({ employeeName = '测试员工', durationMinutes = 60 } = {}) => ({
    customer: await create('customers', { name: '测试顾客', phone: '00000000000' }),
    employee: await create('employees', { name: employeeName }),
    project: await create('projects', { name: '测试护理', priceCents: 12345, durationMinutes }),
  });
  return { ...app, dataDir: dir, base, call, login, admin, create, person, catalog, stop };
}
const visit = c => ({ date: localDate(), customerId: c.customer.id, employeeId: c.employee.id, projectId: c.project.id, quantity: 1, consumptionCents: 10001 });
const money = (kind, amountCents = 10001, date = localDate()) => ({ date, kind, amountCents, category: '测试用途', method: '现金' });
const booking = (c, time = '10:00') => ({ ...visit(c), date: '2099-01-12', time, status: 'scheduled' });

function seedLegacy(dir) {
  const db = new DatabaseSync(path.join(dir, 'legacy.sqlite'));
  db.exec(`
    CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT);
    INSERT INTO metadata VALUES('summary','{}');
    CREATE TABLE files(id TEXT PRIMARY KEY,relative_path TEXT,name TEXT,extension TEXT,size_bytes INTEGER,sha256 TEXT,modified_at TEXT,category TEXT,period_year INTEGER,period_month INTEGER,status TEXT,metadata_json TEXT);
    CREATE TABLE sheets(id TEXT PRIMARY KEY,file_id TEXT,name TEXT,row_count INTEGER,column_count INTEGER,nonempty_row_count INTEGER,classification TEXT,headers_json TEXT,metadata_json TEXT);
    CREATE TABLE rows(source_id TEXT PRIMARY KEY,file_id TEXT,sheet_id TEXT,sheet_name TEXT,row_number INTEGER,cells_json TEXT);
    CREATE TABLE candidates(source_id TEXT PRIMARY KEY,kind TEXT,file_id TEXT,relative_path TEXT,sheet_name TEXT,row_number INTEGER,date_hint TEXT,raw_json TEXT,review_status TEXT);
    CREATE TABLE issues(id TEXT PRIMARY KEY,file_id TEXT,sheet_name TEXT,row_number INTEGER,cell TEXT,code TEXT,severity TEXT,message TEXT,details_json TEXT);
    CREATE TABLE review_decisions(source_id TEXT PRIMARY KEY,source_sha256 TEXT,decision TEXT,note TEXT,reviewed_by TEXT,reviewed_at TEXT);
  `);
  for (const suffix of ['a', 'b']) {
    db.prepare('INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(`file-${suffix}`, `copy-${suffix}.xlsx`, `copy-${suffix}.xlsx`, '.xlsx', 123, 'd'.repeat(64), '2026-01-12', 'daily_register', 2026, 1, 'parsed', '{}');
    db.prepare('INSERT INTO sheets VALUES(?,?,?,?,?,?,?,?,?)').run(`sheet-${suffix}`, `file-${suffix}`, '12日', 2, 2, 2, 'daily_register', '[]', '{}');
    db.prepare('INSERT INTO rows VALUES(?,?,?,?,?,?)').run(`source-${suffix}`, `file-${suffix}`, `sheet-${suffix}`, '12日', 2, '[{"address":"A2","value":"测试顾客"}]');
    db.prepare('INSERT INTO candidates VALUES(?,?,?,?,?,?,?,?,?)').run(`source-${suffix}`, 'visit', `file-${suffix}`, `copy-${suffix}.xlsx`, '12日', 2, '2026-01-12', '{"ledgerEligible":false}', 'pending');
  }
  db.close();
}

test('setup validates strong passwords, closes permanently, and stores only salted hashes', async t => {
  const f = await fixture(t, { setup: false });
  assert.equal((await f.call('/api/session')).json.setupRequired, true);
  for (const password of ['short1', 'abcdefghijklmnop', '1234567890123456']) {
    assert.equal((await f.call('/api/setup', { method: 'POST', body: { username: 'owner', name: '测试', password } })).status, 400);
  }
  const r = await f.call('/api/setup', { method: 'POST', body: { username: 'owner', name: '测试', password: PASSWORD } });
  assert.equal(r.status, 201, r.raw);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.match(r.headers.get('set-cookie'), /SameSite=Strict/);
  assert.equal((await f.call('/api/setup', { method: 'POST', body: { username: 'other', name: '测试', password: PASSWORD } })).status, 409);
  const stored = f.db.prepare('SELECT password_hash FROM users').get().password_hash;
  assert.notEqual(stored, PASSWORD);
  assert.match(stored, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.ok(!r.raw.includes('password_hash'));
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const token = cookie.split('=')[1];
  assert.equal(f.db.prepare('SELECT token_hash FROM sessions').get().token_hash, createHash('sha256').update(token).digest('hex'));
  assert.ok(!fs.readFileSync(path.join(f.dataDir, 'ronghuiguan.sqlite')).includes(Buffer.from(PASSWORD)));
});

test('login rejects wrong passwords, is case-insensitive, and throttles repeated failures', async t => {
  const f = await fixture(t);
  assert.equal((await f.login('OWNER')).user.username, 'owner');
  for (let n = 0; n < 10; n++) {
    const r = await f.call('/api/login', { method: 'POST', body: { username: 'owner', password: 'IncorrectPassword123' } });
    assert.equal(r.status, 401, r.raw);
    assert.equal(r.json.error, '账号或密码不正确');
  }
  assert.equal((await f.call('/api/login', { method: 'POST', body: { username: 'owner', password: PASSWORD } })).status, 429);
});

test('authentication, CSRF, origins, cross-site metadata, and content types are enforced', async t => {
  const f = await fixture(t);
  for (const route of ['/api/bootstrap', '/api/customers', '/api/reports', '/api/users', '/api/system', '/api/audit']) assert.equal((await f.call(route)).status, 401, route);
  const body = { name: '测试顾客' };
  for (const headers of [{ 'X-CSRF-Token': '' }, { 'X-CSRF-Token': 'wrong' }, { Origin: 'https://attacker.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await f.call('/api/customers', { method: 'POST', body, user: f.admin, headers })).status, 403);
  }
  assert.equal((await f.call('/api/customers', { method: 'POST', body, user: f.admin, headers: { Origin: f.base } })).status, 201);
  assert.equal((await f.call('/api/customers', { method: 'POST', body, user: f.admin, headers: { 'Content-Type': 'text/plain' } })).status, 415);
  const malformed = await fetch(f.base + '/api/customers', { method: 'POST', headers: { Cookie: f.admin.cookie, 'X-CSRF-Token': f.admin.csrfToken, 'Content-Type': 'application/json' }, body: '{invalid' });
  assert.equal(malformed.status, 400);
  assert.equal((await f.call('/api/customers', { method: 'POST', body: [], user: f.admin })).status, 400);
  assert.equal((await f.call('/api/customers', { method: 'POST', body: { name: 'x'.repeat(70000) }, user: f.admin })).status, 413);
});

test('roles prevent cash, history, audit and account leaks while staff can register services', async t => {
  const f = await fixture(t); const c = await f.catalog();
  await f.create('transactions', money('receipt', 54321));
  const staff = await f.person('staff'); const manager = await f.person('manager'); const viewer = await f.person('viewer');
  for (const route of ['/api/transactions', '/api/reports', '/api/export', '/api/legacy', '/api/legacy/files/a', '/api/users', '/api/audit', '/api/system']) {
    assert.equal((await f.call(route, { user: staff })).status, 403, route);
  }
  const bootstrap = await f.call('/api/bootstrap', { user: staff });
  assert.equal(bootstrap.status, 200);
  assert.deepEqual(bootstrap.json.transactions, []);
  assert.equal(bootstrap.json.summary.monthReceiptsCents, null);
  assert.equal(bootstrap.json.legacy, null);
  assert.ok(!bootstrap.raw.includes('54321'));
  // Staff is allowed reference prices and recorded consumption, but no cash flows.
  await f.create('visits', visit(c), staff);
  for (const [entity, body] of [['projects', { name: '越权', priceCents: 1 }], ['transactions', money('receipt')], ['users', { username: 'intruder', name: '越权', password: PASSWORD, role: 'admin' }]]) {
    assert.equal((await f.call(`/api/${entity}`, { method: 'POST', body, user: staff })).status, 403, entity);
  }
  assert.equal((await f.call('/api/backup', { method: 'POST', body: {}, user: manager })).status, 403);
  assert.equal((await f.call('/api/users', { user: manager })).status, 403);
  assert.equal((await f.call('/api/transactions', { user: viewer })).status, 200);
  assert.equal((await f.call('/api/customers', { method: 'POST', body: { name: '越权' }, user: viewer })).status, 403);
});

test('customer uniqueness, optimistic versions, and inactive references preserve data', async t => {
  const f = await fixture(t); const c = await f.catalog();
  assert.equal((await f.call('/api/customers', { method: 'POST', user: f.admin, body: { name: '重复电话', phone: '000-0000-0000' } })).status, 409);
  const edited = await f.call(`/api/customers/${c.customer.id}`, { method: 'PUT', user: f.admin, body: { ...c.customer, name: '已修改', version: 1 } });
  assert.equal(edited.status, 200); assert.equal(edited.json.version, 2);
  assert.equal((await f.call(`/api/customers/${c.customer.id}`, { method: 'PUT', user: f.admin, body: { ...c.customer, name: '覆盖新值', version: 1 } })).status, 409);
  assert.equal(f.db.prepare('SELECT name FROM customers WHERE id=?').get(c.customer.id).name, '已修改');
  assert.equal((await f.call(`/api/customers/${c.customer.id}`, { method: 'PUT', user: f.admin, body: { ...edited.json, active: false } })).status, 200);
  assert.equal((await f.call('/api/visits', { method: 'POST', user: f.admin, body: visit(c) })).status, 400);
});

test('integer cents and real calendar dates reject invalid and future accounting data', async t => {
  const f = await fixture(t); const c = await f.catalog();
  for (const amountCents of [0, -1, 1.5, '100', null, 1000000001]) assert.equal((await f.call('/api/transactions', { method: 'POST', user: f.admin, body: money('receipt', amountCents) })).status, 400, String(amountCents));
  for (const date of ['2026-02-29', '2026-04-31', '2099-01-01', '26-01-01', '2026-13-01']) {
    assert.equal((await f.call('/api/transactions', { method: 'POST', user: f.admin, body: money('receipt', 100, date) })).status, 400, date);
    assert.equal((await f.call('/api/visits', { method: 'POST', user: f.admin, body: { ...visit(c), date } })).status, 400, date);
  }
  await f.create('transactions', money('receipt', 1, '2024-02-29'));
  assert.equal((await f.call('/api/reports?month=2024-02', { user: f.admin })).json.receiptsCents, 1);
  for (const month of ['2024-00', '2024-13', "invalid-month"]) assert.equal((await f.call(`/api/reports?month=${encodeURIComponent(month)}`, { user: f.admin })).status, 400);
});

test('reports separate receipts, expenses, refunds and consumption and exclude void entries', async t => {
  const f = await fixture(t); const c = await f.catalog();
  const service = await f.create('visits', { ...visit(c), quantity: 3, consumptionCents: 12345 });
  await f.create('transactions', money('receipt', 10001));
  const refund = await f.create('transactions', money('refund', 1001));
  await f.create('transactions', money('expense', 3001));
  let r = (await f.call('/api/reports', { user: f.admin })).json;
  assert.deepEqual([r.receiptsCents, r.refundsCents, r.expensesCents, r.netCashCents, r.consumptionCents, r.visitCount, r.customerCount], [10001, 1001, 3001, 5999, 12345, 1, 1]);
  assert.equal((await f.call(`/api/visits/${service.id}`, { method: 'PUT', user: f.admin, body: { ...visit(c), version: 1 } })).status, 405);
  assert.equal((await f.call(`/api/transactions/${refund.id}/void`, { method: 'POST', user: f.admin, body: { reason: '' } })).status, 400);
  for (const [entity, id] of [['transactions', refund.id], ['visits', service.id]]) {
    assert.equal((await f.call(`/api/${entity}/${id}/void`, { method: 'POST', user: f.admin, body: { reason: '测试更正' } })).status, 200);
    assert.equal((await f.call(`/api/${entity}/${id}/void`, { method: 'POST', user: f.admin, body: { reason: '再次作废' } })).status, 409);
  }
  r = (await f.call('/api/reports', { user: f.admin })).json;
  assert.deepEqual([r.refundsCents, r.netCashCents, r.consumptionCents, r.visitCount], [0, 7000, 0, 0]);
  assert.equal(f.db.prepare('SELECT count(*) n FROM visits').get().n, 1);
  assert.equal(f.db.prepare("SELECT count(*) n FROM audit WHERE action='void'").get().n, 2);
});

test('CSV protects formula-like names and preserves integer-cent totals', async t => {
  const f = await fixture(t); const c = await f.catalog({ employeeName: '=SUM(1,2)' });
  await f.create('visits', { ...visit(c), consumptionCents: 123 });
  await f.create('transactions', money('receipt', 123));
  const r = await f.call('/api/export', { user: f.admin });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.ok(r.raw.includes('"\'=SUM(1,2)"'));
  assert.ok(r.raw.includes('"1.23"'));
  assert.match(r.headers.get('content-disposition'), /^attachment;/);
});

test('appointments reject interval overlaps, allow adjacency and release cancelled slots', async t => {
  const f = await fixture(t); const c = await f.catalog({ durationMinutes: 60 });
  const a = await f.create('appointments', booking(c));
  for (const time of ['09:30', '10:00', '10:59']) assert.equal((await f.call('/api/appointments', { method: 'POST', user: f.admin, body: booking(c, time) })).status, 409, time);
  await f.create('appointments', booking(c, '11:00'));
  assert.equal((await f.call('/api/appointments', { method: 'POST', user: f.admin, body: booking(c, '23:30') })).status, 400);
  assert.equal((await f.call(`/api/appointments/${a.id}`, { method: 'PUT', user: f.admin, body: { ...booking(c), status: 'cancelled', version: 1 } })).status, 200);
  await f.create('appointments', booking(c));
});

test('existing appointment duration is preserved after a project duration change', async t => {
  const f = await fixture(t); const c = await f.catalog({ durationMinutes: 60 });
  await f.create('appointments', booking(c, '10:00'));
  assert.equal((await f.call(`/api/projects/${c.project.id}`, { method: 'PUT', user: f.admin, body: { ...c.project, durationMinutes: 120, version: 1 } })).status, 200);
  // The old booking still ends at 11:00; only the new booking uses 120 minutes.
  assert.equal((await f.call('/api/appointments', { method: 'POST', user: f.admin, body: booking(c, '11:00') })).status, 201);
});

test('existing appointments can be cancelled after their references are disabled but new bookings cannot use them', async t => {
  const f = await fixture(t); const c = await f.catalog();
  const appointment = await f.create('appointments', booking(c));
  for (const [entity, record] of [['customers', c.customer], ['employees', c.employee], ['projects', c.project]]) {
    const disabled = await f.call(`/api/${entity}/${record.id}`, { method: 'PUT', user: f.admin, body: { ...record, active: false, version: 1 } });
    assert.equal(disabled.status, 200, disabled.raw);
  }
  const cancelled = await f.call(`/api/appointments/${appointment.id}`, { method: 'PUT', user: f.admin, body: { ...booking(c), status: 'cancelled', version: 1 } });
  assert.equal(cancelled.status, 200, cancelled.raw);
  assert.equal(cancelled.json.status, 'cancelled');
  assert.equal(cancelled.json.durationMinutes, 60);
  assert.equal((await f.call('/api/appointments', { method: 'POST', user: f.admin, body: booking(c, '12:00') })).status, 400);
});

test('idempotency handles concurrent retries and rejects reuse for different data or users', async t => {
  const f = await fixture(t); const key = randomUUID();
  const request = { method: 'POST', user: f.admin, body: { name: '只生成一次' }, headers: { 'X-Idempotency-Key': key } };
  const [a, b] = await Promise.all([f.call('/api/customers', request), f.call('/api/customers', request)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(a.json.id, b.json.id);
  assert.equal(f.db.prepare('SELECT count(*) n FROM customers').get().n, 1);
  assert.equal((await f.call('/api/customers', { ...request, body: { name: '另一个人' } })).status, 409);
  const manager = await f.person('manager');
  assert.equal((await f.call('/api/customers', { ...request, user: manager })).status, 409);
  assert.equal((await f.call('/api/customers', { ...request, headers: { 'X-Idempotency-Key': 'bad' } })).status, 400);
});

test('password changes revoke old sessions; disabled users and self-demotion are rejected', async t => {
  const f = await fixture(t); const staff = await f.person('staff');
  const oldAdmin = await f.login('owner');
  assert.equal((await f.call('/api/password', { method: 'POST', user: f.admin, body: { currentPassword: 'Wrong123456789', password: 'AnotherPassword123' } })).status, 400);
  const changed = await f.call('/api/password', { method: 'POST', user: f.admin, body: { currentPassword: PASSWORD, password: 'AnotherPassword123' } });
  assert.equal(changed.status, 200);
  assert.equal((await f.call('/api/bootstrap', { user: oldAdmin })).status, 401);
  const freshAdmin = { ...changed.json, cookie: changed.headers.get('set-cookie').split(';')[0] };
  assert.equal((await f.call(`/api/users/${freshAdmin.user.id}`, { method: 'PUT', user: freshAdmin, body: { name: '测试管理员', role: 'staff', active: true } })).status, 400);
  assert.equal((await f.call(`/api/users/${staff.id}`, { method: 'PUT', user: freshAdmin, body: { name: '禁用测试', role: 'staff', active: false } })).status, 200);
  assert.equal((await f.call('/api/bootstrap', { user: staff })).status, 401);
  assert.equal((await f.call('/api/login', { method: 'POST', body: { username: 'staff', password: PASSWORD } })).status, 401);
});

test('backup integrity and isolated restore retain users, transactions, audit and references', async t => {
  const f = await fixture(t); const c = await f.catalog();
  await f.create('visits', visit(c)); await f.create('transactions', money('receipt', 23456));
  const r = await f.call('/api/backup', { method: 'POST', user: f.admin, body: {} });
  assert.equal(r.status, 201, r.raw);
  assert.equal(path.basename(r.json.filename), r.json.filename);
  const backupPath = path.join(f.dataDir, 'backups', r.json.filename);
  const buffer = fs.readFileSync(backupPath);
  assert.equal(createHash('sha256').update(buffer).digest('hex'), r.json.sha256);
  assert.equal(JSON.parse(fs.readFileSync(backupPath + '.json', 'utf8')).sha256, r.json.sha256);
  const restoredDir = tempDirectory(t);
  fs.writeFileSync(path.join(restoredDir, 'ronghuiguan.sqlite'), buffer);
  const restored = await fixture(t, { setup: false, dataDir: restoredDir });
  assert.equal(restored.setupRequired(), false);
  assert.equal(restored.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(restored.db.prepare('PRAGMA foreign_key_check').all(), []);
  const user = await restored.login('owner');
  const state = (await restored.call('/api/bootstrap', { user })).json;
  assert.equal(state.customers[0].id, c.customer.id);
  assert.equal(state.visits.length, 1); assert.equal(state.transactions[0].amountCents, 23456);
  assert.ok(restored.db.prepare('SELECT count(*) n FROM audit').get().n >= 6);
});

test('legacy conversion requires explicit review and cannot post identical source files twice', async t => {
  const f = await fixture(t); seedLegacy(f.dataDir); const c = await f.catalog();
  assert.equal((await f.call('/api/legacy/convert', { method: 'POST', user: f.admin, body: { ...visit(c), sourceId: 'source-a' } })).status, 400);
  for (const sourceId of ['source-a', 'source-b']) assert.equal((await f.call('/api/legacy/reviews', { method: 'POST', user: f.admin, body: { sourceId, decision: 'confirmed', note: '核对测试原始行' } })).status, 200);
  const first = await f.call('/api/legacy/convert', { method: 'POST', user: f.admin, body: { ...visit(c), sourceId: 'source-a' } });
  assert.equal(first.status, 201, first.raw);
  assert.equal((await f.call('/api/legacy/convert', { method: 'POST', user: f.admin, body: { ...visit(c), sourceId: 'source-a' } })).status, 409);
  const copy = await f.call('/api/legacy/convert', { method: 'POST', user: f.admin, body: { ...visit(c), sourceId: 'source-b' } });
  assert.ok([400, 409].includes(copy.status), `Identical source copy was posted: ${copy.status} ${copy.raw}`);
  assert.equal(f.db.prepare('SELECT count(*) n FROM visits').get().n, 1);
});

test('changing a source file invalidates prior review before conversion', async t => {
  const f = await fixture(t); seedLegacy(f.dataDir); const c = await f.catalog();
  assert.equal((await f.call('/api/legacy/reviews', { method: 'POST', user: f.admin, body: { sourceId: 'source-a', decision: 'confirmed', note: '旧文件核对' } })).status, 200);
  assert.equal((await f.call('/api/legacy', { user: f.admin })).json.summary.reviewedCount, 1);
  const legacy = new DatabaseSync(path.join(f.dataDir, 'legacy.sqlite'));
  legacy.prepare('UPDATE files SET sha256=? WHERE id=?').run('e'.repeat(64), 'file-a');
  legacy.prepare('UPDATE rows SET cells_json=? WHERE source_id=?').run('[{"address":"A2","value":"变化后的顾客"}]', 'source-a');
  legacy.close();
  assert.equal((await f.call('/api/legacy', { user: f.admin })).json.summary.reviewedCount, 0);
  const r = await f.call('/api/legacy/convert', { method: 'POST', user: f.admin, body: { ...visit(c), sourceId: 'source-a' } });
  assert.ok([400, 409].includes(r.status), `Stale review permitted posting: ${r.status} ${r.raw}`);
  assert.equal(f.db.prepare('SELECT count(*) n FROM visits').get().n, 0);
});

test('legacy catalog joins source details, supports absent archives and handles empty issue details', async t => {
  const f = await fixture(t);
  const empty = await f.call('/api/legacy', { user: f.admin });
  assert.equal(empty.status, 200); assert.equal(empty.json.summary.available, false);
  assert.deepEqual(empty.json.files, []); assert.deepEqual(empty.json.issues, []);
  seedLegacy(f.dataDir);
  const l = new DatabaseSync(path.join(f.dataDir, 'legacy.sqlite'));
  l.prepare('INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?)').run('warning-1', 'file-a', '12日', 2, 'A2', 'sample_warning', 'warning', '测试警告', null);
  l.prepare('INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?)').run('error-1', 'file-b', '12日', 2, 'A2', 'sample_error', 'error', '测试错误', '');
  l.close();
  const r = await f.call('/api/legacy', { user: f.admin });
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.json.summary.available, true);
  assert.deepEqual([r.json.summary.fileCount, r.json.summary.sheetCount, r.json.summary.nonEmptyRowCount, r.json.summary.candidateCount, r.json.summary.issueCount], [2, 2, 2, 2, 2]);
  assert.equal(r.json.files.length, 2); assert.equal(r.json.files[0].sheetCount, 1);
  assert.equal(r.json.issues[0].severity, 'error');
  assert.equal(r.json.issues[0].fileName, 'copy-b.xlsx');
  assert.equal(r.json.issues[0].relativePath, 'copy-b.xlsx');
  assert.deepEqual(r.json.issues.map(v => v.details), [{}, {}]);
  const file = await f.call('/api/legacy/files/file-a', { user: f.admin });
  assert.equal(file.status, 200); assert.equal(file.json.file.sha256, 'd'.repeat(64));
  assert.equal(file.json.sheets[0].id, 'sheet-a');
  assert.equal((await f.call('/api/legacy/files/missing', { user: f.admin })).status, 404);
});

test('legacy rows preserve cell coordinates, paginate, escape LIKE searches and enforce bounds', async t => {
  const f = await fixture(t); seedLegacy(f.dataDir);
  const l = new DatabaseSync(path.join(f.dataDir, 'legacy.sqlite'));
  for (const [row, value] of [[3, '100%_计划'], [4, '100abcZ计划'], [5, '普通行']]) {
    l.prepare('INSERT INTO rows VALUES(?,?,?,?,?,?)').run(`source-extra-${row}`, 'file-a', 'sheet-a', '12日', row, JSON.stringify([{ address: `A${row}`, column: 1, value }]));
  }
  l.close();
  const first = await f.call('/api/legacy/sheets/sheet-a?offset=0&limit=2', { user: f.admin });
  assert.equal(first.status, 200, first.raw);
  assert.equal(first.json.total, 4);
  assert.deepEqual(first.json.rows.map(v => v.row), [2, 3]);
  assert.equal(first.json.rows[0].candidateKind, 'visit');
  assert.equal(first.json.rows[0].cells[0].address, 'A2');
  assert.equal(first.json.rows[0].review, null); assert.equal(first.json.rows[0].converted, false);
  const next = await f.call('/api/legacy/sheets/sheet-a?offset=2&limit=2', { user: f.admin });
  assert.deepEqual(next.json.rows.map(v => v.row), [4, 5]);
  assert.equal(next.json.rows[0].candidateKind, null);
  const literal = await f.call('/api/legacy/sheets/sheet-a?q=' + encodeURIComponent('%_'), { user: f.admin });
  assert.equal(literal.status, 200); assert.equal(literal.json.total, 1); assert.equal(literal.json.rows[0].row, 3);
  const unmatched = await f.call('/api/legacy/sheets/sheet-a?q=' + encodeURIComponent('Missing demo row'), { user: f.admin });
  assert.equal(unmatched.status, 200); assert.equal(unmatched.json.total, 0);
  for (const query of ['offset=-1', 'offset=1.5', 'limit=0', 'limit=101', 'limit=oops', 'q=' + 'x'.repeat(101)]) assert.equal((await f.call('/api/legacy/sheets/sheet-a?' + query, { user: f.admin })).status, 400, query);
  assert.equal((await f.call('/api/legacy/sheets/missing', { user: f.admin })).status, 404);
  await f.call('/api/legacy/reviews', { method: 'POST', user: f.admin, body: { sourceId: 'source-a', decision: 'confirmed', note: '已核对示例' } });
  const checked = await f.call('/api/legacy/sheets/sheet-a?limit=1', { user: f.admin });
  assert.equal(checked.json.rows[0].review.decision, 'confirmed');
});

test('an administrator changed to staff loses administrative access', async t => {
  const f = await fixture(t);
  const secondary = await f.person('admin', 'secondadmin');
  assert.equal((await f.call('/api/users', { user: secondary })).status, 200);
  const changed = await f.call(`/api/users/${secondary.id}`, {
    method: 'PUT', user: f.admin, body: { name: '测试员工', role: 'staff', active: true },
  });
  assert.equal(changed.status, 200);
  assert.equal((await f.call('/api/users', { user: secondary })).status, 401);
  const freshLogin = await f.login('secondadmin');
  assert.equal((await f.call('/api/users', { user: freshLogin })).status, 403);
  assert.equal(f.db.prepare("SELECT count(*) n FROM users WHERE role='admin' AND active=1").get().n, 1);
});

test('static allowlist blocks source, configuration, database and unpublished files', async t => {
  const f = await fixture(t);
  const rawRequest = (requestPath, host) => new Promise((resolve, reject) => {
    const req = http.request(f.base, { path: requestPath, headers: host ? { Host: host } : {} }, res => {
      let body = ''; res.on('data', b => { body += b; }); res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    }); req.on('error', reject); req.end();
  });
  for (const name of ['/server.mjs', '/.env', '/ronghuiguan.sqlite', '/package.json', '/README.md', '/tools/restore.mjs']) {
    const r = await rawRequest(name);
    assert.equal(r.status, 404, name);
    assert.ok(!r.body.includes('createApplication'));
  }
  assert.equal((await rawRequest('/api/health', 'attacker.example')).status, 403);
  const health = await rawRequest('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.equal(health.headers['cache-control'], 'no-store');
  assert.match(health.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(health.headers['x-frame-options'], 'DENY');
});
