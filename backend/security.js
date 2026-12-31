const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SECRET_FILE = path.join(__dirname, 'data', '.auth_secret');
const ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const STUDENT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_LOGIN_ATTEMPTS = 5;

const ADMIN_ROLES = ['AO', 'Warden', 'SWO', 'HOD', 'Guard'];
const ALLOWED_ROLES = [...ADMIN_ROLES, 'Student'];

// =========================================================
// 1. PERSISTENT CSPRNG AUTH SECRET (NEVER HARDCODED)
// =========================================================
function getAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32) {
    return process.env.AUTH_SECRET;
  }
  const dir = path.dirname(SECRET_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 64) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  return generated;
}

const AUTH_SECRET = getAuthSecret();

// =========================================================
// 2. SCRYPT PASSWORD HASHING + TIMING-SAFE VERIFICATION
// =========================================================
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Fail closed in production if required security secrets are missing or weak
if (IS_PRODUCTION) {
  const missing = [];
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) missing.push('AUTH_SECRET (>=32 chars)');
  for (const key of [
    'AO_ADMIN_PASSWORD',
    'WARDEN_ADMIN_PASSWORD',
    'SWO_ADMIN_PASSWORD',
    'HOD_ADMIN_PASSWORD',
    'GUARD_ADMIN_PASSWORD',
  ]) {
    if (!process.env[key]) missing.push(key);
  }
  if (missing.length > 0) {
    throw new Error(`[SECURITY FATAL] Missing required production environment variables: ${missing.join(', ')}`);
  }
}

// Admin directory stores ONLY scrypt hashes (configurable via environment variables)
const ADMIN_USERS = {
  AO: {
    role: 'AO',
    roleName: 'Administrative Officer (AO)',
    adminName: 'Dr. Prabhakar Rao',
    department: 'Central Administration & Institutional Oversight',
    email: (process.env.AO_ADMIN_EMAIL || 'ao@aiet.edu.in').toLowerCase(),
    passwordHash: hashPassword(process.env.AO_ADMIN_PASSWORD || 'ao@aiet2026'),
  },
  Warden: {
    role: 'Warden',
    roleName: 'Hostel Chief Warden',
    adminName: 'Mr. R. K. Gowda',
    department: 'Hostel Administration & Resident Care',
    email: (process.env.WARDEN_ADMIN_EMAIL || 'warden@aiet.edu.in').toLowerCase(),
    passwordHash: hashPassword(process.env.WARDEN_ADMIN_PASSWORD || 'warden@aiet2026'),
  },
  SWO: {
    role: 'SWO',
    roleName: 'Student Welfare Officer (SWO)',
    adminName: 'Dr. Suresh Babu',
    department: 'Student Welfare & Disciplinary Board',
    email: (process.env.SWO_ADMIN_EMAIL || 'swo@aiet.edu.in').toLowerCase(),
    passwordHash: hashPassword(process.env.SWO_ADMIN_PASSWORD || 'swo@aiet2026'),
  },
  HOD: {
    role: 'HOD',
    roleName: 'Head of Department (HOD)',
    adminName: 'Dr. K. N. Subramanya',
    department: 'Department of Computer Science & Engineering',
    email: (process.env.HOD_ADMIN_EMAIL || 'hod@aiet.edu.in').toLowerCase(),
    passwordHash: hashPassword(process.env.HOD_ADMIN_PASSWORD || 'hod@aiet2026'),
  },
  Guard: {
    role: 'Guard',
    roleName: 'Campus Gate Security Guard',
    adminName: 'Main Gate Security Desk',
    department: 'Campus Security & Gate Verification',
    email: (process.env.GUARD_ADMIN_EMAIL || 'guard@aiet.edu.in').toLowerCase(),
    passwordHash: hashPassword(process.env.GUARD_ADMIN_PASSWORD || 'guard@aiet2026'),
  },
};

function isStrongPassword(password) {
  if (typeof password !== 'string') return false;
  if (password.length < 8 || password.length > 128) return false;
  return /[A-Za-z]/.test(password) && /\d/.test(password);
}

