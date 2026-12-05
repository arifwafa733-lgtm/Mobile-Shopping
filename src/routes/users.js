// /users in app.py (ADMIN only)
const express = require('express');
const bcrypt = require('bcryptjs');
const { authenticate, adminOnly, VALID_ROLES } = require('../middleware');
const { HttpError, text } = require('../util');

const COLS = 'User_ID, Username, Phone, User_Role'; // never return the password hash

function role(value) {
  const r = String(value || '').toUpperCase();
  if (!VALID_ROLES.includes(r)) throw new HttpError(400, 'Invalid user role.');
  return r;
}

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, adminOnly);

  r.get('/', (req, res) => {
    const search = `%${String(req.query.search || '').trim()}%`;
    res.json(db.prepare(`SELECT ${COLS} FROM User WHERE Username LIKE ? ORDER BY User_ID`).all(search));
  });

  r.post('/', (req, res) => {
    const username = text(req.body.username, 'username', { required: true });
    const password = text(req.body.password, 'password', { required: true });
    const result = db
      .prepare('INSERT INTO User (Username, Phone, Password, User_Role) VALUES (?, ?, ?, ?)')
      .run(username, text(req.body.phone, 'phone'), bcrypt.hashSync(password, 10), role(req.body.user_role));
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'User added successfully.' });
  });

  r.put('/:id', (req, res) => {
    const username = text(req.body.username, 'username', { required: true });
    const password = text(req.body.password, 'password');
    const newRole = role(req.body.user_role);
    const result = password
      ? db
          .prepare('UPDATE User SET Username = ?, User_Role = ?, Password = ? WHERE User_ID = ?')
          .run(username, newRole, bcrypt.hashSync(password, 10), req.params.id)
      : db.prepare('UPDATE User SET Username = ?, User_Role = ? WHERE User_ID = ?').run(username, newRole, req.params.id);
    if (!result.changes) throw new HttpError(404, 'User not found');
    res.json({ message: 'User updated successfully.' });
  });

  r.delete('/:id', (req, res) => {
    if (Number(req.params.id) === req.user.id) throw new HttpError(400, 'You cannot delete your own account.');
    const result = db.prepare('DELETE FROM User WHERE User_ID = ?').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'User not found');
    res.json({ message: 'User deleted successfully.' });
  });

  return r;
};
