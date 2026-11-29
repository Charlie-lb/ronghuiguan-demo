// The first-admin setup transaction owns these writes and their audit records.
export function seedDemo({ db, date, create }) {
  const marker = 'demo_sample_v1';
  if (db.prepare('SELECT 1 FROM meta WHERE key = ?').get(marker)) return;

  const businessTables = ['customers', 'employees', 'projects', 'visits', 'transactions', 'appointments', 'legacy_reviews'];
  if (businessTables.some(table => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())) return;

  const customer = create('customers', { name: '练习顾客小禾', notes: '虚构演示顾客' });
  const employee = create('employees', { name: '练习员工小林', role: '美容师' });
  const project = create('projects', {
    name: '体验护理',
    category: '护理',
    priceCents: 12000,
    durationMinutes: 45,
  });

  create('visits', {
    date,
    customerId: customer.id,
    employeeId: employee.id,
    projectId: project.id,
    quantity: 1,
    consumptionCents: 12000,
    notes: '虚构演示服务',
  });
  create('transactions', {
    date,
    customerId: customer.id,
    kind: 'receipt',
    category: '服务收款',
    amountCents: 8000,
    method: '微信',
    notes: '虚构演示收款',
  });
  db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run(marker, date);
}
