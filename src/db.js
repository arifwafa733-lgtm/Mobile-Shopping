// Replaces db1.py / get_connection(): opens SQLite and creates the tables.
// Uses Node's built-in node:sqlite (Node 22.13+), so no native build step.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

function openDb(file = process.env.DB_FILE || path.join(__dirname, '..', 'shop.db')) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8'));
  return db;
}

module.exports = { openDb };
