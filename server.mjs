import http from 'node:http';
import https from 'node:https';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedDemo } from './tools/seed-demo.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DATA_DIR = path.join(ROOT, '.demo-data');
const scrypt = promisify(scryptCb);
export const localDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const now = () => new Date().toISOString();
const hash = v => createHash('sha256').update(v).digest('hex');
const roles = ['admin', 'manager', 'staff', 'viewer'];
class AppError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new AppError(status, message); };
function text(v, label, max = 500, required = false) {
  if (typeof v !== 'string') { if (v == null && !required) return ''; fail(400, `${label}格式不正确`); }
  const s = v.trim();
  if ((required && !s) || s.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) fail(400, `${label}不能为空或超过${max}字`);
  return s;
}
function integer(v, label, min = 0, max = 1000000000) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) fail(400, `${label}必须为${min}至${max}的整数`);
  return v;
}
function enumValue(v, options, label) { if (!options.includes(v)) fail(400, `${label}不正确`); return v; }
function dateValue(v) {
  if (typeof v !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) fail(400, '日期格式应为真实的 YYYY-MM-DD 日期');
  return v;
}
function monthValue(v) { if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(v || '')) fail(400, '月份格式应为 YYYY-MM'); return v; }
const bool = v => v === false || v === 0 ? 0 : v === true || v === 1 || v == null ? 1 : fail(400, '启用状态不正确');
function passwordValue(v) { if (typeof v !== 'string' || v !== v.trim() || v.length < 12 || v.length > 128 || !/[a-zA-Z]/.test(v) || !/\d/.test(v)) fail(400, '密码需为12至128位，包含字母和数字，首尾不能有空格'); return v; }
async function passwordHash(v) { const salt = randomBytes(16).toString('hex'); return `${salt}:${(await scrypt(v, salt, 64)).toString('hex')}`; }
async function passwordMatches(v, stored) { const [salt, hex] = stored.split(':'); const val = await scrypt(v, salt, 64); return timingSafeEqual(val, Buffer.from(hex, 'hex')); }
function safeCsv(v) { const s = String(v ?? ''); return '"' + (/^[\s]*[=+@-]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"'; }

export function createApplication(options = {}) {
  const dataDir = path.resolve(options.dataDir || DEMO_DATA_DIR);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'backups'), { recursive: true });
  const dbPath = path.join(dataDir, 'ronghuiguan.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    INSERT OR IGNORE INTO meta VALUES('schema_version','1');
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','manager','staff','viewer')), active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf TEXT NOT NULL,expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY,name TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',level TEXT NOT NULL DEFAULT '普通',notes TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON customers(phone) WHERE phone<>'';
    CREATE TABLE IF NOT EXISTS employees(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,role TEXT NOT NULL DEFAULT '美疗师',active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,category TEXT NOT NULL,price_cents INTEGER NOT NULL CHECK(price_cents>=0),duration_minutes INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY,date TEXT NOT NULL,customer_id TEXT NOT NULL REFERENCES customers(id),employee_id TEXT NOT NULL REFERENCES employees(id),project_id TEXT NOT NULL REFERENCES projects(id),quantity INTEGER NOT NULL CHECK(quantity>0),consumption_cents INTEGER NOT NULL CHECK(consumption_cents>=0),notes TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'posted',created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,void_reason TEXT,void_at TEXT,source_id TEXT UNIQUE,source_fingerprint TEXT UNIQUE);
    CREATE INDEX IF NOT EXISTS visits_date ON visits(date);
    CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY,date TEXT NOT NULL,customer_id TEXT REFERENCES customers(id),kind TEXT NOT NULL CHECK(kind IN ('receipt','expense','refund')),category TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),method TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'posted',created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,void_reason TEXT,void_at TEXT);
    CREATE INDEX IF NOT EXISTS transactions_date ON transactions(date);
    CREATE TABLE IF NOT EXISTS appointments(id TEXT PRIMARY KEY,date TEXT NOT NULL,time TEXT NOT NULL,customer_id TEXT NOT NULL REFERENCES customers(id),employee_id TEXT NOT NULL REFERENCES employees(id),project_id TEXT NOT NULL REFERENCES projects(id),duration_minutes INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'scheduled',notes TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS employee_slot ON appointments(date,time,employee_id) WHERE status='scheduled';
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT,actor TEXT NOT NULL,action TEXT NOT NULL,entity TEXT NOT NULL,record_id TEXT,detail TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS legacy_reviews(source_id TEXT PRIMARY KEY,decision TEXT NOT NULL,note TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id),updated_at TEXT NOT NULL,source_sha256 TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS idempotency(key TEXT PRIMARY KEY,user_id TEXT NOT NULL,request_hash TEXT NOT NULL,response TEXT NOT NULL,created_at TEXT NOT NULL);
  `);
  const attempts = new Map();
  let setupRunning = false;
  let legacy;
  let legacyStamp = 0;
  let backupRunning = false;
  let lastBackup = null;
  const getLegacy = () => {
    const p = path.join(dataDir, 'legacy.sqlite');
    if (!fs.existsSync(p)) return null;
    const stamp = fs.statSync(p).mtimeMs;
    if (!legacy || stamp !== legacyStamp) { legacy?.close(); legacy = new DatabaseSync(p, { readOnly: true }); legacyStamp = stamp; }
    return legacy;
  };
  const setupRequired = () => db.prepare('SELECT count(*) n FROM users').get().n === 0;
  const userView = row => row ? { id: row.id, name: row.name, username: row.username, role: row.role, active: !!row.active } : null;
  function audit(user, action, entity, id = null, detail = {}) {
    db.prepare('INSERT INTO audit(user_id,actor,action,entity,record_id,detail,created_at) VALUES(?,?,?,?,?,?,?)').run(user?.id || null, user?.name || '系统', action, entity, id, JSON.stringify(detail), now());
  }
  function atomic(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
  const requireRole = (user, allowed) => { if (!allowed.includes(user.role)) fail(403, '当前账号没有这项操作权限'); };
  function reference(table, id, optional = false, existingId = null) { if ((!id || id === '') && optional) return null; if (typeof id !== 'string' || !db.prepare(`SELECT id FROM ${table} WHERE id=?${id === existingId ? '' : ' AND active=1'}`).get(id)) fail(400, '请选择已启用的顾客、员工和项目'); return id; }
  function outputEntity(row) {
    const r = {};
    for (const [k, v] of Object.entries(row)) r[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v;
    if ('active' in r) r.active = !!r.active;
    return r;
  }
  function list(entity) {
    if (['customers', 'employees', 'projects'].includes(entity)) return db.prepare(`SELECT * FROM ${entity} ORDER BY active DESC,name`).all().map(outputEntity);
    const joins = entity === 'transactions' ? 'LEFT JOIN customers c ON c.id=t.customer_id' : 'JOIN customers c ON c.id=t.customer_id JOIN employees e ON e.id=t.employee_id JOIN projects p ON p.id=t.project_id';
    const extra = entity === 'transactions' ? '' : ',e.name employee_name,p.name project_name';
    return db.prepare(`SELECT t.*,c.name customer_name${extra} FROM ${entity} t ${joins} ORDER BY t.date DESC,t.created_at DESC`).all().map(outputEntity);
  }
  function validate(entity, b, existing = null) {
    if (entity === 'customers') {
      const phone = text(b.phone, '电话', 30).replace(/[\s-]/g, '');
      if (phone && !/^\+?[\d]{6,20}$/.test(phone)) fail(400, '联系电话格式不正确');
      return { name: text(b.name, '姓名', 80, true), phone, level: enumValue(b.level || '普通', ['普通', '会员'], '会员类型'), notes: text(b.notes, '备注', 2000), active: bool(b.active) };
    }
    if (entity === 'employees') return { name: text(b.name, '姓名', 80, true), role: text(b.role || '美疗师', '岗位', 80, true), active: bool(b.active) };
    if (entity === 'projects') return { name: text(b.name, '项目名称', 100, true), category: enumValue(b.category || '护理', ['护理', '产品', '其他'], '分类'), price_cents: integer(b.priceCents ?? 0, '参考单价（分）'), duration_minutes: integer(b.durationMinutes ?? 60, '服务时长', 5, 1440), active: bool(b.active) };
    if (entity === 'visits') {
      const date = dateValue(b.date); if (date > localDate()) fail(400, '业务登记不能填写未来日期');
      return { date, customer_id: reference('customers', b.customerId), employee_id: reference('employees', b.employeeId), project_id: reference('projects', b.projectId), quantity: integer(b.quantity ?? 1, '项目数量', 1, 10000), consumption_cents: integer(b.consumptionCents ?? 0, '耗卡金额（分）'), notes: text(b.notes, '备注', 2000) };
    }
    if (entity === 'transactions') {
      const date = dateValue(b.date); if (date > localDate()) fail(400, '收支登记不能填写未来日期');
      return { date, customer_id: reference('customers', b.customerId, true), kind: enumValue(b.kind, ['receipt', 'expense', 'refund'], '收支类型'), category: text(b.category, '用途或项目', 100, true), amount_cents: integer(b.amountCents, '金额（分）', 1), method: enumValue(b.method, ['微信', '支付宝', '现金', '银行卡', '其他'], '支付方式'), notes: text(b.notes, '备注', 2000) };
    }
    if (entity === 'appointments') {
      if (typeof b.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) fail(400, '预约时间格式应为 HH:mm');
      return { date: dateValue(b.date), time: b.time, customer_id: reference('customers', b.customerId, false, existing?.customer_id), employee_id: reference('employees', b.employeeId, false, existing?.employee_id), project_id: reference('projects', b.projectId, false, existing?.project_id), status: enumValue(b.status || 'scheduled', ['scheduled', 'completed', 'cancelled'], '预约状态'), notes: text(b.notes, '备注', 2000) };
    }
    fail(404, '未找到此功能');
  }
  function createRecord(entity, body, user, sourceId = null, sourceFingerprint = null) {
    const values = validate(entity, body);
    if (entity === 'appointments') {
      values.duration_minutes = db.prepare('SELECT duration_minutes FROM projects WHERE id=?').get(values.project_id).duration_minutes;
      if (values.status === 'scheduled') appointmentOverlap(values);
    }
    const id = randomUUID();
    const entry = { id, ...values, created_at: now() };
    if (['visits', 'transactions'].includes(entity)) entry.created_by = user.id; else entry.updated_at = entry.created_at;
    if (entity === 'visits') { entry.source_id = sourceId; entry.source_fingerprint = sourceFingerprint; }
    const keys = Object.keys(entry);
    db.prepare(`INSERT INTO ${entity}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...Object.values(entry));
    audit(user, 'create', entity, id, { ...values, sourceId });
    return outputEntity(db.prepare(`SELECT * FROM ${entity} WHERE id=?`).get(id));
  }
  function appointmentOverlap(values, id = '') {
    const duration = values.duration_minutes;
    const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const start = mins(values.time);
    if (start + duration > 1440) fail(400, '预约服务不能跨越当日午夜');
    const scheduled = db.prepare(`SELECT time,duration_minutes FROM appointments WHERE date=? AND employee_id=? AND status='scheduled' AND id<>?`).all(values.date, values.employee_id, id);
    if (scheduled.some(a => start < mins(a.time) + a.duration_minutes && start + duration > mins(a.time))) fail(409, '该员工在此时段已有预约，请选择其他时间');
  }
  function updateRecord(entity, id, body, user) {
    const old = db.prepare(`SELECT * FROM ${entity} WHERE id=?`).get(id);
    if (!old) fail(404, '记录不存在');
    const version = integer(body.version, '记录版本', 1);
    if (old.version !== version) fail(409, '这条记录已被其他人修改，请刷新后重试');
    const values = validate(entity, body, old);
    if (entity === 'appointments') {
      values.duration_minutes = values.project_id === old.project_id ? old.duration_minutes : db.prepare('SELECT duration_minutes FROM projects WHERE id=?').get(values.project_id).duration_minutes;
      if (values.status === 'scheduled') appointmentOverlap(values, id);
    }
    const entry = { ...values, version: version + 1, updated_at: now() };
    const keys = Object.keys(entry);
    db.prepare(`UPDATE ${entity} SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=? AND version=?`).run(...Object.values(entry), id, version);
    audit(user, 'update', entity, id, { before: old, after: entry });
    return outputEntity(db.prepare(`SELECT * FROM ${entity} WHERE id=?`).get(id));
  }
  function report(month) {
    monthValue(month);
    const start = month + '-01'; const end = month === '2099-12' ? '2100-01-01' : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 10);
    const sums = db.prepare(`SELECT kind,SUM(amount_cents) cents FROM transactions WHERE status='posted' AND date>=? AND date<? GROUP BY kind`).all(start, end);
    const amount = kind => sums.find(r => r.kind === kind)?.cents || 0;
    const v = db.prepare(`SELECT count(*) visit_count,count(DISTINCT customer_id) customer_count,COALESCE(sum(consumption_cents),0) consumption_cents FROM visits WHERE status='posted' AND date>=? AND date<?`).get(start, end);
    const dailyVisits = db.prepare(`SELECT date,count(*) visit_count,sum(consumption_cents) consumption_cents FROM visits WHERE status='posted' AND date>=? AND date<? GROUP BY date`).all(start, end);
    const dailyReceipts = db.prepare(`SELECT date,sum(amount_cents) receipts_cents FROM transactions WHERE status='posted' AND kind='receipt' AND date>=? AND date<? GROUP BY date`).all(start, end);
    const dates = [...new Set([...dailyVisits, ...dailyReceipts].map(r => r.date))].sort();
    const daily = dates.map(date => ({ date, visitCount: dailyVisits.find(v => v.date === date)?.visit_count || 0, consumptionCents: dailyVisits.find(v => v.date === date)?.consumption_cents || 0, receiptsCents: dailyReceipts.find(v => v.date === date)?.receipts_cents || 0 }));
    const employees = db.prepare(`SELECT e.name,count(*) visit_count,sum(v.consumption_cents) consumption_cents FROM visits v JOIN employees e ON e.id=v.employee_id WHERE v.status='posted' AND v.date>=? AND v.date<? GROUP BY e.id ORDER BY consumption_cents DESC`).all(start, end).map(outputEntity);
    return { month, receiptsCents: amount('receipt'), expensesCents: amount('expense'), refundsCents: amount('refund'), netCashCents: amount('receipt') - amount('expense') - amount('refund'), consumptionCents: v.consumption_cents, visitCount: v.visit_count, customerCount: v.customer_count, daily, employees };
  }
  function legacySummary() {
    const l = getLegacy();
    if (!l) return { fileCount: 0, sheetCount: 0, nonEmptyRowCount: 0, candidateCount: 0, issueCount: 0, available: false };
    const summaryRow = l.prepare("SELECT value FROM metadata WHERE key='summary'").get();
    let summary = summaryRow ? JSON.parse(summaryRow.value) : {};
    const sourceHash = l.prepare('SELECT f.sha256 FROM rows r JOIN files f ON f.id=r.file_id WHERE r.source_id=?');
    const reviewedCount = db.prepare('SELECT source_id,source_sha256 FROM legacy_reviews').all().filter(r => sourceHash.get(r.source_id)?.sha256 === r.source_sha256).length;
    return { ...summary, available: true, fileCount: l.prepare('SELECT count(*) n FROM files').get().n, sheetCount: l.prepare('SELECT count(*) n FROM sheets').get().n, nonEmptyRowCount: l.prepare('SELECT count(*) n FROM rows').get().n, candidateCount: l.prepare('SELECT count(*) n FROM candidates').get().n, issueCount: l.prepare('SELECT count(*) n FROM issues').get().n, reviewedCount, convertedCount: db.prepare('SELECT count(*) n FROM visits WHERE source_id IS NOT NULL').get().n };
  }
  async function makeBackup(user) {
    if (backupRunning) fail(409, '备份正在进行，请稍后再试');
    backupRunning = true;
    try {
      const name = `ronghuiguan-${now().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.sqlite`;
      const target = path.join(dataDir, 'backups', name);
      await sqliteBackup(db, target);
      const verify = new DatabaseSync(target, { readOnly: true });
      try { if (verify.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || verify.prepare('PRAGMA foreign_key_check').all().length) throw Error('备份完整性或关联校验失败'); } finally { verify.close(); }
      const manifest = { filename: name, createdAt: now(), sha256: hash(fs.readFileSync(target)), schemaVersion: 1, includes: '业务、账号及审计；原始资料库单独保存在同一数据目录' };
      fs.writeFileSync(target + '.json', JSON.stringify(manifest, null, 2));
      audit(user, 'backup', 'system', name, { sha256: manifest.sha256 });
      lastBackup = manifest;
      return manifest;
    } finally { backupRunning = false; }
  }
  function session(req) {
    const token = /(?:^|;\s*)rhg_demo_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (!token) return null;
    const s = db.prepare(`SELECT s.*,u.id,u.username,u.name,u.role,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>? AND u.active=1`).get(hash(token), Date.now());
    return s ? { user: userView(s), csrfToken: s.csrf, tokenHash: s.token_hash } : null;
  }
  function newSession(user, res) {
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
    const token = randomBytes(32).toString('hex'); const csrfToken = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(token), user.id, csrfToken, Date.now() + 8 * 3600000);
    res.setHeader('Set-Cookie', `rhg_demo_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${options.secure ? '; Secure' : ''}`);
    return { user: userView(user), csrfToken, setupRequired: false };
  }
  const publicFiles = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/index.html', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/app.css', ['app.css', 'text/css; charset=utf-8']]]);
  function send(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); }
  async function readBody(req) {
    if (!(req.headers['content-type'] || '').startsWith('application/json')) fail(415, '请使用 JSON 请求');
    let chunks = []; let n = 0;
    for await (const part of req) { n += part.length; if (n > 65536) fail(413, '提交内容过大'); chunks.push(part); }
    let b; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, '提交内容不是有效 JSON'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, '提交内容必须是对象');
    return b;
  }
  async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const host = req.headers.host || '';
      if (!/^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(host)) fail(403, '仅允许本机或内网地址访问');
      const url = new URL(req.url, `http://${host}`); const p = url.pathname; const method = req.method;
      if (method === 'GET' && publicFiles.has(p)) {
        const [file, type] = publicFiles.get(p); const fp = path.join(ROOT, 'public', file);
        if (!fs.existsSync(fp)) fail(503, '页面正在准备中');
        res.writeHead(200, { 'Content-Type': type }); fs.createReadStream(fp).pipe(res); return;
      }
      if (!p.startsWith('/api/')) fail(404, '页面不存在');
      if (method === 'GET' && p === '/api/health') return send(res, 200, { ok: true, name: 'ronghuiguan', version: '1.0.0', dataId: hash(dataDir.toLowerCase()) });
      let auth = session(req);
      if (method === 'GET' && p === '/api/session') return send(res, 200, { setupRequired: setupRequired(), user: auth?.user || null, csrfToken: auth?.csrfToken || null });
      let body;
      if (!['GET', 'HEAD'].includes(method)) {
        const origin = req.headers.origin;
        if (origin && origin !== `${options.secure ? 'https' : 'http'}://${host}`) fail(403, '请从本系统页面提交操作');
        if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, '不允许跨站操作');
        body = await readBody(req);
        // Roles/sessions may be revoked while a slow request body is still arriving.
        auth = session(req);
      }
      if (method === 'POST' && p === '/api/setup') {
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) fail(403, '首次管理员设置须在服务器本机完成');
        if (!setupRequired() || setupRunning) fail(409, '管理员已经创建，请登录');
        setupRunning = true;
        try {
          const username = text(body.username, '账号', 60, true); if (!/^[a-zA-Z0-9_.@-]{3,60}$/.test(username)) fail(400, '账号使用3至60位字母、数字或 . _ @ -');
          const name = text(body.name, '管理员姓名', 80, true); const password = passwordValue(body.password); const password_hash = await passwordHash(password);
          const user = { id: randomUUID(), username, name, role: 'admin', active: 1 };
          atomic(() => {
            if (!setupRequired()) fail(409, '管理员已经创建');
            db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(user.id, username, name, password_hash, 'admin', 1, now());
            audit(user, 'setup', 'users', user.id);
            if (options.seedDemoData) {
              seedDemo({ db, date: localDate(), create: (entity, values) => createRecord(entity, values, user) });
            }
          });
          return send(res, 201, newSession(user, res));
        } finally { setupRunning = false; }
      }
      if (method === 'POST' && p === '/api/login') {
        const ip = req.socket.remoteAddress; const time = Date.now();
        for (const [key, a] of attempts) if (a.until <= time) attempts.delete(key);
        const a = attempts.get(ip) || { count: 0, until: time + 15 * 60000 };
        if (a.count >= 10) fail(429, '登录尝试过多，请15分钟后重试');
        a.count++; attempts.set(ip, a);
        const username = text(body.username, '账号', 60, true); const password = text(body.password, '密码', 128, true);
        const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(username);
        const dummy = 'a'.repeat(32) + ':' + '00'.repeat(64);
        if (!(await passwordMatches(password, u?.password_hash || dummy)) || !u) { audit(null, 'login_failed', 'session'); fail(401, '账号或密码不正确'); }
        const currentUser = db.prepare('SELECT * FROM users WHERE id=? AND active=1 AND password_hash=?').get(u.id, u.password_hash);
        if (!currentUser) fail(401, '账号状态已变化，请重新登录');
        attempts.delete(ip); audit(currentUser, 'login', 'session'); return send(res, 200, newSession(currentUser, res));
      }
      if (!auth) fail(401, '请先登录');
      const user = auth.user;
      if (!['GET', 'HEAD'].includes(method) && req.headers['x-csrf-token'] !== auth.csrfToken) fail(403, '会话校验失败，请刷新页面后重试');
      if (method === 'POST' && p === '/api/logout') { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(auth.tokenHash); res.setHeader('Set-Cookie', 'rhg_demo_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'); return send(res, 200, { ok: true }); }
      if (method === 'POST' && p === '/api/password') {
        const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
        if (!await passwordMatches(text(body.currentPassword, '当前密码', 128, true), u.password_hash)) fail(400, '当前密码不正确');
        const h = await passwordHash(passwordValue(body.password));
        atomic(() => { if (!session(req)) fail(401, '会话已失效，请重新登录'); db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(h, user.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id); audit(user, 'change_password', 'users', user.id); });
        return send(res, 200, newSession(u, res));
      }
      if (method === 'GET' && p === '/api/bootstrap') {
        const canFinance = ['admin', 'manager', 'viewer'].includes(user.role); const r = canFinance ? report(localDate().slice(0, 7)) : null;
        return send(res, 200, { user, today: localDate(), backend: 'local', customers: list('customers'), employees: list('employees'), projects: list('projects'), visits: list('visits'), transactions: canFinance ? list('transactions') : [], appointments: list('appointments'), summary: { customerCount: db.prepare('SELECT count(*) n FROM customers WHERE active=1').get().n, todayVisits: db.prepare("SELECT count(*) n FROM visits WHERE date=? AND status='posted'").get(localDate()).n, monthReceiptsCents: r?.receiptsCents ?? null, monthConsumptionCents: r?.consumptionCents ?? null }, legacy: ['admin', 'manager'].includes(user.role) ? legacySummary() : null });
      }
      if (p === '/api/reports' && method === 'GET') { requireRole(user, ['admin', 'manager', 'viewer']); return send(res, 200, report(url.searchParams.get('month') || localDate().slice(0, 7))); }
      if (p === '/api/export' && method === 'GET') {
        requireRole(user, ['admin', 'manager']); const r = report(url.searchParams.get('month') || localDate().slice(0, 7));
        const rows = [['月份', '收款（元）', '退款（元）', '支出（元）', '现金净流入（元）', '耗卡（元）', '项目登记笔数', '顾客人数'], [r.month, r.receiptsCents / 100, r.refundsCents / 100, r.expensesCents / 100, r.netCashCents / 100, r.consumptionCents / 100, r.visitCount, r.customerCount], [], ['日期', '收款（元）', '耗卡（元）', '项目登记笔数'], ...r.daily.map(d => [d.date, d.receiptsCents / 100, d.consumptionCents / 100, d.visitCount]), [], ['美疗师', '项目登记笔数', '耗卡（元）'], ...r.employees.map(e => [e.name, e.visitCount, e.consumptionCents / 100])];
        audit(user, 'export', 'reports', r.month);
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="ronghuiguan-${r.month}.csv"` }); res.end('\ufeff' + rows.map(r => r.map(safeCsv).join(',')).join('\r\n')); return;
      }
      if (p === '/api/backup' && method === 'POST') { requireRole(user, ['admin']); return send(res, 201, await makeBackup(user)); }
      if (p === '/api/system' && method === 'GET') { requireRole(user, ['admin']); return send(res, 200, { version: '1.0.0', dataDir, databaseCheck: db.prepare('PRAGMA quick_check').get().quick_check, lastBackup, timezone: 'Asia/Shanghai', legacy: legacySummary() }); }
      if (p === '/api/audit' && method === 'GET') { requireRole(user, ['admin', 'manager']); return send(res, 200, { items: db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all().map(outputEntity) }); }
      if (p === '/api/users') {
        requireRole(user, ['admin']);
        if (method === 'GET') return send(res, 200, { items: db.prepare('SELECT id,name,username,role,active,created_at FROM users ORDER BY created_at').all().map(outputEntity) });
        if (method === 'POST') {
          const username = text(body.username, '账号', 60, true); if (!/^[a-zA-Z0-9_.@-]{3,60}$/.test(username)) fail(400, '账号使用3至60位字母、数字或 . _ @ -');
          const name = text(body.name, '姓名', 80, true); const role = enumValue(body.role, roles, '角色'); const ph = await passwordHash(passwordValue(body.password)); const id = randomUUID();
          atomic(() => { const fresh = session(req); if (!fresh) fail(401, '会话已失效，请重新登录'); requireRole(fresh.user, ['admin']); db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?)').run(id, username, name, ph, role, 1, now()); audit(user, 'create', 'users', id, { username, name, role }); });
          return send(res, 201, { id, username, name, role, active: true });
        }
      }
      const userMatch = /^\/api\/users\/([^/]+)$/.exec(p);
      if (userMatch && method === 'PUT') {
        requireRole(user, ['admin']); const id = userMatch[1]; const old = db.prepare('SELECT * FROM users WHERE id=?').get(id); if (!old) fail(404, '用户不存在');
        const role = enumValue(body.role, roles, '角色'); const active = bool(body.active); const name = text(body.name, '姓名', 80, true);
        if (id === user.id && (!active || role !== 'admin')) fail(400, '不能禁用当前管理员或移除自己的管理员权限');
        const ph = body.password ? await passwordHash(passwordValue(body.password)) : null;
        atomic(() => { const fresh = session(req); if (!fresh) fail(401, '会话已失效，请重新登录'); requireRole(fresh.user, ['admin']); db.prepare('UPDATE users SET role=?,active=?,name=?,password_hash=COALESCE(?,password_hash) WHERE id=?').run(role, active, name, ph, id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); audit(user, 'update', 'users', id, { role, active, name, passwordReset: !!ph }); });
        return send(res, 200, { id, role, active: !!active, name });
      }
      if (p.startsWith('/api/legacy')) {
        requireRole(user, ['admin', 'manager']); const l = getLegacy();
        if (!l) { if (p === '/api/legacy') return send(res, 200, { summary: legacySummary(), files: [], issues: [] }); fail(404, '尚未生成历史资料库'); }
        if (p === '/api/legacy' && method === 'GET') {
          const files = l.prepare(`SELECT f.*, (SELECT count(*) FROM sheets s WHERE s.file_id=f.id) sheet_count FROM files f ORDER BY relative_path`).all().map(r => ({ id: r.id, name: r.name, relativePath: r.relative_path, category: r.category, status: r.status, year: r.period_year, month: r.period_month, sheetCount: r.sheet_count }));
          const issues = l.prepare("SELECT i.*,f.name file_name,f.relative_path FROM issues i JOIN files f ON f.id=i.file_id ORDER BY CASE i.severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,f.relative_path,i.row_number").all().map(r => ({ ...outputEntity(r), details: JSON.parse(r.details_json || '{}') }));
          return send(res, 200, { summary: legacySummary(), files, issues });
        }
        const fm = /^\/api\/legacy\/files\/([^/]+)$/.exec(p);
        if (fm && method === 'GET') { const file = l.prepare('SELECT * FROM files WHERE id=?').get(fm[1]); if (!file) fail(404, '原文件不存在'); return send(res, 200, { file: outputEntity(file), sheets: l.prepare('SELECT * FROM sheets WHERE file_id=? ORDER BY name').all(fm[1]).map(outputEntity) }); }
        const sm = /^\/api\/legacy\/sheets\/([^/]+)$/.exec(p);
        if (sm && method === 'GET') {
          const sheet = l.prepare('SELECT * FROM sheets WHERE id=?').get(sm[1]); if (!sheet) fail(404, '工作表不存在');
          const offset = integer(Number(url.searchParams.get('offset') || 0), '分页位置'); const limit = integer(Number(url.searchParams.get('limit') || 50), '每页行数', 1, 100); const q = text(url.searchParams.get('q') || '', '搜索词', 100);
          const pattern = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
          const sourceHash = l.prepare('SELECT sha256 FROM files WHERE id=?').get(sheet.file_id).sha256;
          const rows = l.prepare("SELECT * FROM rows WHERE sheet_id=? AND cells_json LIKE ? ESCAPE '\\' ORDER BY row_number LIMIT ? OFFSET ?").all(sm[1], pattern, limit, offset).map(r => ({ sourceId: r.source_id, row: r.row_number, cells: JSON.parse(r.cells_json), review: db.prepare('SELECT decision,note,updated_at FROM legacy_reviews WHERE source_id=? AND source_sha256=?').get(r.source_id, sourceHash) || null, candidateKind: l.prepare('SELECT kind FROM candidates WHERE source_id=?').get(r.source_id)?.kind || null, converted: !!db.prepare('SELECT id FROM visits WHERE source_id=?').get(r.source_id) }));
          const total = l.prepare("SELECT count(*) n FROM rows WHERE sheet_id=? AND cells_json LIKE ? ESCAPE '\\'").get(sm[1], pattern).n;
          return send(res, 200, { sheet: outputEntity(sheet), rows, total, offset, limit });
        }
        if (p === '/api/legacy/reviews' && method === 'POST') {
          const sourceId = text(body.sourceId, '原始行编号', 100, true); const source = l.prepare('SELECT f.sha256 FROM rows r JOIN files f ON f.id=r.file_id WHERE r.source_id=?').get(sourceId); if (!source) fail(404, '原始行不存在');
          const decision = enumValue(body.decision, ['confirmed', 'rejected'], '核对结果'); const note = text(body.note, '核对说明', 2000, true);
          atomic(() => { db.prepare('INSERT INTO legacy_reviews VALUES(?,?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET decision=excluded.decision,note=excluded.note,user_id=excluded.user_id,updated_at=excluded.updated_at,source_sha256=excluded.source_sha256').run(sourceId, decision, note, user.id, now(), source.sha256); audit(user, 'review', 'legacy', sourceId, { decision, note, sourceSha256: source.sha256 }); });
          return send(res, 200, { sourceId, decision, note });
        }
        if (p === '/api/legacy/convert' && method === 'POST') {
          const sourceId = text(body.sourceId, '原始行编号', 100, true);
          const candidate = l.prepare("SELECT * FROM candidates WHERE source_id=? AND kind='visit'").get(sourceId);
          if (!candidate) fail(400, '此行不是可登记的到店明细候选');
          const source = l.prepare('SELECT sha256 FROM files WHERE id=?').get(candidate.file_id);
          if (db.prepare('SELECT decision FROM legacy_reviews WHERE source_id=? AND source_sha256=?').get(sourceId, source.sha256)?.decision !== 'confirmed') fail(400, '请先完成此行的人工核对；来源变化后需要重新核对');
          if (db.prepare('SELECT id FROM visits WHERE source_id=?').get(sourceId)) fail(409, '此原始行已经登记，不能重复导入');
          const fingerprint = hash([source.sha256, candidate.sheet_name, candidate.row_number].join('|'));
          if (db.prepare('SELECT id FROM visits WHERE source_fingerprint=?').get(fingerprint)) fail(409, '相同文件内容的此行已经导入，请核对重复文件');
          return send(res, 201, atomic(() => createRecord('visits', body, user, sourceId, fingerprint)));
        }
      }
      const match = /^\/api\/(customers|employees|projects|visits|transactions|appointments)(?:\/([^/]+))?(?:\/(void))?$/.exec(p);
      if (match) {
        const [, entity, id, action] = match;
        if (entity === 'transactions') requireRole(user, ['admin', 'manager', ...(method === 'GET' ? ['viewer'] : [])]);
        if (method === 'GET' && !id) return send(res, 200, { items: list(entity) });
        requireRole(user, ['admin', 'manager', ...(['customers', 'visits', 'appointments'].includes(entity) ? ['staff'] : [])]);
        if (method === 'POST' && !id) {
          const key = req.headers['x-idempotency-key']; let requestHash;
          if (key) {
            if (typeof key !== 'string' || !/^[\w-]{16,100}$/.test(key)) fail(400, '请求标识格式不正确');
            requestHash = hash(p + JSON.stringify(body)); const prior = db.prepare('SELECT * FROM idempotency WHERE key=?').get(key);
            if (prior) { if (prior.user_id !== user.id || prior.request_hash !== requestHash) fail(409, '请求标识已用于其他操作'); return send(res, 200, JSON.parse(prior.response)); }
          }
          const result = atomic(() => { const item = createRecord(entity, body, user); if (key) db.prepare('INSERT INTO idempotency VALUES(?,?,?,?,?)').run(key, user.id, requestHash, JSON.stringify(item), now()); return item; });
          return send(res, 201, result);
        }
        if (method === 'PUT' && id && !action) {
          if (['visits', 'transactions'].includes(entity)) fail(405, '已入账记录请先作废，再登记正确内容');
          return send(res, 200, atomic(() => updateRecord(entity, id, body, user)));
        }
        if (method === 'POST' && action === 'void' && ['visits', 'transactions'].includes(entity)) {
          requireRole(user, ['admin', 'manager']); const reason = text(body.reason, '作废原因', 500, true);
          return send(res, 200, atomic(() => { const old = db.prepare(`SELECT * FROM ${entity} WHERE id=?`).get(id); if (!old) fail(404, '记录不存在'); if (old.status === 'void') fail(409, '记录已作废'); db.prepare(`UPDATE ${entity} SET status='void',void_reason=?,void_at=? WHERE id=?`).run(reason, now(), id); audit(user, 'void', entity, id, { reason }); return { id, status: 'void' }; }));
        }
      }
      fail(404, '未找到请求的功能');
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e.status) return send(res, e.status, { error: e.message });
      if (/UNIQUE constraint failed/.test(e.message)) return send(res, 409, { error: '存在重复的账号、电话、名称、来源或预约，请检查后重试' });
      if (/FOREIGN KEY constraint failed|CHECK constraint failed|NOT NULL constraint failed/.test(e.message)) return send(res, 400, { error: '记录不完整或关联记录已失效，请刷新后重试' });
      console.error('Request failed:', e.stack);
      send(res, 500, { error: '操作未完成，请重试；持续失败时请查看服务器日志' });
    }
  }
  const server = options.secure ? https.createServer(options.tls, handler) : http.createServer(handler);
  server.requestTimeout = 30000; server.headersTimeout = 15000;
  const close = () => { legacy?.close(); db.close(); };
  server.on('close', close);
  return { server, db, dataDir, report, makeBackup, setupRequired };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8878);
  const host = '127.0.0.1';
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('PORT must be between 1024 and 65535');
  const dataDir = DEMO_DATA_DIR;
  fs.mkdirSync(dataDir, { recursive: true });
  const lockPath = path.join(dataDir, 'server.pid.json');
  if (fs.existsSync(lockPath)) {
    const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (!Number.isSafeInteger(existing.pid) || existing.pid <= 0) throw Error('进程锁无效，请检查数据目录');
    let running = true;
    try { process.kill(existing.pid, 0); } catch (e) { if (e.code === 'ESRCH') running = false; }
    if (running) throw Error('此数据目录已有运行中的应用或恢复进程，请勿重复启动');
    fs.unlinkSync(lockPath);
  }
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: now(), port, host }), { flag: 'wx' });
  process.on('exit', () => { try { if (JSON.parse(fs.readFileSync(lockPath, 'utf8')).pid === process.pid) fs.unlinkSync(lockPath); } catch {} });
  const app = createApplication({ dataDir, seedDemoData: true });
  app.server.once('error', error => {
    console.error(error.code === 'EADDRINUSE'
      ? `端口 ${port} 已被占用。请按 README 的说明选择其他端口。`
      : error.message);
    process.exit(1);
  });
  app.server.listen(port, host, async () => {
    console.log(`容汇馆演示版已启动，请在浏览器打开 http://127.0.0.1:${port}`);
    console.log(`数据目录：${app.dataDir}`);
    if (!app.setupRequired()) { try { await app.makeBackup(null); } catch (e) { console.error('启动备份失败：', e.message); } }
  });
  const timer = setInterval(() => { if (!app.setupRequired()) app.makeBackup(null).catch(e => console.error('自动备份失败：', e.message)); }, 24 * 3600000); timer.unref();
  const stop = () => app.server.close(() => process.exit(0));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
