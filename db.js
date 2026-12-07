const mysql = require('mysql2/promise');
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';
const useSsl = process.env.DB_SSL === 'true';
const requiredProductionSettings = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
const missingProductionSettings = requiredProductionSettings
  .filter(name => !process.env[name]);

if (isProduction && missingProductionSettings.length) {
  throw new Error(`Missing required production database settings: ${missingProductionSettings.join(', ')}`);
}
if (isProduction && !useSsl) {
  throw new Error('DB_SSL=true is required in production.');
}

const ssl = useSsl
  ? {
    rejectUnauthorized: true,
    ...(process.env.DB_SSL_CA
      ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') }
      : {})
  }
  : undefined;

// Keep one small pool per warm Vercel function instance.
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'kafepoint_db',
  waitForConnections: true,
  connectionLimit: 5,
  allowPublicKeyRetrieval: !useSsl,
  ssl
});

module.exports = pool;
