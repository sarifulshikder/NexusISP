// backend/database.js - NexusISP Database Layer
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './data/nexusisp.db';
const dir = path.dirname(DB_PATH);
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const initSchema = () => {
  db.exec(`
    -- Users / Staff
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      role TEXT DEFAULT 'staff' CHECK(role IN ('superadmin','admin','staff','accountant')),
      is_active INTEGER DEFAULT 1,
      avatar TEXT,
      last_login TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Zones / Areas
    CREATE TABLE IF NOT EXISTS zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      manager_id INTEGER REFERENCES users(id),
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- NAS / Routers
    CREATE TABLE IF NOT EXISTS nas_servers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      secret TEXT NOT NULL,
      type TEXT DEFAULT 'mikrotik' CHECK(type IN ('mikrotik','cisco','juniper','other')),
      port INTEGER DEFAULT 1812,
      description TEXT,
      zone_id INTEGER REFERENCES zones(id),
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Internet Packages / Plans
    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      download_speed INTEGER NOT NULL,
      upload_speed INTEGER NOT NULL,
      speed_unit TEXT DEFAULT 'Mbps' CHECK(speed_unit IN ('Kbps','Mbps','Gbps')),
      data_limit INTEGER DEFAULT 0,
      data_unit TEXT DEFAULT 'GB',
      price REAL NOT NULL,
      validity_days INTEGER DEFAULT 30,
      package_type TEXT DEFAULT 'monthly' CHECK(package_type IN ('hourly','daily','weekly','monthly','quarterly','yearly','unlimited')),
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Customers
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      email TEXT,
      phone TEXT NOT NULL,
      alt_phone TEXT,
      national_id TEXT,
      address TEXT,
      zone_id INTEGER REFERENCES zones(id),
      nas_id INTEGER REFERENCES nas_servers(id),
      package_id INTEGER REFERENCES packages(id),
      ip_address TEXT,
      mac_address TEXT,
      static_ip INTEGER DEFAULT 0,
      connection_type TEXT DEFAULT 'pppoe' CHECK(connection_type IN ('pppoe','hotspot','static','dhcp')),
      status TEXT DEFAULT 'active' CHECK(status IN ('active','suspended','expired','disconnected','pending')),
      balance REAL DEFAULT 0,
      joining_date TEXT DEFAULT (date('now')),
      expiry_date TEXT,
      auto_renew INTEGER DEFAULT 0,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Invoices
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT UNIQUE NOT NULL,
      customer_id INTEGER REFERENCES customers(id),
      package_id INTEGER REFERENCES packages(id),
      amount REAL NOT NULL,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL NOT NULL,
      paid_amount REAL DEFAULT 0,
      due_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'unpaid' CHECK(status IN ('paid','unpaid','partial','cancelled','refunded')),
      payment_method TEXT,
      payment_date TEXT,
      due_date TEXT,
      billing_month TEXT,
      notes TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Payments
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_no TEXT UNIQUE NOT NULL,
      invoice_id INTEGER REFERENCES invoices(id),
      customer_id INTEGER REFERENCES customers(id),
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash' CHECK(payment_method IN ('cash','bkash','nagad','rocket','bank','card','online')),
      transaction_id TEXT,
      received_by INTEGER REFERENCES users(id),
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Expenses
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash',
      vendor TEXT,
      receipt_no TEXT,
      expense_date TEXT DEFAULT (date('now')),
      description TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Tickets / Support
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no TEXT UNIQUE NOT NULL,
      customer_id INTEGER REFERENCES customers(id),
      subject TEXT NOT NULL,
      description TEXT,
      category TEXT DEFAULT 'technical' CHECK(category IN ('technical','billing','general','complaint','installation')),
      priority TEXT DEFAULT 'medium' CHECK(priority IN ('low','medium','high','critical')),
      status TEXT DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved','closed','pending')),
      assigned_to INTEGER REFERENCES users(id),
      resolved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Ticket Replies
    CREATE TABLE IF NOT EXISTS ticket_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER REFERENCES tickets(id),
      user_id INTEGER REFERENCES users(id),
      message TEXT NOT NULL,
      is_internal INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Network Devices
    CREATE TABLE IF NOT EXISTS network_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      device_type TEXT CHECK(device_type IN ('router','switch','olt','ont','access_point','server','other')),
      brand TEXT,
      model TEXT,
      ip_address TEXT,
      mac_address TEXT,
      location TEXT,
      zone_id INTEGER REFERENCES zones(id),
      status TEXT DEFAULT 'active' CHECK(status IN ('active','inactive','maintenance','faulty')),
      purchase_date TEXT,
      warranty_expiry TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- IP Pool Management
    CREATE TABLE IF NOT EXISTS ip_pools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      network TEXT NOT NULL,
      gateway TEXT,
      subnet TEXT,
      start_ip TEXT,
      end_ip TEXT,
      dns1 TEXT DEFAULT '8.8.8.8',
      dns2 TEXT DEFAULT '8.8.4.4',
      nas_id INTEGER REFERENCES nas_servers(id),
      zone_id INTEGER REFERENCES zones(id),
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- SMS Log
    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id),
      phone TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      sent_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Email Log
    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id),
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      sent_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Activity Log
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      module TEXT,
      target_id INTEGER,
      details TEXT,
      ip_address TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Settings
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Bandwidth Logs
    CREATE TABLE IF NOT EXISTS bandwidth_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id),
      upload_bytes INTEGER DEFAULT 0,
      download_bytes INTEGER DEFAULT 0,
      session_time INTEGER DEFAULT 0,
      log_date TEXT DEFAULT (date('now')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Announcements
    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'info' CHECK(type IN ('info','warning','success','danger')),
      target TEXT DEFAULT 'all' CHECK(target IN ('all','staff','customers')),
      is_active INTEGER DEFAULT 1,
      expires_at TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Backup log
    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      size INTEGER,
      status TEXT DEFAULT 'success',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Insert default superadmin
  const adminExists = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();
  if (!adminExists) {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare(`INSERT INTO users (username, password, full_name, role, email) VALUES (?,?,?,?,?)`)
      .run('admin', hash, 'Super Admin', 'superadmin', 'admin@nexusisp.com');
  }

  // Default settings
  const defaultSettings = [
    ['company_name', 'NexusISP'],
    ['currency', 'BDT'],
    ['currency_symbol', '৳'],
    ['invoice_prefix', 'INV'],
    ['ticket_prefix', 'TKT'],
    ['customer_prefix', 'CUS'],
    ['payment_prefix', 'PAY'],
    ['tax_rate', '0'],
    ['late_fee', '0'],
    ['grace_period', '3'],
    ['auto_suspend', '1'],
    ['theme', 'dark'],
    ['smtp_configured', '0'],
    ['sms_configured', '0'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)');
  defaultSettings.forEach(([k, v]) => insertSetting.run(k, v));

  console.log('✅ Database initialized successfully');
};

module.exports = { db, initSchema };
