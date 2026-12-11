require('dotenv').config({ quiet: true });

const express = require('express');
const helmet = require('helmet');
const { connectDB } = require('./src/config/db');
const packing = require('./src/routes/packing.routes');
const { enabled } = require('./src/services/packing-devices');

async function start() {
  if (!enabled()) throw new Error('Enable mobile packing before starting the packing service.');
  await connectDB();
  const app = express();
  app.use(helmet());
  app.use(express.json({ limit: '8kb' }));
  app.use('/api/packing', packing);
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 400 || error.status === 413) {
      return res.status(error.status).json({ message: 'Invalid packing request.' });
    }
    console.error('Packing request failed', error.name);
    return res.status(500).json({ message: 'Packing service is temporarily unavailable.' });
  });
  const port = process.env.PORT || 5000;
  app.listen(port, '0.0.0.0', () => console.log('Inventory packing service listening on port ' + port));
}

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