// Student directory stores ONLY scrypt hashes.
// In production, NO demo student accounts are seeded unless ENABLE_DEV_SEEDS=1 is explicitly set.
function buildStudentAuthMap() {
  const map = new Map();
  const seedsEnabled = IS_PRODUCTION
    ? process.env.ENABLE_DEV_SEEDS === '1'
    : process.env.ENABLE_DEV_SEEDS !== '0';

  if (!seedsEnabled) {
    return map;
  }

  if (IS_PRODUCTION && !process.env.STUDENT_DEFAULT_PASSWORD) {
    throw new Error('[SECURITY FATAL] ENABLE_DEV_SEEDS=1 in production requires STUDENT_DEFAULT_PASSWORD to be set explicitly.');
  }

  const defaultPass = process.env.STUDENT_DEFAULT_PASSWORD || 'student@aiet2026';
  const seeds = [
    { usn: '1RV22CS089', email: 'aditya.cs22@rvce.edu.in', name: 'Aditya Sharma' },
    { usn: '1RV22EC045', email: 'rohan.ec22@rvce.edu.in', name: 'Rohan Mehta' },
    { usn: '1RV21ME078', email: 'vignesh.me21@rvce.edu.in', name: 'Vignesh Rao' },
  ];
  for (const s of seeds) {
    map.set(s.usn, {
      usn: s.usn,
      email: s.email.toLowerCase(),
      name: s.name,
      role: 'Student',
      passwordHash: hashPassword(defaultPass),
    });
  }
  return map;
}

const STUDENT_USERS = buildStudentAuthMap();

// Warn in console when running in non-production with default dev passwords
if (
  !IS_PRODUCTION &&
  (!process.env.AO_ADMIN_PASSWORD ||
    !process.env.WARDEN_ADMIN_PASSWORD ||
    !process.env.SWO_ADMIN_PASSWORD ||
    !process.env.HOD_ADMIN_PASSWORD ||
    !process.env.GUARD_ADMIN_PASSWORD)
) {
  console.warn(
    '[SECURITY NOTICE] Default dev passwords active in backend memory (hashed via scrypt). ' +
    'Set all *_ADMIN_PASSWORD variables, STUDENT_DEFAULT_PASSWORD, and AUTH_SECRET in production.'
  );
}

// =========================================================
// 3. HMAC-SHA256 SIGNED SESSION TOKENS + REVOCATION LIST
// =========================================================
const revokedTokenIds = new Map(); // jti -> expiryMs

function cleanupRevokedTokens() {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp <= now) revokedTokenIds.delete(jti);
  }
}

function base64UrlEncode(input) {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function signToken(user) {
  const now = Date.now();
  const isStudent = user.role === 'Student';
  const ttl = isStudent ? STUDENT_TOKEN_TTL_MS : ADMIN_TOKEN_TTL_MS;
  const payload = {
    sub: isStudent ? user.usn : user.email,
    email: user.email,
    role: user.role,
    name: isStudent ? user.name : user.adminName,
    ...(isStudent ? { usn: String(user.usn).toUpperCase() } : {}),
    ...(isStudent && user.deviceId ? { deviceId: String(user.deviceId).slice(0, 120) } : {}),
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + ttl,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: new Date(payload.exp).toISOString(),
    payload,
  };
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null;
    }
    if (!ALLOWED_ROLES.includes(payload.role)) return null;
    if (payload.role === 'Student' && !isValidUsn(payload.usn)) return null;
    cleanupRevokedTokens();
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

let pgRevokeHook = null;
let pgIsRevokedHook = null;

function setPgRevocationHooks({ revoke, isRevoked }) {
  pgRevokeHook = revoke;
  pgIsRevokedHook = isRevoked;
}

function revokeToken(payload) {
  if (payload && payload.jti && payload.exp) {
    cleanupRevokedTokens();
    revokedTokenIds.set(payload.jti, payload.exp);
    if (pgRevokeHook) {
      Promise.resolve(pgRevokeHook(payload.jti, payload.exp)).catch((err) => {
        console.error('[SECURITY] Failed persisting revoked token to PG:', err.message);
      });
    }
  }
}

async function isTokenRevokedAsync(payload) {
  if (!payload?.jti) return true;
  if (revokedTokenIds.has(payload.jti)) return true;
  if (pgIsRevokedHook) {
    try {
      const revoked = await pgIsRevokedHook(payload.jti);
      if (revoked) {
        revokedTokenIds.set(payload.jti, payload.exp || Date.now() + 60000);
        return true;
      }
    } catch (err) {
      console.error('[SECURITY] PG revocation check failed (failing closed):', err.message);
      return true;
    }
  }
  return false;
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

// =========================================================
// 4. CSPRNG TOKEN & ID GENERATORS (Replaces Math.random)
// =========================================================
function secureRandomDigits(digits) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits);
  return crypto.randomInt(min, max).toString();
}

function generateSecureToken(prefix, digits = 5) {
  return `${prefix}-${secureRandomDigits(digits)}`;
}

