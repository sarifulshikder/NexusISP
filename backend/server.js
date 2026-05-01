// backend/server.js - NexusISP Main Server
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { initSchema } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Security & Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.APP_URL || '*', credentials: true }));
app.use(compression());
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
app.use('/api/auth/login', rateLimit({ windowMs: 15*60*1000, max: 20, message: { error: 'Too many login attempts' } }));
app.use('/api/', rateLimit({ windowMs: 60*1000, max: 500 }));

// Init DB
initSchema();

// API Routes
app.use('/api', require('./routes/api'));

// Serve Frontend
app.use(express.static(path.join(__dirname, '../public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Error Handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════╗
  ║     ⚡  NexusISP  v1.0.0  ⚡         ║
  ║  Modern ISP Management System        ║
  ╠══════════════════════════════════════╣
  ║  🌐 http://localhost:${PORT}           ║
  ║  👤 admin / admin123                 ║
  ╚══════════════════════════════════════╝
  `);
});

module.exports = app;
