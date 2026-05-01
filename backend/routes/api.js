// backend/routes/api.js - All NexusISP API Routes
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../database');
const { auth, log } = require('../middleware/auth');

const JWT_SECRET = process.env.JWT_SECRET || 'nexusisp_secret';
const genId = (prefix, n) => `${prefix}${String(n).padStart(6,'0')}`;

// ─── AUTH ────────────────────────────────────────────────────────────────────
router.post('/auth/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username=? AND is_active=1').get(username);
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: 'Invalid credentials' });
  db.prepare("UPDATE users SET last_login=datetime('now') WHERE id=?").run(user.id);
  const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '8h' });
  const { password: _, ...safe } = user;
  res.json({ token, user: safe });
});

router.get('/auth/me', auth(), (req, res) => {
  const { password, ...safe } = req.user;
  res.json(safe);
});

router.post('/auth/change-password', auth(), (req, res) => {
  const { current, newPass } = req.body;
  if (!bcrypt.compareSync(current, req.user.password))
    return res.status(400).json({ error: 'Current password incorrect' });
  db.prepare('UPDATE users SET password=? WHERE id=?')
    .run(bcrypt.hashSync(newPass, 10), req.user.id);
  res.json({ message: 'Password changed' });
});

// ─── DASHBOARD ───────────────────────────────────────────────────────────────
router.get('/dashboard', auth(), (req, res) => {
  const stats = {
    total_customers: db.prepare("SELECT COUNT(*) as c FROM customers").get().c,
    active_customers: db.prepare("SELECT COUNT(*) as c FROM customers WHERE status='active'").get().c,
    suspended_customers: db.prepare("SELECT COUNT(*) as c FROM customers WHERE status='suspended'").get().c,
    expired_customers: db.prepare("SELECT COUNT(*) as c FROM customers WHERE status='expired'").get().c,
    today_revenue: db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM payments WHERE date(created_at)=date('now')").get().s,
    month_revenue: db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM payments WHERE strftime('%Y-%m',created_at)=strftime('%Y-%m','now')").get().s,
    total_revenue: db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM payments").get().s,
    open_tickets: db.prepare("SELECT COUNT(*) as c FROM tickets WHERE status='open'").get().c,
    unpaid_invoices: db.prepare("SELECT COUNT(*) as c FROM invoices WHERE status='unpaid'").get().c,
    total_due: db.prepare("SELECT COALESCE(SUM(due_amount),0) as s FROM invoices WHERE status IN ('unpaid','partial')").get().s,
    month_expenses: db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM expenses WHERE strftime('%Y-%m',expense_date)=strftime('%Y-%m','now')").get().s,
    expiring_soon: db.prepare("SELECT COUNT(*) as c FROM customers WHERE expiry_date BETWEEN date('now') AND date('now','+7 days') AND status='active'").get().c,
  };

  const monthly_revenue = db.prepare(`
    SELECT strftime('%Y-%m', created_at) as month, SUM(amount) as revenue
    FROM payments GROUP BY month ORDER BY month DESC LIMIT 12
  `).all();

  const recent_payments = db.prepare(`
    SELECT p.*, c.full_name, c.customer_id FROM payments p
    JOIN customers c ON p.customer_id=c.id
    ORDER BY p.created_at DESC LIMIT 10
  `).all();

  const recent_customers = db.prepare(`
    SELECT c.*, z.name as zone_name, pk.name as package_name
    FROM customers c
    LEFT JOIN zones z ON c.zone_id=z.id
    LEFT JOIN packages pk ON c.package_id=pk.id
    ORDER BY c.created_at DESC LIMIT 5
  `).all();

  res.json({ stats, monthly_revenue, recent_payments, recent_customers });
});