function generateRecordId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

// =========================================================
// 5. RATE LIMITING & BRUTE-FORCE PROTECTION
// =========================================================
const loginAttempts = new Map(); // key -> { count, resetAt }

function getClientIp(req) {
  const raw = req.socket?.remoteAddress || 'unknown';
  return String(raw).replace(/^::ffff:/, '');
}

function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, remainingAttempts: MAX_LOGIN_ATTEMPTS, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      remainingAttempts: 0,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return {
    allowed: true,
    remainingAttempts: MAX_LOGIN_ATTEMPTS - entry.count,
    retryAfterSec: 0,
  };
}

function recordFailedLogin(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginAttempts(key) {
  loginAttempts.delete(key);
}

// Global sliding-window API rate limiter
function createRateLimiter({ windowMs = 60 * 1000, max = 180, message = 'Too many requests, please slow down.' } = {}) {
  const buckets = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }, windowMs).unref?.();

  return (req, res, next) => {
    const ip = getClientIp(req);
    const now = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: message, retryAfterSec: retryAfter });
    }
    next();
  };
}

// =========================================================
// 6. AUTH & RBAC MIDDLEWARES
// =========================================================
async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
  }
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
  }
  if (await isTokenRevokedAsync(payload)) {
    return res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
  }
  req.user = payload;
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. This operation requires ${allowedRoles.join(' or ')} authority.`,
      });
    }
    next();
  };
}

/**
 * Resolves the target USN safely:
 * - For Student tokens: ALWAYS returns req.user.usn (ignores req.query / req.body).
 * - For Admin tokens: allows explicit requestedUsn if valid, otherwise null.
 */
function resolveScopedUsn(req, requestedUsn) {
  if (req.user?.role === 'Student') {
    return req.user.usn;
  }
  if (requestedUsn && isValidUsn(requestedUsn)) {
    return String(requestedUsn).trim().toUpperCase();
  }
  return null;
}

// =========================================================
// 7. INPUT SANITIZATION & PROTOTYPE POLLUTION DEFENSE
// =========================================================
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeDeep(value, depth = 0) {
  if (depth > 8) return undefined;
  if (typeof value === 'string') {
    return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 200).map((item) => sanitizeDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      clean[k] = sanitizeDeep(v, depth + 1);
    }
    return clean;
  }
  return undefined;
}

function sanitizeMiddleware(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeDeep(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeDeep(req.query);
  }
  next();
}

function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

// Strict validators
function isValidDateString(str) {
  if (typeof str !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(str);
}

function isValidUsn(str) {
  return typeof str === 'string' && /^[A-Za-z0-9]{6,20}$/.test(str.trim());
}

function isSafeUri(uri) {
  if (uri === undefined || uri === null || uri === '') return true;
  if (typeof uri !== 'string') return false;
  if (uri.length > 2 * 1024 * 1024) return false;
  const lower = uri.trim().toLowerCase();
  return (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('file://') ||
    lower.startsWith('content://') ||
    lower.startsWith('data:image/png;base64,') ||
    lower.startsWith('data:image/jpeg;base64,') ||
    lower.startsWith('data:image/jpg;base64,') ||
    lower.startsWith('data:image/webp;base64,')
  );
}

function clampString(val, maxLen = 500, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen).trim();
}

function isValidEmail(str) {
  return typeof str === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str.trim()) && str.length <= 160;
}

function isValidPhone(str) {
  return typeof str === 'string' && /^[+\d][\d\s\-()]{6,20}$/.test(str.trim());
}

function pickAllowed(obj, allowedKeys) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (envOrigins.includes(origin)) return true;
  if (process.env.NODE_ENV !== 'production') {
    return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i.test(origin);
  }
  return false;
}

module.exports = {
  ADMIN_USERS,
  STUDENT_USERS,
  ADMIN_ROLES,
  ALLOWED_ROLES,
  hashPassword,
  verifyPassword,
  isStrongPassword,
  signToken,
  verifyToken,
  revokeToken,
  isTokenRevokedAsync,
  setPgRevocationHooks,
  extractBearerToken,
  generateSecureToken,
  generateRecordId,
  secureRandomDigits,
  getClientIp,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
  createRateLimiter,
  requireAuth,
  requireRole,
  resolveScopedUsn,
  sanitizeMiddleware,
  securityHeadersMiddleware,
  isValidDateString,
  isValidUsn,
  isSafeUri,
  clampString,
  isValidEmail,
  isValidPhone,
  pickAllowed,
  isAllowedOrigin,
};
