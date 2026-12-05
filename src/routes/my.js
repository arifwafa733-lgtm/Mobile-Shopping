// Routes for the logged-in customer (the mobile shop uses these).
const express = require('express');
const { authenticate } = require('../middleware');
const { HttpError, bad, int } = require('../util');
const { placeCustomerOrder, listCustomerOrders } = require('../services/orders');

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, (req, res, next) => {
    // Staff place orders for customers through /api/orders instead.
    if (req.user.role !== 'CUSTOMER') throw new HttpError(403, 'Only customer accounts can use the shop');
    next();
  });

  r.get('/orders', (req, res) => res.json(listCustomerOrders(db, req.user.id)));

  // Body: { items: [{ product_id, quantity }] }
  r.post('/orders', (req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).map((it) => ({
      product_id: int(it.product_id, 'product_id'),
      quantity: int(it.quantity, 'quantity'),
    }));
    if (items.some((it) => it.quantity <= 0)) throw bad('Item quantity must be greater than 0');
    const id = placeCustomerOrder(db, req.user.id, items);
    res.status(201).json({ id, message: 'Order placed successfully.' });
  });

  return r;
};
