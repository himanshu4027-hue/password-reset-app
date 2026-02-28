/**
 * MAHAMAYA TRADERS - Node.js Backend
 * Deploy-ready for Render.com (Free Tier)
 * JWT Auth + bcrypt + MongoDB Atlas + Email Reset + Cloud Backups
 */

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/auth');
const dataRoutes = require('./routes/data');
const backupRoutes = require('./routes/backup');
const { startBackupScheduler } = require('./utils/backupScheduler');
const User = require('./models/User');

const app = express();
const PORT = process.env.PORT || 5000;

// ── Security Middleware ──────────────────────────────────────────────────────
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: false,
}));

// ── CORS — Allow Capacitor APK + localhost + Render ─────────────────────────
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:5000',
  'http://localhost:4173',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean),
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);  // Mobile apps / curl
    if (allowedOrigins.indexOf(origin) !== -1) return callback(null, true);
    if (/^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
    if (/\.onrender\.com$/.test(origin)) return callback(null, true);
    callback(new Error(`CORS: Origin ${origin} not allowed`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Shop-Id'],
}));

// ── Logging ──────────────────────────────────────────────────────────────────
app.use(process.env.NODE_ENV === 'production' ? morgan('combined') : morgan('dev'));

// ── Compression + Body Parser ────────────────────────────────────────────────
app.use(compression());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ── Global Rate Limiter ───────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max: parseInt(process.env.RATE_LIMIT_MAX || '100'),
  message: { ok: false, message: 'Too many requests. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', globalLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/data', dataRoutes);
app.use('/api/backup', backupRoutes);

// ── Health Check (used by Render + frontend test) ─────────────────────────────
app.get('/api/health', async (_req, res) => {
  const dbStatus = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  res.json({
    ok: true,
    status: 'running',
    server: 'Mahamaya Traders Backend',
    version: '2.1.0',
    database: dbStatus,
    timestamp: new Date().toISOString(),
    timezone: 'Asia/Kolkata',
    backupCron: process.env.BACKUP_CRON || '0 2 * * *',
    cloudServices: {
      googleDrive: !!process.env.GOOGLE_CLIENT_ID,
      dropbox: !!process.env.DROPBOX_ACCESS_TOKEN,
      backblaze: !!process.env.B2_APPLICATION_KEY_ID,
    },
  });
});

// Root route for Render health ping
app.get('/', (_req, res) => {
  res.json({ ok: true, message: 'Mahamaya Traders API is running.' });
});

// ── 404 Handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ ok: false, message: `Route ${req.method} ${req.path} not found.` });
});

// ── Global Error Handler ──────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[Server] Error:', err.message);
  if (err.message?.includes('CORS')) {
    return res.status(403).json({ ok: false, message: err.message });
  }
  res.status(500).json({ ok: false, message: 'Internal server error.' });
});

// ── Connect MongoDB + Start ───────────────────────────────────────────────────
async function startServer() {
  try {
    if (!process.env.MONGODB_URI) {
      console.error('❌ MONGODB_URI not set! Copy server/.env.example → server/.env');
      process.exit(1);
    }

    console.log('🔌 Connecting to MongoDB Atlas...');
    await mongoose.connect(process.env.MONGODB_URI, {
      dbName: process.env.DB_NAME || 'mahamaya_traders',
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
    });
    console.log('✅ MongoDB Atlas connected!');

    await createDefaultAdmin();
    startBackupScheduler();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`\n🚀 Server running → http://0.0.0.0:${PORT}`);
      console.log(`📧 Recovery Email: ${process.env.ADMIN_RECOVERY_EMAIL || 'shubhanshu97@gmail.com'}`);
      console.log(`💾 Backup Cron: ${process.env.BACKUP_CRON || '0 2 * * *'}`);
      console.log(`\n✅ Endpoints:`);
      console.log(`   GET  /api/health`);
      console.log(`   POST /api/auth/login`);
      console.log(`   POST /api/auth/forgot-password`);
      console.log(`   POST /api/auth/change-password`);
      console.log(`   GET  /api/data`);
      console.log(`   POST /api/data`);
      console.log(`   POST /api/backup/manual`);
      console.log(`   GET  /api/backup/list`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error.message);
    process.exit(1);
  }
}

async function createDefaultAdmin() {
  try {
    const adminEmail = process.env.DEFAULT_ADMIN_EMAIL || 'admin@mahamaya.com';
    const existing = await User.findOne({ email: adminEmail });
    if (!existing) {
      const user = new User({
        email: adminEmail,
        password: process.env.DEFAULT_ADMIN_PASSWORD || 'admin123',
        role: 'admin',
        shopName: process.env.SHOP_NAME || 'MAHAMAYA TRADERS',
      });
      await user.save();
      console.log(`✅ Default admin: ${adminEmail} / ${process.env.DEFAULT_ADMIN_PASSWORD || 'admin123'}`);
    } else {
      console.log(`✅ Admin exists: ${adminEmail}`);
    }
  } catch (err) {
    console.warn('[Setup]', err.message);
  }
}

process.on('unhandledRejection', (reason) => console.error('[Server] Unhandled:', reason));
process.on('uncaughtException', (err) => { console.error('[Server] Uncaught:', err.message); process.exit(1); });
process.on('SIGTERM', async () => { await mongoose.connection.close(); process.exit(0); });

startServer();
