// /login, /logout in app.py  ->  POST /api/auth/login (token replaces the Flask session)
const express = require('express');
const bcrypt = require('bcryptjs');
const { signToken, authenticate, VALID_ROLES } = require('../middleware');
const { HttpError, text } = require('../util');

module.exports = (db) => {
  const r = express.Router();

  r.post('/login', (req, res) => {
    const username = text(req.body.username, 'username', { required: true });
    const password = String(req.body.password || '');
    const role = req.body.role ? String(req.body.role).toUpperCase() : null;
    if (role && !VALID_ROLES.includes(role)) throw new HttpError(400, 'Please select a valid login type');

    const user = db.prepare('SELECT * FROM User WHERE Username = ?').get(username);
    if (!user || !bcrypt.compareSync(password, user.Password)) {
      throw new HttpError(401, 'Invalid username or password');
    }
    if (role && user.User_Role !== role) {
      throw new HttpError(403, `This account is not a ${role.toLowerCase()} account`);
    }
    res.json({
      token: signToken(user),
      user: { id: user.User_ID, username: user.Username, role: user.User_Role },
    });
  });

  // New for the mobile app: a customer creates their own account.
  r.post('/register', (req, res) => {
    const username = text(req.body.username, 'username', { required: true });
    const password = text(req.body.password, 'password', { required: true });
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    const name = text(req.body.customer_name, 'customer_name', { required: true });
    const phone = text(req.body.phone, 'phone');
    const address = text(req.body.address, 'address');

    db.exec('BEGIN');
    try {
      const u = db
        .prepare("INSERT INTO User (Username, Phone, Password, User_Role) VALUES (?, ?, ?, 'CUSTOMER')")
        .run(username, phone, bcrypt.hashSync(password, 10));
      db.prepare('INSERT INTO Customer (User_ID, Customer_name, C_phone, C_address) VALUES (?, ?, ?, ?)').run(
        Number(u.lastInsertRowid), name, phone, address
      );
      db.exec('COMMIT');
      res.status(201).json({ message: 'Account created' });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });

  r.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

  return r;
};
