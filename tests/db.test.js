// Run with: npm test   (needs no Express or internet: tests schema, rules and order logic)
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createOrder, deleteOrder, placeCustomerOrder, listCustomerOrders } = require('../src/services/orders');
const { parseOrderDate, friendlyError, todayISO } = require('../src/util');

function freshDb() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO User (Username, Password, User_Role) VALUES ('admin', 'x', 'ADMIN')").run();
  db.prepare("INSERT INTO Customer (User_ID, Customer_name) VALUES (1, 'Ali')").run();
  db.prepare("INSERT INTO Product (User_ID, Product_name, Model, Price) VALUES (1, 'Phone', 'X1', 100)").run();
  db.prepare('INSERT INTO Stock (Product_ID, Quantity) VALUES (1, 5)').run();
  return db;
}

test('username is unique ignoring case', () => {
  const db = freshDb();
  assert.throws(
    () => db.prepare("INSERT INTO User (Username, Password) VALUES ('ADMIN', 'y')").run(),
    /UNIQUE constraint failed/
  );
});

test('friendlyError maps constraint errors', () => {
  const db = freshDb();
  let err;
  try { db.prepare('INSERT INTO Stock (Product_ID, Quantity) VALUES (1, 1)').run(); } catch (e) { err = e; }
  assert.strictEqual(friendlyError(err, 'stock record').status, 409);
  try { db.prepare('INSERT INTO Product (User_ID, Product_name, Price) VALUES (1, \'a\', -5)').run(); } catch (e) { err = e; }
  assert.strictEqual(friendlyError(err).status, 400);
  try { db.prepare('DELETE FROM User WHERE User_ID = 1').run(); } catch (e) { err = e; }
  assert.strictEqual(friendlyError(err).status, 409);
});

test('order with items calculates total and reduces stock', () => {
  const db = freshDb();
  const id = createOrder(db, {
    customer_id: 1, employee_id: null, order_date: null, status: 'Pending', total_amount: 0,
    items: [{ product_id: 1, quantity: 2 }, { product_id: 1, quantity: 1 }],
  });
  assert.strictEqual(db.prepare('SELECT Total_amount FROM Orders WHERE Order_ID = ?').get(id).Total_amount, 300);
  assert.strictEqual(db.prepare('SELECT Quantity FROM Stock WHERE Product_ID = 1').get().Quantity, 2);
  assert.strictEqual(db.prepare('SELECT Quantity FROM Order_Item WHERE Order_ID = ?').get(id).Quantity, 3);
});

test('order is rejected and rolled back when stock is too low', () => {
  const db = freshDb();
  assert.throws(
    () => createOrder(db, { customer_id: 1, employee_id: null, order_date: null, total_amount: 0, items: [{ product_id: 1, quantity: 6 }] }),
    /Not enough stock/
  );
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM Orders').get().n, 0);
  assert.strictEqual(db.prepare('SELECT Quantity FROM Stock WHERE Product_ID = 1').get().Quantity, 5);
});

test('order without items uses total_amount; delete removes items too', () => {
  const db = freshDb();
  const manual = createOrder(db, { customer_id: 1, employee_id: null, order_date: '2099-01-01', status: 'Processing', total_amount: 50, items: [] });
  assert.strictEqual(db.prepare('SELECT Total_amount, Order_Date FROM Orders WHERE Order_ID = ?').get(manual).Order_Date, '2099-01-01');
  const withItems = createOrder(db, { customer_id: 1, employee_id: null, order_date: null, total_amount: 0, items: [{ product_id: 1, quantity: 1 }] });
  assert.strictEqual(deleteOrder(db, withItems), 1);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM Order_Item').get().n, 0);
});

test('past order dates are rejected unless unchanged', () => {
  assert.throws(() => parseOrderDate('2000-01-01'), /old date/);
  assert.strictEqual(parseOrderDate('2000-01-01', '2000-01-01 10:00:00'), '2000-01-01');
  assert.strictEqual(parseOrderDate(todayISO()), todayISO());
  assert.throws(() => parseOrderDate('2026-13-45'), /YYYY-MM-DD/);
});

test('customer places own order and sees it in their list', () => {
  const db = freshDb();
  const id = placeCustomerOrder(db, 1, [{ product_id: 1, quantity: 2 }]);
  const list = listCustomerOrders(db, 1);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].Order_ID, id);
  assert.strictEqual(list[0].Total_amount, 200);
  assert.strictEqual(list[0].items[0].Product_name, 'Phone');
  assert.strictEqual(db.prepare('SELECT Quantity FROM Stock WHERE Product_ID = 1').get().Quantity, 3);
});

test('placing an order fails without a customer profile or with an empty cart', () => {
  const db = freshDb();
  db.prepare("INSERT INTO User (Username, Password, User_Role) VALUES ('staff', 'x', 'EMPLOYEE')").run();
  assert.throws(() => placeCustomerOrder(db, 2, [{ product_id: 1, quantity: 1 }]), /no customer profile/);
  assert.throws(() => placeCustomerOrder(db, 1, []), /cart is empty/);
});
