const express = require('express');
const path = require('path');
const { friendlyError } = require('./util');

function createApp(db) {
  const app = express();
  app.use(express.json());

  // Simple CORS so a web front-end can call the API (mobile apps do not need it).
  app.use((req, res, next) => {
    res.set({
      'Access-Control-Allow-Origin': process.env.CORS_ORIGIN || '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.use('/api/auth', require('./routes/auth')(db));
  app.use('/api/dashboard', require('./routes/dashboard')(db));
  app.use('/api/users', require('./routes/users')(db));
  app.use('/api/products', require('./routes/products')(db));
  app.use('/api/customers', require('./routes/customers')(db));
  app.use('/api/employees', require('./routes/employees')(db));
  app.use('/api/stock', require('./routes/stock')(db));
  app.use('/api/orders', require('./routes/orders')(db));
  app.use('/api/my', require('./routes/my')(db));

  // The mobile web front-end (public/ folder)
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // Central error handler (replaces the try/except + flash(friendly_error(...)) blocks).
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.status && err.message && !err.type) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    const friendly = friendlyError(err);
    if (friendly) return res.status(friendly.status).json({ error: friendly.message });
    console.error(err);
    res.status(500).json({ error: 'Server error. Please try again.' });
  });

  return app;
}

module.exports = { createApp };
