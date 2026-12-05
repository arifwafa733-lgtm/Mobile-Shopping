// Replaces login_required / permission_required / view_or_admin / admin_required.
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
if (!process.env.JWT_SECRET) {
  console.warn('WARNING: JWT_SECRET is not set. Using an insecure development secret.');
}

const PERMISSIONS = {
  ADMIN: ['dashboard', 'product', 'users', 'stock', 'orders', 'employee', 'customer'],
  EMPLOYEE: ['dashboard', 'product', 'stock', 'orders', 'customer', 'employee'],
  CUSTOMER: ['product'],
};
const VALID_ROLES = Object.keys(PERMISSIONS);

function signToken(user) {
  return jwt.sign({ id: user.User_ID, username: user.Username, role: user.User_Role }, SECRET, {
    expiresIn: '8h',
  });
}

// login_required
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// view_or_admin(section): GET for roles that have the section, writes only for ADMIN.
function section(name) {
  return (req, res, next) => {
    if (!(PERMISSIONS[req.user.role] || []).includes(name)) {
      return res.status(403).json({ error: 'You do not have permission' });
    }
    if (req.method !== 'GET' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'View only - only ADMIN can add, edit or delete' });
    }
    next();
  };
}

// admin_required
function adminOnly(req, res, next) {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin permission required' });
  next();
}

module.exports = { PERMISSIONS, VALID_ROLES, signToken, authenticate, section, adminOnly };