// ─── CUSTOMERS ───────────────────────────────────────────────────────────────
router.get('/customers', auth(), (req, res) => {
  const { search='', status='', zone='', page=1, limit=20 } = req.query;
  const offset = (page-1)*limit;
  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (c.full_name LIKE ? OR c.customer_id LIKE ? OR c.phone LIKE ? OR c.username LIKE ?)'; params.push(...Array(4).fill(`%${search}%`)); }
  if (status) { where += ' AND c.status=?'; params.push(status); }
  if (zone) { where += ' AND c.zone_id=?'; params.push(zone); }

  const total = db.prepare(`SELECT COUNT(*) as c FROM customers c ${where}`).get(...params).c;
  const customers = db.prepare(`
    SELECT c.*, z.name as zone_name, p.name as package_name, p.download_speed, p.upload_speed, p.price
    FROM customers c
    LEFT JOIN zones z ON c.zone_id=z.id
    LEFT JOIN packages p ON c.package_id=p.id
    ${where} ORDER BY c.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);
  res.json({ customers, total, page: Number(page), pages: Math.ceil(total/limit) });
});

router.get('/customers/:id', auth(), (req, res) => {
  const c = db.prepare(`
    SELECT c.*, z.name as zone_name, p.name as package_name, p.download_speed, p.upload_speed, p.price,
           n.name as nas_name, n.ip_address as nas_ip
    FROM customers c
    LEFT JOIN zones z ON c.zone_id=z.id
    LEFT JOIN packages p ON c.package_id=p.id
    LEFT JOIN nas_servers n ON c.nas_id=n.id
    WHERE c.id=?
  `).get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Customer not found' });

  const invoices = db.prepare('SELECT * FROM invoices WHERE customer_id=? ORDER BY created_at DESC LIMIT 20').all(c.id);
  const payments = db.prepare('SELECT * FROM payments WHERE customer_id=? ORDER BY created_at DESC LIMIT 20').all(c.id);
  const tickets = db.prepare('SELECT * FROM tickets WHERE customer_id=? ORDER BY created_at DESC LIMIT 10').all(c.id);
  res.json({ customer: c, invoices, payments, tickets });
});

router.post('/customers', auth(['superadmin','admin','staff']), (req, res) => {
  const d = req.body;
  const lastId = db.prepare("SELECT MAX(id) as m FROM customers").get().m || 0;
  const customer_id = genId('CUS', lastId+1);
  const password = bcrypt.hashSync(d.password || d.phone, 10);
  const r = db.prepare(`
    INSERT INTO customers (customer_id,full_name,username,password,email,phone,alt_phone,
      national_id,address,zone_id,nas_id,package_id,ip_address,mac_address,connection_type,
      status,expiry_date,auto_renew,notes,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(customer_id,d.full_name,d.username,password,d.email,d.phone,d.alt_phone,
         d.national_id,d.address,d.zone_id,d.nas_id,d.package_id,d.ip_address,
         d.mac_address,d.connection_type||'pppoe',d.status||'active',d.expiry_date,
         d.auto_renew||0,d.notes,req.user.id);
  res.json({ id: r.lastInsertRowid, customer_id });
});

router.put('/customers/:id', auth(['superadmin','admin','staff']), (req, res) => {
  const d = req.body;
  db.prepare(`UPDATE customers SET full_name=?,email=?,phone=?,alt_phone=?,national_id=?,
    address=?,zone_id=?,nas_id=?,package_id=?,ip_address=?,mac_address=?,connection_type=?,
    status=?,expiry_date=?,auto_renew=?,notes=?,updated_at=datetime('now') WHERE id=?`)
    .run(d.full_name,d.email,d.phone,d.alt_phone,d.national_id,d.address,d.zone_id,
         d.nas_id,d.package_id,d.ip_address,d.mac_address,d.connection_type,d.status,
         d.expiry_date,d.auto_renew,d.notes,req.params.id);
  res.json({ message: 'Updated' });
});

router.put('/customers/:id/status', auth(['superadmin','admin','staff']), (req, res) => {
  db.prepare("UPDATE customers SET status=?,updated_at=datetime('now') WHERE id=?")
    .run(req.body.status, req.params.id);
  res.json({ message: 'Status updated' });
});

router.delete('/customers/:id', auth(['superadmin','admin']), (req, res) => {
  db.prepare('DELETE FROM customers WHERE id=?').run(req.params.id);
  res.json({ message: 'Deleted' });
});

// ─── PACKAGES ────────────────────────────────────────────────────────────────
router.get('/packages', auth(), (req, res) => {
  const packages = db.prepare('SELECT *, (SELECT COUNT(*) FROM customers WHERE package_id=packages.id) as customer_count FROM packages ORDER BY price').all();
  res.json(packages);
});

router.post('/packages', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const r = db.prepare(`INSERT INTO packages (name,description,download_speed,upload_speed,speed_unit,data_limit,data_unit,price,validity_days,package_type) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(d.name,d.description,d.download_speed,d.upload_speed,d.speed_unit||'Mbps',d.data_limit||0,d.data_unit||'GB',d.price,d.validity_days||30,d.package_type||'monthly');
  res.json({ id: r.lastInsertRowid });
});

router.put('/packages/:id', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  db.prepare('UPDATE packages SET name=?,description=?,download_speed=?,upload_speed=?,speed_unit=?,data_limit=?,price=?,validity_days=?,package_type=?,is_active=? WHERE id=?')
    .run(d.name,d.description,d.download_speed,d.upload_speed,d.speed_unit,d.data_limit,d.price,d.validity_days,d.package_type,d.is_active,req.params.id);
  res.json({ message: 'Updated' });
});

router.delete('/packages/:id', auth(['superadmin','admin']), (req, res) => {
  db.prepare('DELETE FROM packages WHERE id=?').run(req.params.id);
  res.json({ message: 'Deleted' });
});

// ─── INVOICES ────────────────────────────────────────────────────────────────
router.get('/invoices', auth(), (req, res) => {
  const { search='', status='', page=1, limit=20 } = req.query;
  const offset = (page-1)*limit;
  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (i.invoice_no LIKE ? OR c.full_name LIKE ?)'; params.push(`%${search}%`,`%${search}%`); }
  if (status) { where += ' AND i.status=?'; params.push(status); }
  const total = db.prepare(`SELECT COUNT(*) as c FROM invoices i JOIN customers c ON i.customer_id=c.id ${where}`).get(...params).c;
  const invoices = db.prepare(`
    SELECT i.*, c.full_name, c.customer_id as cus_id, c.phone FROM invoices i
    JOIN customers c ON i.customer_id=c.id ${where}
    ORDER BY i.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);
  res.json({ invoices, total, page: Number(page), pages: Math.ceil(total/limit) });
});

router.post('/invoices', auth(['superadmin','admin','staff','accountant']), (req, res) => {
  const d = req.body;
  const lastId = db.prepare("SELECT MAX(id) as m FROM invoices").get().m || 0;
  const prefix = db.prepare("SELECT value FROM settings WHERE key='invoice_prefix'").get()?.value || 'INV';
  const invoice_no = genId(prefix, lastId+1);
  const total = (d.amount||0) - (d.discount||0) + (d.tax||0);
  const r = db.prepare(`INSERT INTO invoices (invoice_no,customer_id,package_id,amount,discount,tax,total,due_amount,status,due_date,billing_month,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(invoice_no,d.customer_id,d.package_id,d.amount,d.discount||0,d.tax||0,total,total,'unpaid',d.due_date,d.billing_month,d.notes,req.user.id);
  res.json({ id: r.lastInsertRowid, invoice_no });
});

// ─── PAYMENTS ────────────────────────────────────────────────────────────────
router.get('/payments', auth(), (req, res) => {
  const { page=1, limit=20, from='', to='' } = req.query;
  const offset = (page-1)*limit;
  let where = 'WHERE 1=1';
  const params = [];
  if (from) { where += ' AND date(p.created_at)>=?'; params.push(from); }
  if (to) { where += ' AND date(p.created_at)<=?'; params.push(to); }
  const total = db.prepare(`SELECT COUNT(*) as c FROM payments p ${where}`).get(...params).c;
  const payments = db.prepare(`
    SELECT p.*, c.full_name, c.customer_id as cus_id, u.full_name as received_by_name
    FROM payments p JOIN customers c ON p.customer_id=c.id
    LEFT JOIN users u ON p.received_by=u.id
    ${where} ORDER BY p.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);
  res.json({ payments, total });
});

router.post('/payments', auth(['superadmin','admin','staff','accountant']), (req, res) => {
  const d = req.body;
  const lastId = db.prepare("SELECT MAX(id) as m FROM payments").get().m || 0;
  const prefix = db.prepare("SELECT value FROM settings WHERE key='payment_prefix'").get()?.value || 'PAY';
  const payment_no = genId(prefix, lastId+1);
  const r = db.prepare(`INSERT INTO payments (payment_no,invoice_id,customer_id,amount,payment_method,transaction_id,received_by,notes) VALUES (?,?,?,?,?,?,?,?)`)
    .run(payment_no,d.invoice_id,d.customer_id,d.amount,d.payment_method||'cash',d.transaction_id,req.user.id,d.notes);

  // Update invoice
  if (d.invoice_id) {
    const inv = db.prepare('SELECT * FROM invoices WHERE id=?').get(d.invoice_id);
    if (inv) {
      const paid = inv.paid_amount + d.amount;
      const due = inv.total - paid;
      const status = due <= 0 ? 'paid' : 'partial';
      db.prepare('UPDATE invoices SET paid_amount=?,due_amount=?,status=?,payment_method=?,payment_date=datetime("now") WHERE id=?')
        .run(paid, Math.max(0,due), status, d.payment_method||'cash', d.invoice_id);
    }
  }
  res.json({ id: r.lastInsertRowid, payment_no });
});

// ─── EXPENSES ────────────────────────────────────────────────────────────────
router.get('/expenses', auth(), (req, res) => {
  const { page=1, limit=20 } = req.query;
  const offset = (page-1)*limit;
  const total = db.prepare('SELECT COUNT(*) as c FROM expenses').get().c;
  const expenses = db.prepare(`SELECT e.*, u.full_name as created_by_name FROM expenses e LEFT JOIN users u ON e.created_by=u.id ORDER BY e.expense_date DESC LIMIT ? OFFSET ?`).all(Number(limit), offset);
  res.json({ expenses, total });
});

router.post('/expenses', auth(['superadmin','admin','accountant']), (req, res) => {
  const d = req.body;
  const r = db.prepare(`INSERT INTO expenses (category,title,amount,payment_method,vendor,receipt_no,expense_date,description,created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(d.category,d.title,d.amount,d.payment_method||'cash',d.vendor,d.receipt_no,d.expense_date||new Date().toISOString().split('T')[0],d.description,req.user.id);
  res.json({ id: r.lastInsertRowid });
});

router.delete('/expenses/:id', auth(['superadmin','admin']), (req, res) => {
  db.prepare('DELETE FROM expenses WHERE id=?').run(req.params.id);
  res.json({ message: 'Deleted' });
});

// ─── TICKETS ─────────────────────────────────────────────────────────────────
router.get('/tickets', auth(), (req, res) => {
  const { status='', priority='', page=1, limit=20 } = req.query;
  const offset = (page-1)*limit;
  let where = 'WHERE 1=1';
  const params = [];
  if (status) { where += ' AND t.status=?'; params.push(status); }
  if (priority) { where += ' AND t.priority=?'; params.push(priority); }
  const total = db.prepare(`SELECT COUNT(*) as c FROM tickets t ${where}`).get(...params).c;
  const tickets = db.prepare(`
    SELECT t.*, c.full_name, c.phone, u.full_name as assigned_to_name
    FROM tickets t LEFT JOIN customers c ON t.customer_id=c.id
    LEFT JOIN users u ON t.assigned_to=u.id
    ${where} ORDER BY t.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);
  res.json({ tickets, total });
});

router.get('/tickets/:id', auth(), (req, res) => {
  const t = db.prepare('SELECT * FROM tickets WHERE id=?').get(req.params.id);
  const replies = db.prepare(`SELECT r.*, u.full_name, u.role FROM ticket_replies r LEFT JOIN users u ON r.user_id=u.id WHERE r.ticket_id=? ORDER BY r.created_at`).all(req.params.id);
  res.json({ ticket: t, replies });
});

router.post('/tickets', auth(), (req, res) => {
  const d = req.body;
  const lastId = db.prepare("SELECT MAX(id) as m FROM tickets").get().m || 0;
  const ticket_no = genId('TKT', lastId+1);
  const r = db.prepare(`INSERT INTO tickets (ticket_no,customer_id,subject,description,category,priority,assigned_to) VALUES (?,?,?,?,?,?,?)`)
    .run(ticket_no,d.customer_id,d.subject,d.description,d.category||'technical',d.priority||'medium',d.assigned_to);
  res.json({ id: r.lastInsertRowid, ticket_no });
});

router.put('/tickets/:id', auth(), (req, res) => {
  const d = req.body;
  let resolved = d.status === 'resolved' ? ", resolved_at=datetime('now')" : '';
  db.prepare(`UPDATE tickets SET status=?,assigned_to=?,priority=?${resolved},updated_at=datetime('now') WHERE id=?`)
    .run(d.status, d.assigned_to, d.priority, req.params.id);
  res.json({ message: 'Updated' });
});

router.post('/tickets/:id/reply', auth(), (req, res) => {
  const r = db.prepare('INSERT INTO ticket_replies (ticket_id,user_id,message,is_internal) VALUES (?,?,?,?)')
    .run(req.params.id, req.user.id, req.body.message, req.body.is_internal||0);
  db.prepare("UPDATE tickets SET updated_at=datetime('now'),status=CASE WHEN status='open' THEN 'in_progress' ELSE status END WHERE id=?").run(req.params.id);
  res.json({ id: r.lastInsertRowid });
});

// ─── ZONES ───────────────────────────────────────────────────────────────────
router.get('/zones', auth(), (req, res) => {
  const zones = db.prepare('SELECT z.*, (SELECT COUNT(*) FROM customers WHERE zone_id=z.id) as customer_count FROM zones z ORDER BY z.name').all();
  res.json(zones);
});

router.post('/zones', auth(['superadmin','admin']), (req, res) => {
  const r = db.prepare('INSERT INTO zones (name,description) VALUES (?,?)').run(req.body.name, req.body.description);
  res.json({ id: r.lastInsertRowid });
});

router.put('/zones/:id', auth(['superadmin','admin']), (req, res) => {
  db.prepare('UPDATE zones SET name=?,description=?,is_active=? WHERE id=?')
    .run(req.body.name, req.body.description, req.body.is_active, req.params.id);
  res.json({ message: 'Updated' });
});

// ─── NAS ─────────────────────────────────────────────────────────────────────
router.get('/nas', auth(), (req, res) => {
  const nas = db.prepare('SELECT n.*, z.name as zone_name FROM nas_servers n LEFT JOIN zones z ON n.zone_id=z.id ORDER BY n.name').all();
  res.json(nas);
});

router.post('/nas', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const r = db.prepare('INSERT INTO nas_servers (name,ip_address,secret,type,port,description,zone_id) VALUES (?,?,?,?,?,?,?)')
    .run(d.name,d.ip_address,d.secret,d.type||'mikrotik',d.port||1812,d.description,d.zone_id);
  res.json({ id: r.lastInsertRowid });
});

