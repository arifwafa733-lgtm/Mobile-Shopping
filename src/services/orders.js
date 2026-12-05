// Order logic that touches several tables lives here so it can be tested without Express.
const { HttpError, bad } = require('../util');

const STATUSES = ['Pending', 'Processing', 'Delivered', 'Cancelled'];

function inTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// order = { customer_id, employee_id, order_date, status, total_amount, items: [{product_id, quantity}] }
// With items: total is calculated from product prices and stock is reduced.
// Without items: total_amount is used as given (same as the old Flask form).
function createOrder(db, order) {
  return inTransaction(db, () => {
    let total = order.total_amount;
    const wanted = new Map();
    for (const it of order.items || []) {
      wanted.set(it.product_id, (wanted.get(it.product_id) || 0) + it.quantity);
    }

    if (wanted.size) {
      total = 0;
      for (const [productId, qty] of wanted) {
        const product = db.prepare('SELECT Price FROM Product WHERE Product_ID = ?').get(productId);
        if (!product) throw bad(`Product ${productId} does not exist`);
        const stock = db.prepare('SELECT Quantity FROM Stock WHERE Product_ID = ?').get(productId);
        if (!stock || stock.Quantity < qty) {
          throw new HttpError(409, `Not enough stock for product ${productId}`);
        }
        total += product.Price * qty;
      }
    }

    const result = db
      .prepare(
        `INSERT INTO Orders (Customer_ID, Employee_ID, Total_amount, Order_Date, Status)
         VALUES (?, ?, ?, COALESCE(?, date('now')), ?)`
      )
      .run(order.customer_id, order.employee_id, total, order.order_date, order.status || 'Pending');
    const orderId = Number(result.lastInsertRowid);

    for (const [productId, qty] of wanted) {
      db.prepare('INSERT INTO Order_Item (Order_ID, Product_ID, Quantity) VALUES (?, ?, ?)').run(orderId, productId, qty);
      db.prepare('UPDATE Stock SET Quantity = Quantity - ? WHERE Product_ID = ?').run(qty, productId);
    }
    return orderId;
  });
}

function deleteOrder(db, orderId) {
  return inTransaction(db, () => {
    db.prepare('DELETE FROM Order_Item WHERE Order_ID = ?').run(orderId);
    return db.prepare('DELETE FROM Orders WHERE Order_ID = ?').run(orderId).changes;
  });
}

// A logged-in customer places their own order (their Customer row is found from the user id).
function placeCustomerOrder(db, userId, items) {
  const c = db.prepare('SELECT Customer_ID FROM Customer WHERE User_ID = ? ORDER BY Customer_ID LIMIT 1').get(userId);
  if (!c) throw bad('This account has no customer profile, so it cannot place orders');
  if (!items.length) throw bad('Your cart is empty');
  return createOrder(db, {
    customer_id: c.Customer_ID, employee_id: null, order_date: null,
    status: 'Pending', total_amount: 0, items,
  });
}

function listCustomerOrders(db, userId) {
  const orders = db
    .prepare(
      `SELECT O.Order_ID, O.Total_amount, O.Order_Date, O.Status
       FROM Orders O JOIN Customer C ON C.Customer_ID = O.Customer_ID
       WHERE C.User_ID = ? ORDER BY O.Order_ID DESC`
    )
    .all(userId);
  const itemsOf = db.prepare(
    `SELECT P.Product_name, P.Price, I.Quantity
     FROM Order_Item I JOIN Product P ON P.Product_ID = I.Product_ID WHERE I.Order_ID = ?`
  );
  return orders.map((o) => ({ ...o, items: itemsOf.all(o.Order_ID) }));
}

module.exports = { STATUSES, createOrder, deleteOrder, placeCustomerOrder, listCustomerOrders };
