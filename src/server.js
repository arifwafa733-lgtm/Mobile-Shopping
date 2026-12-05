const bcrypt = require('bcryptjs');
const { openDb } = require('./db');
const { createApp } = require('./app');

const db = openDb();

// First run: create one ADMIN so you can log in.
if (db.prepare('SELECT COUNT(*) AS n FROM User').get().n === 0) {
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  db.prepare("INSERT INTO User (Username, Phone, Password, User_Role) VALUES ('admin', NULL, ?, 'ADMIN')").run(
    bcrypt.hashSync(password, 10)
  );
  console.log('Created first admin user: admin (change the password!)');
}

const port = process.env.PORT || 3000;
createApp(db).listen(port, () => console.log(`API running on http://localhost:${port}`));