router.put('/nas/:id', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  db.prepare('UPDATE nas_servers SET name=?,ip_address=?,secret=?,type=?,port=?,description=?,zone_id=?,is_active=? WHERE id=?')
    .run(d.name,d.ip_address,d.secret,d.type,d.port,d.description,d.zone_id,d.is_active,req.params.id);
  res.json({ message: 'Updated' });
});

// ─── NETWORK DEVICES ─────────────────────────────────────────────────────────
router.get('/devices', auth(), (req, res) => {
  const devices = db.prepare('SELECT d.*, z.name as zone_name FROM network_devices d LEFT JOIN zones z ON d.zone_id=z.id ORDER BY d.name').all();
  res.json(devices);
});

router.post('/devices', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const r = db.prepare('INSERT INTO network_devices (name,device_type,brand,model,ip_address,mac_address,location,zone_id,status,purchase_date,warranty_expiry,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(d.name,d.device_type,d.brand,d.model,d.ip_address,d.mac_address,d.location,d.zone_id,d.status||'active',d.purchase_date,d.warranty_expiry,d.notes);
  res.json({ id: r.lastInsertRowid });
});

router.put('/devices/:id', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  db.prepare('UPDATE network_devices SET name=?,device_type=?,brand=?,model=?,ip_address=?,mac_address=?,location=?,zone_id=?,status=?,notes=? WHERE id=?')
    .run(d.name,d.device_type,d.brand,d.model,d.ip_address,d.mac_address,d.location,d.zone_id,d.status,d.notes,req.params.id);
  res.json({ message: 'Updated' });
});

