import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { query } from './db.js';
import authRoutes from './routes/authRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import adisyonRoutes from './routes/adisyonRoutes.js';
import reconcileRoutes from './routes/reconcileRoutes.js';
import raporRoutes from './routes/raporRoutes.js';
import belgeRoutes from './routes/belgeRoutes.js';

const app = express();

app.use(cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: '2mb' }));
if (config.isProd) app.use(morgan('combined'));
else app.use(morgan('dev'));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

// Sağlık kontrolü
app.get('/api/health', (_req, res) => res.json({ ok: true, env: config.nodeEnv, time: new Date().toISOString() }));

app.use('/api/auth', authRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/adisyonlar', adisyonRoutes);
app.use('/api', reconcileRoutes); // /api/reconcile/* ve /api/dashboard
app.use('/api/rapor', raporRoutes);
app.use('/api/belgeler', belgeRoutes);

// 404
app.use((_req, res) => res.status(404).json({ error: 'Bulunamadı' }));

// Hata yakalayıcı
app.use((err, _req, res, _next) => {
  console.error('Sunucu hatası:', err);
  res.status(500).json({ error: 'Sunucu hatası', message: err.message });
});

async function start() {
  try {
    await query('SELECT 1');
    app.listen(config.port, () => {
      console.log(`✅ Bircil API ${config.port} portunda (${config.nodeEnv})`);
    });
  } catch (err) {
    console.error('Veritabanına bağlanılamadı. Migration koştunuz mu? (npm run migrate)');
    console.error(err.message);
    process.exit(1);
  }
}

start();