const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const env = require('./config/env');
const { uploadsDir } = require('./config/storage');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/auth');
const tournamentRoutes = require('./routes/tournaments');
const teamRoutes = require('./routes/teams');
const playerRoutes = require('./routes/players');
const excelRoutes = require('./routes/excel');
const auctionRoutes = require('./routes/auction');
const resultsRoutes = require('./routes/results');
const inviteRoutes = require('./routes/invites');
const publicCaptainRoutes = require('./routes/publicCaptain');
const publicPlayerRoutes = require('./routes/publicPlayer');
const demoRoutes = require('./routes/demo');
const strategyRoutes = require('./routes/strategy');

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin: env.clientUrl.split(',').map((s) => s.trim().replace(/\/+$/, '')),
    credentials: true,
  })
);

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

// Serve local uploaded images fallback
app.use('/uploads', express.static(uploadsDir));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/tournaments', tournamentRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/players', playerRoutes);
app.use('/api/excel', excelRoutes);
app.use('/api/auction', auctionRoutes);
app.use('/api/results', resultsRoutes);
app.use('/api/invites', inviteRoutes);
app.use('/api/public', publicCaptainRoutes);
app.use('/api/public', publicPlayerRoutes);
app.use('/api/demo', demoRoutes);
app.use('/api/strategy', strategyRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
