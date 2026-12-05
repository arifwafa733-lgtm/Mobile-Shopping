// /dashboard in app.py
const express = require('express');
const { authenticate, section } = require('../middleware');

const TABLES = {
  products: 'Product',
  users: 'User',
  customers: 'Customer',
  employees: 'Employee',
  stock: 'Stock',
  orders: 'Orders',
};

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('dashboard'));

  r.get('/', (req, res) => {
    const counts = {};
    for (const [key, table] of Object.entries(TABLES)) {
      counts[key] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n; // table names are fixed above
    }
    res.json(counts);
  });

  return r;
};
