// Input helpers + friendly database errors (replaces friendly_error() in app.py).

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = (message) => new HttpError(400, message);

function int(value, name) {
  const n = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isInteger(n)) {
    throw bad(`${name} must be a whole number`);
  }
  return n;
}

function num(value, name, { min = 0, optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  const n = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(n)) {
    throw bad(`${name} must be a number`);
  }
  if (n < min) throw bad(`${name} cannot be less than ${min}`);
  return n;
}

function text(value, name, { required = false } = {}) {
  const s = value === undefined || value === null ? '' : String(value).trim();
  if (required && !s) throw bad(`${name} is required`);
  return s || null;
}

function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Same rule as parse_order_date(): no past dates, but an unchanged old date is allowed.
function parseOrderDate(value, oldDate = null) {
  if (!value) return null;
  const s = String(value).slice(0, 10);
  const parsed = new Date(s);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== s) {
    throw bad('order_date must look like YYYY-MM-DD');
  }
  if (s < todayISO()) {
    if (oldDate && s === String(oldDate).slice(0, 10)) return s;
    throw bad('Order date cannot be an old date. Choose today or a future date.');
  }
  return s;
}

function friendlyError(err, what = 'record') {
  const msg = String((err && err.message) || err);
  if (msg.includes('UNIQUE constraint failed')) {
    return { status: 409, message: `Duplicate ${what}: this value already exists. Please use a different one.` };
  }
  if (msg.includes('FOREIGN KEY constraint failed')) {
    return {
      status: 409,
      message: 'Related record problem: the referenced ID does not exist, or this record is used in other records.',
    };
  }
  if (msg.includes('NOT NULL constraint failed')) {
    return { status: 400, message: 'A required field is empty. Please fill in all required fields.' };
  }
  if (msg.includes('CHECK constraint failed')) {
    return { status: 400, message: 'One of the values is not allowed (check constraint failed).' };
  }
  return null;
}

module.exports = { HttpError, bad, int, num, text, parseOrderDate, todayISO, friendlyError };
