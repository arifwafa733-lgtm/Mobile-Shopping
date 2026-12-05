// /stock in app.py
const express = require('express');
const { authenticate, section } = require('../middleware');
const { HttpError, int } = require('../util');

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('stock'));

  r.get('/', (req, res) => {
    const s = `%${String(req.query.search || '').trim()}%`;
    res.json(
      db
        .prepare(
          `SELECT S.Stock_ID, S.Product_ID, P.Product_name, S.Quantity
           FROM Stock S JOIN Product P ON S.Product_ID = P.Product_ID
           WHERE P.Product_name LIKE ? ORDER BY S.Stock_ID`
        )
        .all(s)
    );
  });

  // Same rule as app.py: if the product already has a stock row, add to its quantity.
  r.post('/', (req, res) => {
    const productId = int(req.body.product_id, 'product_id');
    const quantity = int(req.body.quantity, 'quantity');
    if (quantity < 0) throw new HttpError(400, 'Quantity cannot be negative!');

    const existing = db.prepare('SELECT Stock_ID FROM Stock WHERE Product_ID = ?').get(productId);
    if (existing) {
      db.prepare('UPDATE Stock SET Quantity = Quantity + ? WHERE Product_ID = ?').run(quantity, productId);
      return res.json({ id: existing.Stock_ID, message: 'Existing stock quantity updated!' });
    }
    const result = db.prepare('INSERT INTO Stock (Product_ID, Quantity) VALUES (?, ?)').run(productId, quantity);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'New stock added successfully!' });
  });

  r.put('/:id', (req, res) => {
    const productId = int(req.body.product_id, 'product_id');
    const quantity = int(req.body.quantity, 'quantity');
    if (quantity < 0) throw new HttpError(400, 'Quantity cannot be negative!');

    const dup = db.prepare('SELECT Stock_ID FROM Stock WHERE Product_ID = ? AND Stock_ID <> ?').get(productId, req.params.id);
    if (dup) throw new HttpError(409, 'This product already has a stock record!');

    const result = db.prepare('UPDATE Stock SET Product_ID = ?, Quantity = ? WHERE Stock_ID = ?').run(productId, quantity, req.params.id);
    if (!result.changes) throw new HttpError(404, 'Stock record not found');
    res.json({ message: 'Stock updated successfully!' });
  });

  r.delete('/:id', (req, res) => {
    const result = db.prepare('DELETE FROM Stock WHERE Stock_ID = ?').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Stock record not found');
    res.json({ message: 'Stock deleted successfully!' });
  });

  return r;
};
