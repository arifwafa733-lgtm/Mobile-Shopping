// /product in app.py: every logged-in role can view, only ADMIN can add/edit/delete.
const express = require('express');
const { authenticate, section } = require('../middleware');
const { HttpError, int, num, text } = require('../util');

// Quantity comes from Stock (0 when the product has no stock row yet)
const SELECT = `SELECT P.Product_ID, P.User_ID, P.Product_name, P.Color, P.Model, P.Price,
                       COALESCE(S.Quantity, 0) AS Quantity
                FROM Product P LEFT JOIN Stock S ON S.Product_ID = P.Product_ID`;

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('product'));

  r.get('/', (req, res) => {
    const s = `%${String(req.query.search || '').trim()}%`;
    res.json(
      db
        .prepare(`${SELECT} WHERE P.Product_name LIKE ? OR P.Model LIKE ? ORDER BY P.Product_ID`)
        .all(s, s)
    );
  });

  r.get('/:id', (req, res) => {
    const row = db.prepare(`${SELECT} WHERE P.Product_ID = ?`).get(req.params.id);
    if (!row) throw new HttpError(404, 'Product not found');
    res.json(row);
  });

  r.post('/', (req, res) => {
    const b = req.body;
    const userId = b.user_id === undefined ? req.user.id : int(b.user_id, 'user_id');
    const result = db
      .prepare('INSERT INTO Product (User_ID, Product_name, Color, Model, Price) VALUES (?, ?, ?, ?, ?)')
      .run(userId, text(b.product_name, 'product_name', { required: true }), text(b.color), text(b.model), num(b.price, 'price'));
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Product added successfully.' });
  });

  r.put('/:id', (req, res) => {
    const b = req.body;
    const result = db
      .prepare('UPDATE Product SET User_ID = ?, Product_name = ?, Color = ?, Model = ?, Price = ? WHERE Product_ID = ?')
      .run(
        int(b.user_id, 'user_id'),
        text(b.product_name, 'product_name', { required: true }),
        text(b.color),
        text(b.model),
        num(b.price, 'price'),
        req.params.id
      );
    if (!result.changes) throw new HttpError(404, 'Product not found');
    res.json({ message: 'Product updated successfully.' });
  });

  r.delete('/:id', (req, res) => {
    const result = db.prepare('DELETE FROM Product WHERE Product_ID = ?').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Product not found');
    res.json({ message: 'Product deleted successfully.' });
  });

  return r;
};
