# ⚡ NexusISP — Modern ISP Management System

> Lightweight, Fast, Full-Featured ISP Management built with Alpine.js + Node.js + SQLite

---

## 🚀 Features

### 👥 Customer Management
- Full customer profiles with photo, NID, contact info
- PPPoE / Hotspot / Static IP / DHCP support
- Auto-suspend on expiry
- Customer search, filter by zone/status/package

### 💰 Billing & Finance
- Invoice generation with discount & tax
- Payment collection (Cash, bKash, Nagad, Rocket, Bank, Card)
- Expense tracking by category
- Revenue reports & monthly charts
- Due amount tracking

### 📦 Package Management
- Unlimited packages (Hourly → Yearly)
- Speed config (Kbps / Mbps / Gbps)
- Data limit or unlimited
- Per-package customer count

### 🌐 Network
- Multi-zone / area management
- NAS server management (MikroTik, Cisco, Juniper)
- Network device inventory (OLT, ONT, Switch, Router, AP)
- IP Pool management

### 🎫 Support Tickets
- Priority levels (Low → Critical)
- Category: Technical, Billing, Complaint, Installation
- Staff assignment & internal notes
- Status tracking

### 📊 Reports
- Revenue reports (daily/monthly)
- Payment method breakdown
- Customer by status/zone/package
- Expiring customers list

### 👨‍💼 Staff Management
- Roles: SuperAdmin, Admin, Staff, Accountant
- Activity logs
- Last login tracking

### ⚙️ Settings
- Company info
- Billing prefix customization
- Tax & late fee config
- Grace period

---

## 📦 Quick Start (Ubuntu 24.04)

```bash
# 1. Clone your repo
git clone https://github.com/YOUR_USERNAME/nexusisp.git
cd nexusisp

# 2. Run setup
chmod +x scripts/setup.sh
./scripts/setup.sh

# 3. Edit config
nano .env

# 4. Start
npm start

# For development (auto-restart)
npm run dev
```

**Default Login:** `admin` / `admin123`

---

## 🔄 GitHub Auto-Push Setup

```bash
# Init git
git init
git remote add origin https://github.com/YOUR_USERNAME/nexusisp.git

# First push
git add -A
git commit -m "🚀 Initial NexusISP commit"
git push -u origin main

# After any change — auto push:
npm run push
# OR with custom message:
bash scripts/git-push.sh "✨ Added new feature"
```

---

## 📁 Project Structure

```
NexusISP/
├── backend/
│   ├── server.js          # Express server
│   ├── database.js        # SQLite schema & init
│   ├── middleware/
│   │   └── auth.js        # JWT auth
│   └── routes/
│       └── api.js         # All API endpoints
├── public/
│   └── index.html         # Alpine.js frontend (SPA)
├── scripts/
│   ├── setup.sh           # Ubuntu install script
│   └── git-push.sh        # Auto GitHub push
├── data/                  # SQLite database (auto-created)
├── .env                   # Your config
└── package.json
```

---

## 🔐 Default Credentials

| Field | Value |
|-------|-------|
| URL | http://localhost:3000 |
| Username | admin |
| Password | admin123 |

> ⚠️ **Change the password immediately after first login!**

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Alpine.js (lightweight reactive) |
| Backend | Node.js + Express |
| Database | SQLite (better-sqlite3) |
| Auth | JWT tokens |
| Charts | Chart.js |
| Icons | Font Awesome 6 |

---

Made with ❤️ — NexusISP v1.0.0
# NexusISP
