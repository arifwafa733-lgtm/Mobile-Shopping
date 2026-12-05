// /employees in app.py
const express = require('express');
const { authenticate, section } = require('../middleware');
const { HttpError, num, text } = require('../util');

module.exports = (db) => {
  const r = express.Router();
  r.use(authenticate, section('employee'));

  r.get('/', (req, res) => {
    res.json(db.prepare('SELECT Employee_ID, Employee_name, E_phone, E_salary FROM Employee ORDER BY Employee_ID').all());
  });

  r.post('/', (req, res) => {
    const b = req.body;
    const result = db
      .prepare('INSERT INTO Employee (Employee_name, E_phone, E_salary) VALUES (?, ?, ?)')
      .run(text(b.employee_name, 'employee_name', { required: true }), text(b.e_phone), num(b.e_salary, 'e_salary', { optional: true }));
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Employee added' });
  });

  r.put('/:id', (req, res) => {
    const b = req.body;
    const result = db
      .prepare('UPDATE Employee SET Employee_name = ?, E_phone = ?, E_salary = ? WHERE Employee_ID = ?')
      .run(text(b.employee_name, 'employee_name', { required: true }), text(b.e_phone), num(b.e_salary, 'e_salary', { optional: true }), req.params.id);
    if (!result.changes) throw new HttpError(404, 'Employee not found');
    res.json({ message: 'Employee updated' });
  });

  r.delete('/:id', (req, res) => {
    const result = db.prepare('DELETE FROM Employee WHERE Employee_ID = ?').run(req.params.id);
    if (!result.changes) throw new HttpError(404, 'Employee not found');
    res.json({ message: 'Employee deleted' });
  });

  return r;
};