router.delete('/devices/:id', auth(['superadmin','admin']), (req, res) => {
  db.prepare('DELETE FROM network_devices WHERE id=?').run(req.params.id);
  res.json({ message: 'Deleted' });
});

// ─── IP POOLS ────────────────────────────────────────────────────────────────
router.get('/ip-pools', auth(), (req, res) => {
  const pools = db.prepare('SELECT * FROM ip_pools ORDER BY name').all();
  res.json(pools);
});

router.post('/ip-pools', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const r = db.prepare('INSERT INTO ip_pools (name,network,gateway,subnet,start_ip,end_ip,dns1,dns2,nas_id,zone_id,description) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(d.name,d.network,d.gateway,d.subnet,d.start_ip,d.end_ip,d.dns1||'8.8.8.8',d.dns2||'8.8.4.4',d.nas_id,d.zone_id,d.description);
  res.json({ id: r.lastInsertRowid });
});

// ─── USERS ───────────────────────────────────────────────────────────────────
router.get('/users', auth(['superadmin','admin']), (req, res) => {
  const users = db.prepare('SELECT id,username,full_name,email,phone,role,is_active,last_login,created_at FROM users ORDER BY full_name').all();
  res.json(users);
});

router.post('/users', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const hash = bcrypt.hashSync(d.password, 10);
  const r = db.prepare('INSERT INTO users (username,password,full_name,email,phone,role) VALUES (?,?,?,?,?,?)')
    .run(d.username, hash, d.full_name, d.email, d.phone, d.role||'staff');
  res.json({ id: r.lastInsertRowid });
});

