import 'dotenv/config';

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: num(process.env.PORT, 4000),
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgres://bircil:change_me@localhost:5432/bircil',
  jwtSecret: process.env.JWT_SECRET || 'dev_insecure_secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  admin: {
    email: (process.env.ADMIN_EMAIL || 'sahip@ornek.com').toLowerCase(),
    password: process.env.ADMIN_PASSWORD || 'change_me_strong',
    name: process.env.ADMIN_NAME || 'Sahip',
  },
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};