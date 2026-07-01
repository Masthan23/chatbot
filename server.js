require('dotenv').config();
const express = require('express');
const path = require('path');
const morgan = require('morgan');
const cron = require('node-cron');

const { applySecurityMiddleware } = require('./src/middleware/security');
const errorHandler = require('./src/middleware/errorHandler');
const logger = require('./src/utils/logger');
const { syncFromSheet } = require('./src/services/sheetsService');
const qaRoutes = require('./src/routes/qaRoutes');
const adminRoutes = require('./src/routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10kb' }));
app.use(morgan('tiny'));
applySecurityMiddleware(app);

app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', qaRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use(errorHandler);

async function start() {
  // Don't let a failed Google Sheets connection crash the whole server —
  // log it clearly and let the scheduled job retry later.
  await syncFromSheet().catch((err) => {
    logger.error(`Initial sheet sync failed: ${err.message}`);
  });

  const intervalMinutes = parseInt(process.env.SYNC_INTERVAL_MINUTES || '5', 10);
  cron.schedule(`*/${intervalMinutes} * * * *`, () => {
    syncFromSheet().catch((err) => logger.error(`Scheduled sync failed: ${err.message}`));
  });

  app.listen(PORT, () => {
    logger.info(`FAQ chatbot server running on port ${PORT}`);
  });
}

start();