router.put('/users/:id', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  let sql = 'UPDATE users SET full_name=?,email=?,phone=?,role=?,is_active=?';
  const vals = [d.full_name,d.email,d.phone,d.role,d.is_active];
  if (d.password) { sql += ',password=?'; vals.push(bcrypt.hashSync(d.password,10)); }
  sql += ' WHERE id=?'; vals.push(req.params.id);
  db.prepare(sql).run(...vals);
  res.json({ message: 'Updated' });
});

// ─── SETTINGS ────────────────────────────────────────────────────────────────
router.get('/settings', auth(), (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
  res.json(settings);
});

router.post('/settings', auth(['superadmin']), (req, res) => {
  const upsert = db.prepare('INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES (?,?,datetime("now"))');
  const many = db.transaction((obj) => {
    for (const [k, v] of Object.entries(obj)) upsert.run(k, String(v));
  });
  many(req.body);
  res.json({ message: 'Saved' });
});

// ─── REPORTS ─────────────────────────────────────────────────────────────────
router.get('/reports/revenue', auth(['superadmin','admin','accountant']), (req, res) => {
  const { from, to } = req.query;
  const daily = db.prepare(`SELECT date(created_at) as day, SUM(amount) as total, COUNT(*) as count FROM payments WHERE date(created_at) BETWEEN ? AND ? GROUP BY day ORDER BY day`).all(from, to);
  const by_method = db.prepare(`SELECT payment_method, SUM(amount) as total, COUNT(*) as count FROM payments WHERE date(created_at) BETWEEN ? AND ? GROUP BY payment_method`).all(from, to);
  const total = db.prepare('SELECT COALESCE(SUM(amount),0) as s FROM payments WHERE date(created_at) BETWEEN ? AND ?').get(from, to).s;
  res.json({ daily, by_method, total });
});

