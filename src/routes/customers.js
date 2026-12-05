// /customers in app.py
const express = require('express');
const { authenticate, section } = require('../middleware');
const { HttpError, text } = require('../util');

const COLS = 'Customer_ID, User_ID, Customer_name, C_phone, C_address';

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('customer'));

  r.get('/', (req, res) => {
    const s = `%${String(req.query.search || '').trim()}%`;
    res.json(
      db.prepare(`SELECT ${COLS} FROM Customer WHERE Customer_name LIKE ? OR C_phone LIKE ? ORDER BY Customer_ID`).all(s, s)
    );
  });

  r.post('/', (req, res) => {
    const b = req.body;
    // like app.py: the new customer belongs to the logged-in ADMIN
    const result = db
      .prepare('INSERT INTO Customer (User_ID, Customer_name, C_phone, C_address) VALUES (?, ?, ?, ?)')
      .run(req.user.id, text(b.customer_name, 'customer_name', { required: true }), text(b.phone), text(b.address));
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Customer added successfully.' });
  });

  r.put('/:id', (req, res) => {
    const b = req.body;
    const result = db
      .prepare('UPDATE Customer SET Customer_name = ?, C_phone = ?, C_address = ? WHERE Customer_ID = ?')
      .run(text(b.customer_name, 'customer_name', { required: true }), text(b.phone), text(b.address), req.params.id);
    if (!result.changes) throw new HttpError(404, 'Customer not found');
    res.json({ message: 'Customer updated successfully.' });
  });

  r.delete('/:id', (req, res) => {
    const result = db.prepare('DELETE FROM Customer WHERE Customer_ID = ?').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Customer not found');
    res.json({ message: 'Customer deleted successfully.' });
  });

  return r;
};
