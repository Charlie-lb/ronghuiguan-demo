import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtimeFiles = [
  'server.mjs', 'package.json', 'tools/seed-demo.mjs',
  'public/index.html', 'public/app.js', 'public/app.css',
];

async function unusedPort() {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

function launch(directory, port) {
  const env = { ...process.env, PORT: String(port) };
  // The reader's first start must succeed without any existing application configuration.
  for (const key of ['HOST', 'RHG_DATA_DIR', 'RHG_TLS_CERT', 'RHG_TLS_KEY', 'NODE_OPTIONS']) {
    delete env[key];
  }
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: directory, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => { output += chunk.toString(); });
  }
  const closed = once(child, 'close');
  // Register the rejection handler before the first network request.
  closed.catch(() => {});

  return {
    async ready(base) {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.signalCode !== null) {
          throw Error('Demo process stopped during startup: ' + output);
        }
        try {
          const response = await fetch(base + '/api/health', { signal: AbortSignal.timeout(500) });
          if (response.ok && (await response.json()).ok) return;
        } catch {
          // The first few requests may arrive before the listener is ready.
        }
        await delay(80);
      }
      throw Error('Demo did not become ready: ' + output);
    },
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    },
  };
}

async function signIn(base, route, credentials) {
  const response = await fetch(base + '/api/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  const payload = await response.json();
  assert.equal(response.status, route === 'setup' ? 201 : 200, JSON.stringify(payload));
  assert.equal(payload.user.role, 'admin');
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie, 'The new administrator should receive a session cookie');
  return cookie.split(';')[0];
}

async function checkSeed(base, cookie, month) {
  const headers = { Cookie: cookie };
  const bootstrapResponse = await fetch(base + '/api/bootstrap', { headers });
  assert.equal(bootstrapResponse.status, 200);
  const data = await bootstrapResponse.json();
  assert.equal(data.customers.length, 1);
  assert.equal(data.employees.length, 1);
  assert.equal(data.projects.length, 1);
  assert.equal(data.visits.length, 1);
  assert.equal(data.transactions.length, 1);
  assert.equal(data.transactions[0].customerId, data.customers[0].id);
  assert.equal(data.visits[0].customerId, data.customers[0].id);
  assert.equal(data.visits[0].employeeId, data.employees[0].id);
  assert.equal(data.visits[0].projectId, data.projects[0].id);
  const reportResponse = await fetch(base + '/api/reports?month=' + month, { headers });
  assert.equal(reportResponse.status, 200);
  const report = await reportResponse.json();
  assert.equal(report.month, month);
  assert.equal(report.receiptsCents, 8000);
  assert.equal(report.netCashCents, 8000);
  assert.equal(report.consumptionCents, 12000);
  assert.equal(report.visitCount, 1);
  assert.equal(report.customerCount, 1);
  return data.customers[0].id;
}

test('a fresh download starts, creates its own sample data and keeps it after restart', { timeout: 40000 }, async () => {
  const tempRoot = path.resolve(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(tempRoot, 'rhg-demo-download-'));
  const checkout = path.join(directory, '演示 下载');
  let app;
  try {
    for (const name of runtimeFiles) {
      const destination = path.join(checkout, name);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(root, name), destination);
    }
    const port = await unusedPort();
    const base = 'http://127.0.0.1:' + port;
    const password = 'Demo-' + randomBytes(16).toString('hex') + '-7';
    const account = { username: 'demo_reviewer', password };
    const dbFile = path.join(checkout, '.demo-data', 'ronghuiguan.sqlite');
    assert.equal(fs.existsSync(dbFile), false);
    app = launch(checkout, port);
    await app.ready(base);
    assert.equal(fs.existsSync(dbFile), true, 'A new local database should exist in the download');
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /id="app"/);
    for (const asset of ['/app.js', '/app.css']) {
      const response = await fetch(base + asset);
      assert.equal(response.status, 200);
      assert.ok((await response.text()).length > 0);
    }
    const session = await (await fetch(base + '/api/session')).json();
    assert.equal(session.setupRequired, true);
    let cookie = await signIn(base, 'setup', { ...account, name: '演示管理员' });
    const calendar = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    });
    const month = calendar.format(new Date()).slice(0, 7);
    const customerId = await checkSeed(base, cookie, month);
    await app.stop();
    app = launch(checkout, port);
    await app.ready(base);
    const restarted = await (await fetch(base + '/api/session')).json();
    assert.equal(restarted.setupRequired, false);
    cookie = await signIn(base, 'login', account);
    assert.equal(await checkSeed(base, cookie, month), customerId);
  } finally {
    if (app) await app.stop();
    assert.equal(path.dirname(directory), tempRoot);
    assert.ok(path.basename(directory).startsWith('rhg-demo-download-'));
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