router.get('/reports/customers', auth(['superadmin','admin']), (req, res) => {
  const by_status = db.prepare('SELECT status, COUNT(*) as count FROM customers GROUP BY status').all();
  const by_package = db.prepare('SELECT p.name, COUNT(*) as count FROM customers c JOIN packages p ON c.package_id=p.id GROUP BY p.id ORDER BY count DESC').all();
  const by_zone = db.prepare('SELECT z.name, COUNT(*) as count FROM customers c JOIN zones z ON c.zone_id=z.id GROUP BY z.id ORDER BY count DESC').all();
  res.json({ by_status, by_package, by_zone });
});

router.get('/reports/expiring', auth(), (req, res) => {
  const { days=7 } = req.query;
  const customers = db.prepare(`
    SELECT c.*, p.name as package_name, p.price FROM customers c
    LEFT JOIN packages p ON c.package_id=p.id
    WHERE c.expiry_date BETWEEN date('now') AND date('now','+'||?||' days') AND c.status='active'
    ORDER BY c.expiry_date
  `).all(days);
  res.json(customers);
});

// ─── ACTIVITY LOGS ───────────────────────────────────────────────────────────
router.get('/logs', auth(['superadmin','admin']), (req, res) => {
  const { page=1, limit=50 } = req.query;
  const offset = (page-1)*limit;
  const logs = db.prepare(`SELECT l.*, u.full_name FROM activity_logs l LEFT JOIN users u ON l.user_id=u.id ORDER BY l.created_at DESC LIMIT ? OFFSET ?`).all(Number(limit), offset);
  const total = db.prepare('SELECT COUNT(*) as c FROM activity_logs').get().c;
  res.json({ logs, total });
});

// ─── ANNOUNCEMENTS ───────────────────────────────────────────────────────────
router.get('/announcements', auth(), (req, res) => {
  const ann = db.prepare("SELECT * FROM announcements WHERE is_active=1 AND (expires_at IS NULL OR expires_at > datetime('now')) ORDER BY created_at DESC").all();
  res.json(ann);
});

router.post('/announcements', auth(['superadmin','admin']), (req, res) => {
  const d = req.body;
  const r = db.prepare('INSERT INTO announcements (title,message,type,target,expires_at,created_by) VALUES (?,?,?,?,?,?)')
    .run(d.title,d.message,d.type||'info',d.target||'all',d.expires_at,req.user.id);
  res.json({ id: r.lastInsertRowid });
});

module.exports = router;
