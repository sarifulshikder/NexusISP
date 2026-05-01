// backend/middleware/auth.js
const jwt = require('jsonwebtoken');
const { db } = require('../database');

const auth = (roles = []) => (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1] ||
                req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'nexusisp_secret');
    const user = db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(decoded.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    if (roles.length && !roles.includes(user.role))
      return res.status(403).json({ error: 'Forbidden' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

const log = (action, module) => (req, res, next) => {
  const orig = res.json.bind(res);
  res.json = (data) => {
    if (res.statusCode < 400 && req.user) {
      db.prepare(`INSERT INTO activity_logs (user_id,action,module,ip_address) VALUES (?,?,?,?)`)
        .run(req.user.id, action, module, req.ip);
    }
    return orig(data);
  };
  next();
};

module.exports = { auth, log };
