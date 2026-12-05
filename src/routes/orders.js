// /orders in app.py
const express = require('express');
const { authenticate, section } = require('../middleware');
const { HttpError, bad, int, num, parseOrderDate } = require('../util');
const { STATUSES, createOrder, deleteOrder } = require('../services/orders');

function status(value) {
  if (value === undefined || value === null || value === '') return 'Pending';
  if (!STATUSES.includes(value)) throw bad(`status must be one of: ${STATUSES.join(', ')}`);
  return value;
}

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('orders'));

  r.get('/', (req, res) => {
    const s = `%${String(req.query.search || '').trim()}%`;
    res.json(
      db
        .prepare(
          `SELECT O.Order_ID, O.Customer_ID, C.Customer_name, O.Employee_ID, E.Employee_name,
                  O.Total_amount, O.Order_Date, O.Status
           FROM Orders O
           JOIN Customer C ON C.Customer_ID = O.Customer_ID
           LEFT JOIN Employee E ON E.Employee_ID = O.Employee_ID
           WHERE O.Status LIKE ? ORDER BY O.Order_ID`
        )
        .all(s)
    );
  });

  r.get('/:id', (req, res) => {
    const order = db.prepare('SELECT * FROM Orders WHERE Order_ID = ?').get(req.params.id);
    if (!order) throw new HttpError(404, 'Order not found');
    const items = db
      .prepare(
        `SELECT I.Product_ID, P.Product_name, P.Price, I.Quantity
         FROM Order_Item I JOIN Product P ON P.Product_ID = I.Product_ID WHERE I.Order_ID = ?`
      )
      .all(req.params.id);
    res.json({ ...order, items });
  });

  // Body: customer_id, employee_id (optional), order_date (optional), status (optional)
  // plus EITHER total_amount (old way) OR items: [{ product_id, quantity }] (total is calculated).
  r.post('/', (req, res) => {
    const b = req.body;
    const items = (Array.isArray(b.items) ? b.items : []).map((it) => ({
      product_id: int(it.product_id, 'product_id'),
      quantity: int(it.quantity, 'quantity'),
    }));
    if (items.some((it) => it.quantity <= 0)) throw bad('Item quantity must be greater than 0');

    const id = createOrder(db, {
      customer_id: int(b.customer_id, 'customer_id'),
      employee_id: b.employee_id === undefined || b.employee_id === null ? null : int(b.employee_id, 'employee_id'),
      order_date: parseOrderDate(b.order_date),
      status: status(b.status),
      total_amount: items.length ? 0 : num(b.total_amount, 'total_amount'),
      items,
    });
    res.status(201).json({ id, message: 'Order added successfully.' });
  });

  r.put('/:id', (req, res) => {
    const b = req.body;
    const old = db.prepare('SELECT Order_Date FROM Orders WHERE Order_ID = ?').get(req.params.id);
    if (!old) throw new HttpError(404, 'Order not found');

    db.prepare(
      `UPDATE Orders SET Customer_ID = ?, Employee_ID = ?, Total_amount = ?,
              Order_Date = COALESCE(?, Order_Date), Status = ? WHERE Order_ID = ?`
    ).run(
      int(b.customer_id, 'customer_id'),
      b.employee_id === undefined || b.employee_id === null ? null : int(b.employee_id, 'employee_id'),
      num(b.total_amount, 'total_amount'),
      parseOrderDate(b.order_date, old.Order_Date),
      status(b.status),
      req.params.id
    );
    res.json({ message: 'Order updated successfully.' });
  });

  r.delete('/:id', (req, res) => {
    if (!deleteOrder(db, int(req.params.id, 'id'))) throw new HttpError(404, 'Order not found');
    res.json({ message: 'Order deleted successfully.' });
  });

  return r;
};
