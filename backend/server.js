const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const {
  USE_POSTGRES,
  initDb,
  readDbAsync,
  mutateDb,
  getIntegrityStatusAsync,
  getStudentAuthPg,
  getStudentAuthByEmailPg,
  upsertStudentAuthPg,
  deleteStudentAuthPg,
  getAdminAuthPg,
  appendAuditLog,
  closeDb,
} = require('./db');
const {
  ADMIN_USERS,
  STUDENT_USERS,
  ADMIN_ROLES,
  hashPassword,
  verifyPassword,
  isStrongPassword,
  signToken,
  verifyToken,
  revokeToken,
  isTokenRevokedAsync,
  extractBearerToken,
  generateSecureToken,
  generateRecordId,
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
} = require('./security');

const app = express();
const PORT = process.env.PORT || 5000;

// =========================================================
// AUTHORITATIVE SERVER-SIDE DECLARED HOLIDAYS (2024 - 2026)
// Mirrors src/utils/holidays.ts — client can NEVER self-declare a holiday!
// =========================================================
const HOLIDAYS = [
  // 2024
  { start: '2024-01-15', end: '2024-01-15', name: 'Makara Sankranti / Pongal' },
  { start: '2024-01-26', end: '2024-01-26', name: 'Republic Day' },
  { start: '2024-03-08', end: '2024-03-08', name: 'Maha Shivaratri' },
  { start: '2024-03-25', end: '2024-03-25', name: 'Holi Festival' },
  { start: '2024-04-09', end: '2024-04-09', name: 'Ugadi / Gudi Padwa' },
  { start: '2024-04-11', end: '2024-04-11', name: 'Eid-ul-Fitr' },
  { start: '2024-04-14', end: '2024-04-14', name: 'Dr. B.R. Ambedkar Jayanti' },
  { start: '2024-05-01', end: '2024-05-01', name: 'May Day (Labor Day)' },
  { start: '2024-06-17', end: '2024-06-17', name: 'Bakrid / Eid al-Adha' },
  { start: '2024-07-17', end: '2024-07-17', name: 'Muharram' },
  { start: '2024-08-15', end: '2024-08-15', name: 'Independence Day' },
  { start: '2024-09-07', end: '2024-09-07', name: 'Ganesh Chaturthi' },
  { start: '2024-10-02', end: '2024-10-02', name: 'Mahatma Gandhi Jayanti' },
  { start: '2024-10-11', end: '2024-10-13', name: 'Dussehra / Vijayadashami Break' },
  { start: '2024-10-31', end: '2024-11-03', name: 'Diwali / Deepavali Holidays' },
  { start: '2024-11-01', end: '2024-11-01', name: 'Kannada Rajyotsava' },
  { start: '2024-12-25', end: '2024-12-25', name: 'Christmas Day' },
  // 2025
  { start: '2025-01-14', end: '2025-01-16', name: 'Sankranti / Pongal Break' },
  { start: '2025-01-26', end: '2025-01-26', name: 'Republic Day' },
  { start: '2025-02-26', end: '2025-02-26', name: 'Maha Shivaratri' },
  { start: '2025-03-30', end: '2025-03-30', name: 'Ugadi' },
  { start: '2025-03-31', end: '2025-03-31', name: 'Eid-ul-Fitr' },
  { start: '2025-04-14', end: '2025-04-14', name: 'Dr. B.R. Ambedkar Jayanti' },
  { start: '2025-05-01', end: '2025-05-01', name: 'May Day' },
  { start: '2025-08-15', end: '2025-08-15', name: 'Independence Day' },
  { start: '2025-08-27', end: '2025-08-27', name: 'Ganesh Chaturthi' },
  { start: '2025-10-02', end: '2025-10-02', name: 'Mahatma Gandhi Jayanti' },
  { start: '2025-10-20', end: '2025-10-24', name: 'Diwali / Deepavali Break' },
  { start: '2025-11-01', end: '2025-11-01', name: 'Kannada Rajyotsava' },
  { start: '2025-12-25', end: '2025-12-25', name: 'Christmas Day' },
  // 2026
  { start: '2026-01-15', end: '2026-01-15', name: 'Makara Sankranti' },
  { start: '2026-01-26', end: '2026-01-26', name: 'Republic Day' },
  { start: '2026-03-19', end: '2026-03-19', name: 'Ugadi' },
  { start: '2026-04-14', end: '2026-04-14', name: 'Dr. B.R. Ambedkar Jayanti' },
  { start: '2026-05-01', end: '2026-05-01', name: 'May Day' },
  { start: '2026-08-15', end: '2026-08-15', name: 'Independence Day' },
  { start: '2026-10-02', end: '2026-10-02', name: 'Gandhi Jayanti' },
  { start: '2026-11-01', end: '2026-11-01', name: 'Kannada Rajyotsava' },
  { start: '2026-11-08', end: '2026-11-12', name: 'Diwali Festival Break' },
  { start: '2026-12-25', end: '2026-12-25', name: 'Christmas Day' },
];

function findGovtHoliday(startDate, endDate = startDate) {
  return HOLIDAYS.find((h) => startDate >= h.start && endDate <= h.end) || null;
}

function calculateLeaveDaysFromDates(startDate, endDate) {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((endMs - startMs) / 86400000) + 1;
}

function calculateChargedDaysServer(totalCalendarDays, startSession, returnSession, isGovtHoliday) {
  if (isGovtHoliday) return 0;
  let counted = totalCalendarDays;
  if (startSession === 'Evening' && counted > 0) counted -= 1;
  if (returnSession === 'Morning' && counted > 0) counted -= 1;
  return Math.max(0, counted);
}

// Lookup or lazily initialize per-student profile record (never shares one global db.profile across students)
function getOrCreateStudentProfile(db, usn) {
  const cleanUsn = String(usn || '').trim().toUpperCase();
  if (!db.profiles || typeof db.profiles !== 'object' || Array.isArray(db.profiles)) {
    db.profiles = {};
  }
  if (db.profile && db.profile.usn && !db.profiles[String(db.profile.usn).toUpperCase()]) {
    db.profiles[String(db.profile.usn).toUpperCase()] = { ...db.profile };
  }
  if (db.profiles[cleanUsn]) {
    return db.profiles[cleanUsn];
  }
  const dirEntry = (db.students || []).find((s) => String(s.usn).toUpperCase() === cleanUsn);
  if (dirEntry) {
    const authUser =
      (db.studentAuth && db.studentAuth[cleanUsn]) || STUDENT_USERS.get(cleanUsn);
    const created = {
      usn: cleanUsn,
      name: dirEntry.name || cleanUsn,
      branch: dirEntry.branch || 'Engineering',
      mail: authUser?.email || '',
      contactNumber: dirEntry.contactNumber || '',
      guardianContact: dirEntry.guardianContact || '',
      hostelBlock: dirEntry.hostelBlock || '',
      roomNumber: dirEntry.roomNumber || '',
      currentSemester: dirEntry.currentSemester || 5,
      academicYear: dirEntry.year || '',
      leavesCount: 0,
      isOutingBlocked: (db.blockedStudents || []).some((b) => String(b.usn).toUpperCase() === cleanUsn),
      outingBlockReason:
        (db.blockedStudents || []).find((b) => String(b.usn).toUpperCase() === cleanUsn)?.reason || null,
    };
    db.profiles[cleanUsn] = created;
    return created;
  }
  return null;
}

// Helper to sanitize client deviceId / deviceModel
function normalizeDeviceId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 120);
  return cleaned.length >= 6 ? cleaned : '';
}

function getBoundDeviceInfo(db, usn) {
  const cleanUsn = String(usn || '').trim().toUpperCase();
  const studentRec = (db.students || []).find((s) => String(s.usn).toUpperCase() === cleanUsn);
  const profileRec = db.profiles && db.profiles[cleanUsn];
  const authRec = db.studentAuth && db.studentAuth[cleanUsn];
  const activeDeviceId =
    normalizeDeviceId(studentRec?.activeDeviceId) ||
    normalizeDeviceId(profileRec?.activeDeviceId) ||
    normalizeDeviceId(authRec?.activeDeviceId) ||
    '';
  const deviceModel =
    clampString(studentRec?.deviceModel || profileRec?.deviceModel || authRec?.deviceModel, 100) || '';
  return { activeDeviceId, deviceModel, studentRec, profileRec, authRec };
}

function setBoundDeviceInfo(db, usn, deviceId, deviceModel) {
  const cleanUsn = String(usn || '').trim().toUpperCase();
  const cleanId = normalizeDeviceId(deviceId);
  const cleanModel = clampString(deviceModel, 100);

  if (db.profiles && db.profiles[cleanUsn]) {
    db.profiles[cleanUsn].activeDeviceId = cleanId;
    db.profiles[cleanUsn].deviceModel = cleanModel;
  }
  if (db.profile && String(db.profile.usn).toUpperCase() === cleanUsn) {
    db.profile.activeDeviceId = cleanId;
    db.profile.deviceModel = cleanModel;
  }
  if (db.studentAuth && db.studentAuth[cleanUsn]) {
    db.studentAuth[cleanUsn].activeDeviceId = cleanId;
    db.studentAuth[cleanUsn].deviceModel = cleanModel;
  }
  if (!Array.isArray(db.students)) db.students = [];
  const idx = db.students.findIndex((s) => String(s.usn).toUpperCase() === cleanUsn);
  if (idx >= 0) {
    db.students[idx].activeDeviceId = cleanId;
    db.students[idx].deviceModel = cleanModel;
  }
}

// Attach activeDeviceId & deviceModel onto returned profile so UI displays real binding
function enrichProfileWithDevice(db, profile) {
  if (!profile || !profile.usn) return profile;
  const info = getBoundDeviceInfo(db, profile.usn);
  return {
    ...profile,
    activeDeviceId: info.activeDeviceId || '',
    deviceModel: info.deviceModel || '',
  };
}

// Express 4 safe async wrapper so rejected promises ALWAYS reach the global error handler
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// Role guards
// NOTE: Guard is intentionally excluded from anyAdmin so security staff can ONLY perform gate operations.
const anyAdmin = [requireAuth, requireRole('AO', 'Warden', 'SWO', 'HOD')];
const gateStaff = [requireAuth, requireRole('Guard', 'Warden', 'AO')];

app.disable('x-powered-by');
app.set('trust proxy', 1);

// 1. Security Headers
app.use(securityHeadersMiddleware);

// 2. Restricted CORS
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS origin not allowed'));
      }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'Authorization'],
    credentials: true,
    maxAge: 600,
  })
);

// 3. Body size limits & strict JSON parsing
app.use(express.json({ limit: '2mb', strict: true }));

// 4. Prototype-pollution & control-character sanitization
app.use(sanitizeMiddleware);

// 5. Global API Rate Limiting
app.use('/api', createRateLimiter({ windowMs: 60 * 1000, max: 240 }));

// 6. Privacy-safe Request Logger
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} (${getClientIp(req)})`);
  next();
});

// Helper to run atomic read-modify-write safely (PostgreSQL ACID tx or serialized JSON fallback)
function executeMutation(fn) {
  return mutateDb(fn);
}

// =========================================================
// 1. HEALTH & INTEGRITY STATUS
// =========================================================
app.get(
  '/api/health',
  asyncHandler(async (req, res) => {
    const integrity = await getIntegrityStatusAsync();
    res.json({
      status: integrity.healthy ? 'online' : 'degraded',
      timestamp: new Date().toISOString(),
      service: 'AIETNEST Hostel Management Backend API',
      version: '2.2.0-postgres',
      database: {
        engine: integrity.engine,
        healthy: integrity.healthy,
        ...(integrity.latencyMs !== undefined ? { latencyMs: integrity.latencyMs } : {}),
      },
      security: {
        authRequiredForAdmin: true,
        authRequiredForStudent: true,
        gateStaffRequired: true,
        checksumProtectedDb: true,
        atomicWrites: true,
        uuidRecordIds: true,
      },
      integrity: {
        healthy: integrity.healthy,
        engine: integrity.engine,
        schemaVersion: integrity.schemaVersion || 1,
        backupCount: integrity.backupCount || 0,
        lastCheckedAt: integrity.lastCheckedAt,
      },
    });
  })
);

// =========================================================
// 2. AUTHENTICATION (Admin + Student, scrypt + HMAC-SHA256)
// =========================================================
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many authentication attempts. Please try again later.',
});

app.post(
  '/api/auth/admin/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const email = clampString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const requestedRole = clampString(req.body?.role, 20);

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Invalid email format.' });
    }
    if (requestedRole && !ADMIN_ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: 'Invalid administrative desk selected.' });
    }

    const rateKey = `admin:${ip}:${email}`;
    const rate = checkLoginRateLimit(rateKey);
    if (!rate.allowed) {
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: email,
          role: requestedRole || 'unknown',
          action: 'ADMIN_LOGIN_LOCKED_OUT',
          outcome: 'DENIED',
          ip,
          details: `Rate limit lockout active (${rate.retryAfterSec}s remaining).`,
        });
      });
      return res.status(429).json({
        error: `Account temporarily locked due to repeated failed attempts. Retry in ${Math.ceil(rate.retryAfterSec / 60)} min.`,
        retryAfterSec: rate.retryAfterSec,
      });
    }

    let user = null;
    if (USE_POSTGRES) {
      try {
        user = await getAdminAuthPg(email);
      } catch (err) {
        console.error('[AUTH] PG admin lookup failed:', err.message);
      }
    }
    if (!user) {
      const matchedRole = ADMIN_ROLES.find((r) => ADMIN_USERS[r].email === email);
      user = matchedRole ? ADMIN_USERS[matchedRole] : null;
    }
    const passwordOk = user ? verifyPassword(password, user.passwordHash) : false;

    if (!user || !passwordOk) {
      recordFailedLogin(rateKey);
      const updatedRate = checkLoginRateLimit(rateKey);
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: email,
          role: requestedRole || 'unknown',
          action: 'ADMIN_LOGIN_FAILED',
          outcome: 'DENIED',
          ip,
          details: `Invalid credentials. Remaining attempts: ${updatedRate.remainingAttempts}.`,
        });
      });
      return res.status(401).json({
        error: 'Invalid email or password.',
        remainingAttempts: updatedRate.remainingAttempts,
      });
    }

    if (requestedRole && user.role !== requestedRole) {
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: email,
          role: user.role,
          action: 'ADMIN_LOGIN_WRONG_DESK',
          outcome: 'DENIED',
          ip,
          details: `Attempted to sign into ${requestedRole} desk using ${user.role} credentials.`,
        });
      });
      return res.status(403).json({
        error: `These credentials are authorized for ${user.roleName}, not the ${requestedRole} desk.`,
      });
    }

    clearLoginAttempts(rateKey);
    const { token, expiresAt } = signToken(user);

    await executeMutation((db) => {
      appendAuditLog(db, {
        actor: user.email,
        role: user.role,
        action: 'ADMIN_LOGIN_SUCCESS',
        outcome: 'SUCCESS',
        ip,
        details: `${user.roleName} session issued.`,
      });
    });

    res.json({
      token,
      expiresAt,
      user: {
        role: user.role,
        roleName: user.roleName,
        adminName: user.adminName,
        department: user.department,
        email: user.email,
      },
    });
  })
);

// Resolve persisted student auth record by USN or email across PostgreSQL -> db.json -> dev seeds
async function findStudentAuth(identifier) {
  const raw = String(identifier || '').trim();
  const isEmail = raw.includes('@');
  const upperUsn = raw.toUpperCase();
  const lowerEmail = raw.toLowerCase();

  if (USE_POSTGRES) {
    try {
      const pgRec = isEmail
        ? await getStudentAuthByEmailPg(lowerEmail)
        : await getStudentAuthPg(upperUsn);
      if (pgRec) return pgRec;
    } catch (err) {
      console.error('[AUTH] PG student lookup failed:', err.message);
    }
  }

  const db = await readDbAsync();
  const store = db && db.studentAuth && typeof db.studentAuth === 'object' ? db.studentAuth : {};
  if (isEmail) {
    for (const rec of Object.values(store)) {
      if (rec && String(rec.email || '').toLowerCase() === lowerEmail) return rec;
    }
    for (const rec of STUDENT_USERS.values()) {
      if (rec && String(rec.email || '').toLowerCase() === lowerEmail) return rec;
    }
    return null;
  }

  return store[upperUsn] || STUDENT_USERS.get(upperUsn) || null;
}

app.post(
  '/api/auth/student/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const rawIdentifier = clampString(
      req.body?.usn || req.body?.identifier || req.body?.email,
      160
    );
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawIdentifier || !password) {
      return res.status(400).json({ error: 'USN (or email) and password are required.' });
    }
    const isEmailLogin = rawIdentifier.includes('@');
    if (isEmailLogin ? !isValidEmail(rawIdentifier) : !isValidUsn(rawIdentifier)) {
      return res.status(400).json({ error: 'Enter a valid USN or institutional email address.' });
    }

    const rateKey = `student:${ip}:${rawIdentifier.toLowerCase()}`;
    const rate = checkLoginRateLimit(rateKey);
    if (!rate.allowed) {
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: rawIdentifier,
          role: 'Student',
          action: 'STUDENT_LOGIN_LOCKED_OUT',
          outcome: 'DENIED',
          ip,
          details: `Rate limit lockout active (${rate.retryAfterSec}s remaining).`,
        });
      });
      return res.status(429).json({
        error: `Account temporarily locked due to repeated failed attempts. Retry in ${Math.ceil(rate.retryAfterSec / 60)} min.`,
        retryAfterSec: rate.retryAfterSec,
      });
    }

    const studentAuth = await findStudentAuth(rawIdentifier);
    const passwordOk = studentAuth ? verifyPassword(password, studentAuth.passwordHash) : false;

    if (!studentAuth || !passwordOk) {
      recordFailedLogin(rateKey);
      const updatedRate = checkLoginRateLimit(rateKey);
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: rawIdentifier,
          role: 'Student',
          action: 'STUDENT_LOGIN_FAILED',
          outcome: 'DENIED',
          ip,
          details: `Invalid credentials. Remaining attempts: ${updatedRate.remainingAttempts}.`,
        });
      });
      return res.status(401).json({
        error: 'Invalid USN/email or password.',
        remainingAttempts: updatedRate.remainingAttempts,
      });
    }

    const canonicalUsn = String(studentAuth.usn).toUpperCase();
    const deviceId = normalizeDeviceId(req.body?.deviceId);
    const deviceModel = clampString(req.body?.deviceModel, 100, 'Unknown Device');

    // Enforce Single-Device Binding Policy on the server!
    const deviceCheck = await executeMutation((db) => {
      const bound = getBoundDeviceInfo(db, canonicalUsn);
      if (bound.activeDeviceId) {
        // Bound to a device already — reject if missing or different deviceId
        if (!deviceId || deviceId !== bound.activeDeviceId) {
          appendAuditLog(db, {
            actor: canonicalUsn,
            role: 'Student',
            action: 'STUDENT_LOGIN_BLOCKED_OTHER_DEVICE',
            targetType: 'student',
            targetId: canonicalUsn,
            outcome: 'DENIED',
            ip,
            details: `Bound to ${bound.deviceModel || 'primary device'} (${bound.activeDeviceId.slice(0, 12)}...). Attempt from ${deviceModel} (${deviceId ? deviceId.slice(0, 12) : 'missing'}).`,
          });
          return {
            status: 403,
            forceWrite: true,
            body: {
              error: `Single-device policy: this account is already logged in on "${bound.deviceModel || 'another device'}". Ask Admin (AO or Warden) to approve a device change.`,
              code: 'DEVICE_LOCKED',
              boundDeviceModel: bound.deviceModel || 'Primary Device',
              canRequestReset: true,
            },
          };
        }
        // Same device — keep model name fresh if provided
        if (deviceModel && deviceModel !== bound.deviceModel && deviceModel !== 'Unknown Device') {
          setBoundDeviceInfo(db, canonicalUsn, bound.activeDeviceId, deviceModel);
        }
      } else if (deviceId) {
        // First login (or post-admin reset) — bind this device!
        setBoundDeviceInfo(db, canonicalUsn, deviceId, deviceModel);
        appendAuditLog(db, {
          actor: canonicalUsn,
          role: 'Student',
          action: 'STUDENT_DEVICE_BOUND',
          targetType: 'student',
          targetId: canonicalUsn,
          outcome: 'SUCCESS',
          ip,
          details: `Bound primary device: ${deviceModel} (${deviceId.slice(0, 12)}...)`,
        });
      }

      const p = enrichProfileWithDevice(db, getOrCreateStudentProfile(db, canonicalUsn));
      clearLoginAttempts(rateKey);
      appendAuditLog(db, {
        actor: canonicalUsn,
        role: 'Student',
        action: 'STUDENT_LOGIN_SUCCESS',
        outcome: 'SUCCESS',
        ip,
      });
      return { status: 200, profile: p, activeDeviceId: deviceId || bound.activeDeviceId };
    });

    if (deviceCheck.status !== 200) {
      return res.status(deviceCheck.status).json(deviceCheck.body);
    }

    const { token, expiresAt } = signToken({
      ...studentAuth,
      usn: canonicalUsn,
      role: 'Student',
      deviceId: deviceCheck.activeDeviceId || undefined,
    });

    res.json({
      token,
      expiresAt,
      user: {
        role: 'Student',
        usn: canonicalUsn,
        name: deviceCheck.profile?.name || studentAuth.name,
        email: studentAuth.email,
      },
      profile: deviceCheck.profile,
    });
  })
);

app.post(
  '/api/auth/student/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const usn = clampString(req.body?.usn, 20).toUpperCase();
    const name = clampString(req.body?.name, 100);
    const email = clampString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const branch = clampString(req.body?.branch, 100, 'Computer Science & Engineering');
    const hostelBlock = clampString(req.body?.hostelBlock, 80, '');
    const roomNumber = clampString(req.body?.roomNumber, 20, '');
    const contactNumber = clampString(req.body?.contactNumber, 24, '');
    const guardianContact = clampString(req.body?.guardianContact, 24, '');

    if (!isValidUsn(usn)) {
      return res.status(400).json({ error: 'Valid USN (6-20 alphanumeric characters) is required.' });
    }
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid institutional email address is required.' });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        error: 'Password must be 8-128 characters long and contain both letters and numbers.',
      });
    }
    if (contactNumber && !isValidPhone(contactNumber)) {
      return res.status(400).json({ error: 'Invalid contact phone number.' });
    }
    if (guardianContact && !isValidPhone(guardianContact)) {
      return res.status(400).json({ error: 'Invalid guardian phone number.' });
    }

    // Check duplicate USN or email in memory, persisted db.studentAuth, & PG
    if (STUDENT_USERS.has(usn)) {
      return res.status(409).json({ error: 'An account for this USN already exists. Please sign in.' });
    }
    for (const existing of STUDENT_USERS.values()) {
      if (existing.email === email) {
        return res.status(409).json({ error: 'This email address is already registered.' });
      }
    }
    const existingDb = await readDbAsync();
    const dbAuthStore =
      existingDb && existingDb.studentAuth && typeof existingDb.studentAuth === 'object'
        ? existingDb.studentAuth
        : {};
    if (dbAuthStore[usn]) {
      return res.status(409).json({ error: 'An account for this USN already exists. Please sign in.' });
    }
    for (const existing of Object.values(dbAuthStore)) {
      if (existing && String(existing.email || '').toLowerCase() === email) {
        return res.status(409).json({ error: 'This email address is already registered.' });
      }
    }
    if (USE_POSTGRES) {
      const existingPg = (await getStudentAuthPg(usn)) || (await getStudentAuthByEmailPg(email));
      if (existingPg) {
        return res.status(409).json({ error: 'An account for this USN or email already exists. Please sign in.' });
      }
    }

    const regDeviceId = normalizeDeviceId(req.body?.deviceId);
    const regDeviceModel = clampString(req.body?.deviceModel, 100, 'Mobile App');
    const passwordHash = hashPassword(password);
    const studentAuth = {
      usn,
      email,
      name,
      role: 'Student',
      passwordHash,
      activeDeviceId: regDeviceId,
      deviceModel: regDeviceId ? regDeviceModel : '',
    };

    if (USE_POSTGRES) {
      try {
        await upsertStudentAuthPg(studentAuth);
      } catch (err) {
        if (err && err.code === '23505') {
          return res.status(409).json({ error: 'USN or email is already registered.' });
        }
        throw err;
      }
    }
    STUDENT_USERS.set(usn, studentAuth);

    const profile = await executeMutation((db) => {
      if (!db.studentAuth || typeof db.studentAuth !== 'object' || Array.isArray(db.studentAuth)) {
        db.studentAuth = {};
      }
      db.studentAuth[usn] = studentAuth;

      if (!db.profiles || typeof db.profiles !== 'object' || Array.isArray(db.profiles)) {
        db.profiles = {};
      }
      const newProfile = {
        usn,
        name,
        branch,
        mail: email,
        contactNumber,
        guardianContact,
        hostelBlock,
        roomNumber,
        currentSemester: 1,
        academicYear: '2026-2027',
        leavesCount: 0,
        isOutingBlocked: false,
        outingBlockReason: null,
        activeDeviceId: regDeviceId,
        deviceModel: regDeviceId ? regDeviceModel : '',
      };
      db.profiles[usn] = newProfile;

      if (!Array.isArray(db.students)) db.students = [];
      if (!db.students.some((s) => String(s.usn).toUpperCase() === usn)) {
        db.students.push({
          usn,
          name,
          roomNumber,
          hostelBlock,
          branch,
          year: '1st Year',
          guardianContact,
          deviceModel: regDeviceId ? regDeviceModel : '',
          activeDeviceId: regDeviceId,
          isInsideCampus: true,
        });
      }

      appendAuditLog(db, {
        actor: usn,
        role: 'Student',
        action: 'STUDENT_REGISTERED',
        targetType: 'student',
        targetId: usn,
        outcome: 'SUCCESS',
        ip,
        details: regDeviceId ? `Bound device: ${regDeviceModel}` : 'No device ID provided on registration',
      });
      return newProfile;
    });

    const { token, expiresAt } = signToken({
      ...studentAuth,
      deviceId: regDeviceId || undefined,
    });
    res.status(201).json({
      token,
      expiresAt,
      user: { role: 'Student', usn, name, email },
      profile,
    });
  })
);

app.post(
  '/api/auth/student/change-password',
  requireAuth,
  requireRole('Student'),
  authLimiter,
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        error: 'New password must be 8-128 characters long and contain both letters and numbers.',
      });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const usn = req.user.usn;
    const studentAuth = await findStudentAuth(usn);
    if (!studentAuth || !verifyPassword(currentPassword, studentAuth.passwordHash)) {
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: usn,
          role: 'Student',
          action: 'STUDENT_PASSWORD_CHANGE_FAILED',
          outcome: 'DENIED',
          ip,
        });
      });
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const newHash = hashPassword(newPassword);
    const updatedAuth = { ...studentAuth, usn, role: 'Student', passwordHash: newHash };
    if (USE_POSTGRES) {
      await upsertStudentAuthPg(updatedAuth);
    }
    STUDENT_USERS.set(usn, updatedAuth);

    await executeMutation((db) => {
      if (!db.studentAuth || typeof db.studentAuth !== 'object' || Array.isArray(db.studentAuth)) {
        db.studentAuth = {};
      }
      db.studentAuth[usn] = updatedAuth;
      appendAuditLog(db, {
        actor: usn,
        role: 'Student',
        action: 'STUDENT_PASSWORD_CHANGED',
        targetType: 'student',
        targetId: usn,
        outcome: 'SUCCESS',
        ip,
      });
    });

    res.json({ success: true, message: 'Password updated successfully.' });
  })
);

// Students are NOT permitted to self-delete their accounts (prevents bypassing curfew/device locks).
// Account removal is strictly managed by the Administrative Officer (AO).
app.delete(
  '/api/auth/student/account',
  requireAuth,
  asyncHandler(async (req, res) => {
    await executeMutation((db) => {
      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'STUDENT_SELF_DELETE_BLOCKED',
        targetType: 'student',
        targetId: req.user.usn || req.user.sub,
        outcome: 'DENIED',
        ip: getClientIp(req),
      });
    });
    return res.status(403).json({
      error: 'Students cannot delete their own accounts. Please contact the Administrative Officer (AO) desk for account closure.',
    });
  })
);

// AO-only permanent account deletion & PII anonymization
app.delete(
  '/api/admin/students/:usn',
  requireAuth,
  requireRole('AO'),
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const usn = clampString(req.params.usn, 20).toUpperCase();
    if (!isValidUsn(usn)) {
      return res.status(400).json({ error: 'Valid student USN is required.' });
    }

    if (USE_POSTGRES) {
      await deleteStudentAuthPg(usn);
    }
    STUDENT_USERS.delete(usn);

    await executeMutation((db) => {
      if (db.studentAuth && db.studentAuth[usn]) {
        delete db.studentAuth[usn];
      }
      if (db.profiles && db.profiles[usn]) {
        delete db.profiles[usn];
      }
      if (db.profile && String(db.profile.usn).toUpperCase() === usn) {
        db.profile = { ...db.profile, name: 'Deleted Account', mail: '', contactNumber: '', guardianContact: '', avatarUri: null };
      }
      if (Array.isArray(db.students)) {
        db.students = db.students.filter((s) => String(s.usn).toUpperCase() !== usn);
      }
      if (Array.isArray(db.notifications)) {
        db.notifications = db.notifications.filter((n) => String(n.usn || '').toUpperCase() !== usn);
      }
      if (Array.isArray(db.deviceResetRequests)) {
        db.deviceResetRequests = db.deviceResetRequests.filter((r) => String(r.usn || '').toUpperCase() !== usn);
      }
      for (const collection of [db.outings, db.leaves, db.gateLogs, db.aoPetitions, db.vehicleBookings, db.messRatings]) {
        if (!Array.isArray(collection)) continue;
        collection.forEach((rec) => {
          if (String(rec.usn || '').toUpperCase() === usn) {
            rec.studentName = 'Deleted Student';
            if ('contactNumber' in rec) rec.contactNumber = '';
            if ('emergencyContact' in rec) rec.emergencyContact = '';
          }
        });
      }

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'ADMIN_STUDENT_ACCOUNT_DELETED',
        targetType: 'student',
        targetId: usn,
        outcome: 'SUCCESS',
        ip,
        details: 'Student auth removed and personal contact data anonymized by AO.',
      });
    });

    res.json({ success: true, message: `Account ${usn} has been permanently deleted.` });
  })
);

// =========================================================
// SINGLE-DEVICE RESET REQUESTS (Student -> Admin Approval)
// =========================================================
app.post(
  '/api/auth/student/request-device-reset',
  authLimiter,
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const requestedDeviceId = normalizeDeviceId(req.body?.deviceId);
    const requestedDeviceModel = clampString(req.body?.deviceModel, 100, 'New Device');
    const reason = clampString(req.body?.reason, 400, 'Student requested device change');

    let canonicalUsn = null;
    let studentName = '';

    // Allow EITHER authenticated Student Bearer token OR valid USN/email + password (for blocked new device)
    const bearer = extractBearerToken(req);
    const tokenPayload = bearer ? verifyToken(bearer) : null;
    if (tokenPayload && tokenPayload.role === 'Student' && !(await isTokenRevokedAsync(tokenPayload))) {
      canonicalUsn = tokenPayload.usn;
      studentName = tokenPayload.name || canonicalUsn;
    } else {
      const rawIdentifier = clampString(
        req.body?.usn || req.body?.identifier || req.body?.email,
        160
      );
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!rawIdentifier || !password) {
        return res.status(400).json({ error: 'USN/email and password are required to submit a device reset request.' });
      }
      const studentAuth = await findStudentAuth(rawIdentifier);
      if (!studentAuth || !verifyPassword(password, studentAuth.passwordHash)) {
        return res.status(401).json({ error: 'Invalid credentials. Device reset request denied.' });
      }
      canonicalUsn = String(studentAuth.usn).toUpperCase();
      studentName = studentAuth.name || canonicalUsn;
    }

    const result = await executeMutation((db) => {
      if (!Array.isArray(db.deviceResetRequests)) db.deviceResetRequests = [];
      const bound = getBoundDeviceInfo(db, canonicalUsn);
      const existingPending = db.deviceResetRequests.find(
        (r) => String(r.usn).toUpperCase() === canonicalUsn && r.status === 'Pending'
      );

      if (existingPending) {
        existingPending.reason = reason;
        existingPending.requestedDeviceId = requestedDeviceId || existingPending.requestedDeviceId;
        existingPending.requestedDeviceModel = requestedDeviceModel || existingPending.requestedDeviceModel;
        existingPending.requestedAt = new Date().toISOString();
        return { request: existingPending, updated: true };
      }

      const record = {
        id: generateRecordId('DRESET'),
        usn: canonicalUsn,
        studentName: bound.profileRec?.name || studentName,
        roomNumber: bound.profileRec?.roomNumber || bound.studentRec?.roomNumber || '',
        currentDeviceId: bound.activeDeviceId || '',
        currentDeviceModel: bound.deviceModel || 'Unknown Device',
        requestedDeviceId,
        requestedDeviceModel,
        reason,
        status: 'Pending',
        requestedAt: new Date().toISOString(),
      };
      db.deviceResetRequests.unshift(record);

      appendAuditLog(db, {
        actor: canonicalUsn,
        role: 'Student',
        action: 'DEVICE_RESET_REQUESTED',
        targetType: 'deviceReset',
        targetId: record.id,
        outcome: 'SUCCESS',
        ip,
        details: `Requested switch from ${record.currentDeviceModel} to ${record.requestedDeviceModel}`,
      });
      return { request: record, updated: false };
    });

    res.status(result.updated ? 200 : 201).json({
      success: true,
      request: result.request,
      message: result.updated
        ? 'Your pending device reset request has been updated. Please wait for Admin (AO/Warden) approval.'
        : 'Device reset request sent to Admin (AO/Warden). Once approved, you can sign in on your new device.',
    });
  })
);

app.get(
  '/api/admin/device-resets',
  requireAuth,
  requireRole('AO', 'Warden'),
  asyncHandler(async (req, res) => {
    const db = await readDbAsync();
    res.json(db.deviceResetRequests || []);
  })
);

app.put(
  '/api/admin/device-resets/:id/approve',
  requireAuth,
  requireRole('AO', 'Warden'),
  asyncHandler(async (req, res) => {
    const remarks = clampString(req.body?.remarks, 300, 'Approved by Admin. You may now sign in on your new device.');
    const result = await executeMutation((db) => {
      if (!Array.isArray(db.deviceResetRequests)) db.deviceResetRequests = [];
      const rec = db.deviceResetRequests.find((r) => r.id === req.params.id);
      if (!rec) return { status: 404, body: { error: 'Device reset request not found.' } };
      if (rec.status !== 'Pending') {
        return { status: 409, body: { error: `Request already processed (${rec.status}).` } };
      }

      // Clear old binding so the student's new phone binds automatically on next sign-in (and kicks out old device!)
      setBoundDeviceInfo(db, rec.usn, '', '');

      rec.status = 'Approved';
      rec.reviewedBy = `${req.user.name} (${req.user.role})`;
      rec.reviewedAt = new Date().toISOString();
      rec.adminRemarks = remarks;

      if (!Array.isArray(db.notifications)) db.notifications = [];
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: rec.usn,
        title: 'Device Change Approved',
        message: `${req.user.role} approved your device reset request. You can now sign in on your new device.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'DEVICE_RESET_APPROVED',
        targetType: 'student',
        targetId: rec.usn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `Previous device unbound for ${rec.usn}`,
      });

      return { status: 200, body: { success: true, request: rec } };
    });

    res.status(result.status).json(result.body);
  })
);

app.put(
  '/api/admin/device-resets/:id/reject',
  requireAuth,
  requireRole('AO', 'Warden'),
  asyncHandler(async (req, res) => {
    const remarks = clampString(req.body?.remarks, 300, 'Device change request declined by Admin.');
    const result = await executeMutation((db) => {
      if (!Array.isArray(db.deviceResetRequests)) db.deviceResetRequests = [];
      const rec = db.deviceResetRequests.find((r) => r.id === req.params.id);
      if (!rec) return { status: 404, body: { error: 'Device reset request not found.' } };
      if (rec.status !== 'Pending') {
        return { status: 409, body: { error: `Request already processed (${rec.status}).` } };
      }

      rec.status = 'Rejected';
      rec.reviewedBy = `${req.user.name} (${req.user.role})`;
      rec.reviewedAt = new Date().toISOString();
      rec.adminRemarks = remarks;

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'DEVICE_RESET_REJECTED',
        targetType: 'student',
        targetId: rec.usn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: remarks,
      });

      return { status: 200, body: { success: true, request: rec } };
    });

    res.status(result.status).json(result.body);
  })
);

// Direct one-click admin reset even without a pending request
app.post(
  '/api/admin/students/:usn/reset-device',
  requireAuth,
  requireRole('AO', 'Warden'),
  asyncHandler(async (req, res) => {
    const cleanUsn = clampString(req.params.usn, 20).toUpperCase();
    if (!isValidUsn(cleanUsn)) return res.status(400).json({ error: 'Valid USN is required.' });

    const result = await executeMutation((db) => {
      const bound = getBoundDeviceInfo(db, cleanUsn);
      if (!bound.profileRec && !bound.studentRec && !bound.authRec) {
        return { status: 404, body: { error: 'Student not found.' } };
      }
      setBoundDeviceInfo(db, cleanUsn, '', '');
      if (Array.isArray(db.deviceResetRequests)) {
        db.deviceResetRequests.forEach((r) => {
          if (String(r.usn).toUpperCase() === cleanUsn && r.status === 'Pending') {
            r.status = 'Approved';
            r.reviewedBy = `${req.user.name} (${req.user.role})`;
            r.reviewedAt = new Date().toISOString();
            r.adminRemarks = 'Reset directly by Admin.';
          }
        });
      }
      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'ADMIN_DEVICE_RESET_DIRECT',
        targetType: 'student',
        targetId: cleanUsn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });
      return { status: 200, body: { success: true, message: `Device binding cleared for ${cleanUsn}.` } };
    });

    res.status(result.status).json(result.body);
  })
);

app.get(
  '/api/auth/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role === 'Student') {
      const db = await readDbAsync();
      const bound = getBoundDeviceInfo(db, req.user.usn);
      // If admin reset device binding OR account moved to another device, kick out old session!
      if (req.user.deviceId && req.user.deviceId !== bound.activeDeviceId) {
        return res.status(401).json({
          error: 'This device is no longer authorized for this account (device binding was reset by Admin). Please sign in again.',
          code: 'DEVICE_REVOKED',
        });
      }
      const student = await findStudentAuth(req.user.usn);
      return res.json({
        role: 'Student',
        usn: req.user.usn,
        name: student?.name || req.user.name,
        email: student?.email || req.user.email,
        activeDeviceId: bound.activeDeviceId || undefined,
        deviceModel: bound.deviceModel || undefined,
        expiresAt: new Date(req.user.exp).toISOString(),
      });
    }
    const user = ADMIN_USERS[req.user.role];
    if (!user) return res.status(401).json({ error: 'Invalid session role.' });
    res.json({
      role: user.role,
      roleName: user.roleName,
      adminName: user.adminName,
      department: user.department,
      email: user.email,
      expiresAt: new Date(req.user.exp).toISOString(),
    });
  })
);

app.post(
  '/api/auth/logout',
  asyncHandler(async (req, res) => {
    const token = extractBearerToken(req);
    const payload = token ? verifyToken(token) : null;
    if (payload && !(await isTokenRevokedAsync(payload))) {
      revokeToken(payload);
      await executeMutation((db) => {
        appendAuditLog(db, {
          actor: payload.sub,
          role: payload.role,
          action: 'LOGOUT',
          outcome: 'SUCCESS',
          ip: getClientIp(req),
        });
      });
    }
    res.json({ success: true });
  })
);

// Admin Audit Log & Integrity Endpoints (Strictly AO only)
app.get('/api/admin/audit-logs', requireAuth, requireRole('AO'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
  res.json((db.auditLogs || []).slice(0, limit));
}));

app.get('/api/admin/integrity', requireAuth, requireRole('AO'), asyncHandler(async (req, res) => {
  res.json(await getIntegrityStatusAsync());
}));

// =========================================================
// 3. USER PROFILE (Authenticated & Scoped to Token USN)
// =========================================================
// Guard is intentionally blocked from viewing full student profiles/academics
app.get('/api/profile', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  if (!targetUsn) {
    return res.status(400).json({ error: 'Provide a valid ?usn= parameter.' });
  }
  const profile = getOrCreateStudentProfile(db, targetUsn);
  if (!profile) {
    return res.status(404).json({ error: 'Student profile not found.' });
  }
  res.json(enrichProfileWithDevice(db, profile));
}));

app.put(
  '/api/profile',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    // STRICT allowlist — students can NEVER modify usn, role, leavesCount, isOutingBlocked, outingBlockReason, or activeDeviceId
    const updates = pickAllowed(req.body, [
      'name',
      'branch',
      'mail',
      'contactNumber',
      'guardianContact',
      'hostelBlock',
      'roomNumber',
      'avatarUri',
    ]);

    if (updates.mail !== undefined && !isValidEmail(updates.mail)) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }
    if (updates.contactNumber !== undefined && !isValidPhone(updates.contactNumber)) {
      return res.status(400).json({ error: 'Invalid contact phone number.' });
    }
    if (updates.guardianContact !== undefined && !isValidPhone(updates.guardianContact)) {
      return res.status(400).json({ error: 'Invalid guardian phone number.' });
    }
    if (updates.avatarUri !== undefined && updates.avatarUri !== null && !isSafeUri(updates.avatarUri)) {
      return res.status(400).json({ error: 'Unsafe or oversized avatar URI.' });
    }

    if (updates.name !== undefined) updates.name = clampString(updates.name, 100);
    if (updates.branch !== undefined) updates.branch = clampString(updates.branch, 100);
    if (updates.hostelBlock !== undefined) updates.hostelBlock = clampString(updates.hostelBlock, 80);
    if (updates.roomNumber !== undefined) updates.roomNumber = clampString(updates.roomNumber, 20);

    const result = await executeMutation((db) => {
      const profile = getOrCreateStudentProfile(db, req.user.usn);
      if (!profile) return { status: 404, body: { error: 'Student profile not found.' } };

      const updated = { ...profile, ...updates };
      db.profiles[req.user.usn] = updated;
      if (db.profile && String(db.profile.usn).toUpperCase() === req.user.usn) {
        db.profile = updated;
      }

      appendAuditLog(db, {
        actor: req.user.usn,
        role: 'Student',
        action: 'PROFILE_UPDATED',
        targetType: 'profile',
        targetId: req.user.usn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `Fields updated: ${Object.keys(updates).join(', ') || 'none'}`,
      });
      return { status: 200, body: updated };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 4. OUTINGS (Token-Scoped + Server Holidays + Gate Staff Auth)
// =========================================================
app.get('/api/outings', requireAuth, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  if (req.user.role === 'Student') {
    return res.json((db.outings || []).filter((o) => String(o.usn).toUpperCase() === targetUsn));
  }
  const filtered = targetUsn
    ? (db.outings || []).filter((o) => String(o.usn).toUpperCase() === targetUsn)
    : db.outings || [];
  res.json(filtered);
}));

app.get('/api/outings/active', requireAuth, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  if (!targetUsn) {
    return res.status(400).json({ error: 'Provide a valid ?usn= parameter.' });
  }
  const active =
    (db.outings || []).find(
      (o) =>
        String(o.usn).toUpperCase() === targetUsn &&
        (o.status === 'Outpass Generated' || o.status === 'Exited Gate')
    ) || null;
  res.json(active);
}));

app.post(
  '/api/outings',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    const outDate = isValidDateString(req.body?.outDate)
      ? req.body.outDate
      : new Date().toISOString().split('T')[0];

    // Server decides holiday status — never trust client!
    const holidayMatch = findGovtHoliday(outDate, outDate);
    const isGovtHolidayOuting = Boolean(holidayMatch);

    const result = await executeMutation((db) => {
      const profile = getOrCreateStudentProfile(db, req.user.usn);
      if (!profile) {
        return { status: 404, body: { error: 'Student profile not found.' } };
      }
      if (profile.isOutingBlocked) {
        return {
          status: 403,
          body: {
            error: `Outing privileges suspended: ${profile.outingBlockReason || 'Curfew violation'}`,
          },
        };
      }

      const outingId = generateRecordId('OUT');
      const regId = `REG-OUT-${req.user.usn}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const outpassToken = generateSecureToken('OP', 6);

      const newOuting = {
        id: outingId,
        registrationId: regId,
        barcode: `*${regId}*`,
        usn: req.user.usn,
        studentName: profile.name,
        roomNumber: profile.roomNumber,
        hostelBlock: profile.hostelBlock,
        outingType: isGovtHolidayOuting
          ? 'Govt Holiday Outing'
          : clampString(req.body?.outingType, 60, 'Regular Outing'),
        outDate,
        outTime: clampString(req.body?.outTime, 20, '09:00 AM'),
        expectedInTime: isGovtHolidayOuting
          ? '02:00 PM'
          : clampString(req.body?.expectedInTime, 20, '04:00 PM'),
        destination: clampString(req.body?.destination, 160, 'Local City Center'),
        purpose: clampString(req.body?.purpose, 400, 'General outing'),
        contactNumber: isValidPhone(req.body?.contactNumber)
          ? req.body.contactNumber
          : profile.contactNumber,
        emergencyContact: isValidPhone(req.body?.emergencyContact)
          ? req.body.emergencyContact
          : profile.guardianContact,
        appliedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'Outpass Generated',
        outpassToken,
        qrCodeValue: `AIETNEST-${outpassToken}-${req.user.usn}`,
        isGovtHolidayOuting,
        movementHistory: [],
      };

      db.outings.unshift(newOuting);
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: req.user.usn,
        title: 'Outpass Approved & Generated',
        message: `Your ${isGovtHolidayOuting ? 'Holiday' : 'Hostel'} Outpass #${newOuting.outpassToken} is ready for gate scan. Return by ${newOuting.expectedInTime}.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.usn,
        role: 'Student',
        action: 'OUTING_CREATED',
        targetType: 'outing',
        targetId: outingId,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 201, body: newOuting };
    });

    res.status(result.status).json(result.body);
  })
);

// Outing Gate Exit Scan (Strictly Gate Staff: Warden / AO)
app.put(
  '/api/outings/:id/exit',
  gateStaff,
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const outing = (db.outings || []).find((o) => o.id === req.params.id);
      if (!outing) return { status: 404, body: { error: 'Outing not found' } };
      if (outing.status !== 'Outpass Generated') {
        return {
          status: 409,
          body: { error: `Invalid state transition: Outing is already "${outing.status}".` },
        };
      }

      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      outing.status = 'Exited Gate';
      outing.checkOutTime = nowTime;
      outing.checkOutTimestamp = Date.now();
      outing.checkOutGate = clampString(req.body?.gate, 80, 'Campus Main Gate 1');
      outing.checkOutGuard = req.user.name;

      if (!Array.isArray(outing.movementHistory)) outing.movementHistory = [];
      outing.movementHistory.push({
        id: generateRecordId('EVT-OUT'),
        action: 'Check Out',
        timestamp: `Today ${nowTime}`,
        checkOutTimestamp: outing.checkOutTimestamp,
        gate: outing.checkOutGate,
        guardName: outing.checkOutGuard,
        remarks: 'Outpass barcode verified. Student exited campus.',
        barcode: outing.barcode,
        usn: outing.usn,
      });

      if (!Array.isArray(db.gateLogs)) db.gateLogs = [];
      db.gateLogs.unshift({
        id: generateRecordId('GLOG'),
        registrationId: outing.registrationId || `REG-${outing.id}`,
        barcode: outing.barcode || `*REG-${outing.id}*`,
        usn: outing.usn,
        studentName: outing.studentName,
        roomNumber: outing.roomNumber,
        type: 'Outing',
        destination: outing.destination,
        action: 'Check Out',
        timestamp: `${new Date().toISOString().split('T')[0]} ${nowTime}`,
        station: outing.checkOutGate,
        guardName: outing.checkOutGuard,
        remarks: 'Outpass barcode verified at gate. Student exited campus.',
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'OUTING_CHECK_OUT',
        targetType: 'outing',
        targetId: outing.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: outing };
    });

    res.status(result.status).json(result.body);
  })
);

// Outing Gate Return Scan (Strictly Gate Staff: Warden / AO)
app.put(
  '/api/outings/:id/return',
  gateStaff,
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const outing = (db.outings || []).find((o) => o.id === req.params.id);
      if (!outing) return { status: 404, body: { error: 'Outing not found' } };
      if (outing.status !== 'Exited Gate') {
        return {
          status: 409,
          body: { error: `Invalid state transition: Outing is currently "${outing.status}".` },
        };
      }

      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      outing.status = 'Returned & Closed';
      outing.checkInTime = nowTime;
      outing.checkInGate = clampString(req.body?.gate, 80, 'Campus Main Gate 1');
      outing.checkInGuard = req.user.name;

      if (!Array.isArray(outing.movementHistory)) outing.movementHistory = [];
      outing.movementHistory.push({
        id: generateRecordId('EVT-OUT'),
        action: 'Check In',
        timestamp: `Today ${nowTime}`,
        gate: outing.checkInGate,
        guardName: outing.checkInGuard,
        remarks: 'Return barcode scanned. Hosteller checked in safely.',
        barcode: outing.barcode,
        usn: outing.usn,
      });

      if (!Array.isArray(db.gateLogs)) db.gateLogs = [];
      db.gateLogs.unshift({
        id: generateRecordId('GLOG'),
        registrationId: outing.registrationId || `REG-${outing.id}`,
        barcode: outing.barcode || `*REG-${outing.id}*`,
        usn: outing.usn,
        studentName: outing.studentName,
        roomNumber: outing.roomNumber,
        type: 'Outing',
        destination: outing.destination,
        action: 'Check In',
        timestamp: `${new Date().toISOString().split('T')[0]} ${nowTime}`,
        station: outing.checkInGate,
        guardName: outing.checkInGuard,
        remarks: 'Return barcode scanned. Hosteller checked in safely before curfew.',
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'OUTING_CHECK_IN',
        targetType: 'outing',
        targetId: outing.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: outing };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 5. LEAVES & HOMEPASSES (Server Holiday Check & Date Math!)
// =========================================================
app.get('/api/leaves', requireAuth, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  if (req.user.role === 'Student') {
    return res.json((db.leaves || []).filter((l) => String(l.usn).toUpperCase() === targetUsn));
  }
  const filtered = targetUsn
    ? (db.leaves || []).filter((l) => String(l.usn).toUpperCase() === targetUsn)
    : db.leaves || [];
  res.json(filtered);
}));

app.post(
  '/api/leaves',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    const startDate = req.body?.startDate;
    const endDate = req.body?.endDate;
    if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
      return res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
    }
    if (endDate < startDate) {
      return res.status(400).json({ error: 'endDate cannot be earlier than startDate.' });
    }
    if (req.body?.medicalDocumentUri && !isSafeUri(req.body.medicalDocumentUri)) {
      return res.status(400).json({ error: 'Invalid or unsafe medical document URI.' });
    }

    // FIX #3: Calculate leave length strictly from dates on the server (never trust client totalDays!)
    const totalDaysRaw = calculateLeaveDaysFromDates(startDate, endDate);
    if (!Number.isFinite(totalDaysRaw) || totalDaysRaw < 1 || totalDaysRaw > 120) {
      return res.status(400).json({ error: 'Leave duration must be between 1 and 120 days.' });
    }

    const startSession = req.body?.startSession === 'Evening' ? 'Evening' : 'Morning';
    const returnSession = req.body?.returnSession === 'Evening' ? 'Evening' : 'Morning';

    // FIX #2: Decide govt holiday strictly on the server (never trust client isGovtHoliday!)
    const holidayMatch = findGovtHoliday(startDate, endDate);
    const isGovtHoliday = Boolean(holidayMatch);
    const holidayName = holidayMatch ? holidayMatch.name : '';
    const chargedDays = calculateChargedDaysServer(totalDaysRaw, startSession, returnSession, isGovtHoliday);

    const ALLOWED_LEAVE_TYPES = [
      'Home Visit',
      'Medical',
      'Academic / Hackathon',
      'Personal / Emergency',
    ];
    const leaveType = ALLOWED_LEAVE_TYPES.includes(req.body?.leaveType)
      ? req.body.leaveType
      : 'Home Visit';

    const result = await executeMutation((db) => {
      const profile = getOrCreateStudentProfile(db, req.user.usn);
      if (!profile) {
        return { status: 404, body: { error: 'Student profile not found.' } };
      }

      const isAutoApproved = isGovtHoliday;
      const status = isAutoApproved ? 'Approved' : 'Pending';
      const leaveId = generateRecordId('LV');
      const regId = `REG-LV-${req.user.usn}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const gateToken = isAutoApproved ? generateSecureToken('TK-HP', 6) : undefined;

      const newLeave = {
        id: leaveId,
        registrationId: regId,
        barcode: `*${regId}*`,
        usn: req.user.usn,
        studentName: profile.name,
        roomNumber: profile.roomNumber,
        leaveType,
        startDate,
        endDate,
        startSession,
        returnSession,
        totalDays: totalDaysRaw,
        reason: clampString(req.body?.reason, 500, 'Visiting home'),
        destination: clampString(req.body?.destination, 160, 'Home'),
        appliedDate: new Date().toISOString().split('T')[0],
        status,
        gateToken,
        tokenGeneratedAt: isAutoApproved ? new Date().toISOString() : undefined,
        isGovtHoliday,
        holidayName,
        chargedDays,
        isAutoApproved,
        isEmergency: false,
        medicalDocumentUri: req.body?.medicalDocumentUri || undefined,
        medicalDocumentName: clampString(req.body?.medicalDocumentName, 120) || undefined,
        movementHistory: [],
      };

      db.leaves.unshift(newLeave);
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: req.user.usn,
        title: isGovtHoliday ? 'Holiday Homepass Approved' : 'Leave Application Submitted',
        message: isGovtHoliday
          ? `Your Holiday Homepass (${holidayName}) has been auto-sanctioned with 0 quota days used.`
          : `Your ${totalDaysRaw}-day leave request (${startDate} to ${endDate}) has been forwarded for approval.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.usn,
        role: 'Student',
        action: 'LEAVE_APPLIED',
        targetType: 'leave',
        targetId: leaveId,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `${totalDaysRaw}d (govtHoliday=${isGovtHoliday})`,
      });

      return { status: 201, body: newLeave };
    });

    res.status(result.status).json(result.body);
  })
);

// Leave Gate Return Scan (Strictly Gate Staff + Only Approved Leaves!)
app.put(
  '/api/leaves/:id/return',
  gateStaff,
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const leave = (db.leaves || []).find((l) => l.id === req.params.id);
      if (!leave) return { status: 404, body: { error: 'Leave not found' } };
      if (leave.status !== 'Approved') {
        return {
          status: 409,
          body: { error: `Cannot mark return: leave status is "${leave.status}" (must be Approved).` },
        };
      }
      if (leave.checkInTime) {
        return { status: 409, body: { error: 'Leave has already been checked in and closed.' } };
      }

      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      leave.checkInTime = `${nowTime} (${new Date().toISOString().split('T')[0]})`;
      leave.checkInGate = clampString(req.body?.gate, 80, 'Campus Main Gate 2');
      leave.checkInGuard = req.user.name;

      if (!Array.isArray(leave.movementHistory)) leave.movementHistory = [];
      leave.movementHistory.push({
        id: generateRecordId('EVT-LV'),
        action: 'Check In',
        timestamp: `${new Date().toISOString().split('T')[0]} ${nowTime}`,
        gate: leave.checkInGate,
        guardName: leave.checkInGuard,
        remarks: 'Student checked in from leave. Outpass closed.',
        barcode: leave.barcode,
        usn: leave.usn,
      });

      if (!Array.isArray(db.gateLogs)) db.gateLogs = [];
      db.gateLogs.unshift({
        id: generateRecordId('GLOG'),
        registrationId: leave.registrationId || `REG-${leave.id}`,
        barcode: leave.barcode || `*REG-${leave.id}*`,
        usn: leave.usn,
        studentName: leave.studentName,
        roomNumber: leave.roomNumber,
        type: 'Leave',
        destination: leave.destination || 'Home',
        action: 'Check In',
        timestamp: `${new Date().toISOString().split('T')[0]} ${nowTime}`,
        station: leave.checkInGate,
        guardName: leave.checkInGuard,
        remarks: 'Student checked in from approved leave.',
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'LEAVE_CHECK_IN',
        targetType: 'leave',
        targetId: leave.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: leave };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 6. NOTIFICATIONS (Authenticated & Scoped)
// =========================================================
app.get('/api/notifications', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  if (req.user.role === 'Student') {
    return res.json(
      (db.notifications || []).filter((n) => String(n.usn || '').toUpperCase() === targetUsn)
    );
  }
  res.json(
    targetUsn
      ? (db.notifications || []).filter((n) => String(n.usn || '').toUpperCase() === targetUsn)
      : db.notifications || []
  );
}));

app.put(
  '/api/notifications/mark-read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const targetUsn = resolveScopedUsn(req, req.query.usn);
    await executeMutation((db) => {
      if (!Array.isArray(db.notifications)) db.notifications = [];
      db.notifications.forEach((n) => {
        if (!targetUsn || String(n.usn || '').toUpperCase() === targetUsn) {
          n.read = true;
        }
      });
    });
    res.json({ success: true });
  })
);

// =========================================================
// 7. GRIEVANCES (Authenticated & Scoped)
// =========================================================
app.get('/api/grievances', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  if (req.user.role === 'Student') {
    return res.json(
      (db.grievances || []).filter((g) => String(g.usn || '').toUpperCase() === req.user.usn)
    );
  }
  res.json(db.grievances || []);
}));

app.post(
  '/api/grievances',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    if (req.body?.photoUri && !isSafeUri(req.body.photoUri)) {
      return res.status(400).json({ error: 'Unsafe or oversized photo URI.' });
    }
    const description = clampString(req.body?.description, 1000);
    if (!description) {
      return res.status(400).json({ error: 'Grievance description is required.' });
    }

    const ALLOWED_URGENCY = ['Low', 'Medium', 'High', 'Emergency'];
    const ticket = await executeMutation((db) => {
      if (!Array.isArray(db.grievances)) db.grievances = [];
      const profile = getOrCreateStudentProfile(db, req.user.usn) || {};
      const newTicket = {
        id: generateRecordId('GRV'),
        usn: req.user.usn,
        roomNumber: clampString(req.body?.roomNumber, 20, profile.roomNumber || ''),
        category: clampString(req.body?.category, 60, 'General'),
        description,
        photoUri: req.body?.photoUri || undefined,
        urgency: ALLOWED_URGENCY.includes(req.body?.urgency) ? req.body.urgency : 'Medium',
        status: 'Submitted',
        createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16),
        adminRemark: 'Ticket lodged. Dispatched to maintenance.',
      };
      db.grievances.unshift(newTicket);
      return newTicket;
    });

    res.status(201).json(ticket);
  })
);

// =========================================================
// 8. MESS FOOD RATINGS (Authenticated)
// =========================================================
app.get('/api/mess/ratings', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  if (req.user.role === 'Student') {
    return res.json(
      (db.messRatings || []).filter((r) => String(r.usn || '').toUpperCase() === req.user.usn)
    );
  }
  res.json(db.messRatings || []);
}));

app.post(
  '/api/mess/ratings',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    const ratingNum = Number(req.body?.rating);
    if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }
    if (req.body?.photoUri && !isSafeUri(req.body.photoUri)) {
      return res.status(400).json({ error: 'Unsafe or oversized photo URI.' });
    }

    const newRating = await executeMutation((db) => {
      if (!Array.isArray(db.messRatings)) db.messRatings = [];
      const profile = getOrCreateStudentProfile(db, req.user.usn) || {};
      const entry = {
        id: generateRecordId('MESS'),
        usn: req.user.usn,
        studentName: profile.name || req.user.name,
        roomNumber: profile.roomNumber || '',
        mealType: clampString(req.body?.mealType, 40, 'Lunch'),
        rating: Math.round(ratingNum),
        feedback: clampString(req.body?.feedback, 600),
        photoUri: req.body?.photoUri || undefined,
        date: new Date().toISOString().split('T')[0],
        createdAt: new Date().toISOString().replace('T', ' ').substring(0, 16),
      };
      db.messRatings.unshift(entry);
      return entry;
    });

    res.status(201).json(newRating);
  })
);

// =========================================================
// 9. GATE LOGS (Read: Scoped | Write: Strictly Gate Staff!)
// =========================================================
app.get('/api/gate-logs', requireAuth, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  const targetUsn = resolveScopedUsn(req, req.query.usn);
  let logs = db.gateLogs || [];
  if (req.user.role === 'Student') {
    logs = logs.filter((l) => String(l.usn || '').toUpperCase() === targetUsn);
  } else if (targetUsn) {
    logs = logs.filter((l) => String(l.usn || '').toUpperCase() === targetUsn);
  }
  res.json(logs);
}));

app.post(
  '/api/gate-logs',
  gateStaff,
  asyncHandler(async (req, res) => {
    const usn = clampString(req.body?.usn, 20).toUpperCase();
    if (!isValidUsn(usn)) {
      return res.status(400).json({ error: 'Valid student USN is required.' });
    }
    const action = req.body?.action === 'Check In' ? 'Check In' : 'Check Out';

    const entry = await executeMutation((db) => {
      if (!Array.isArray(db.gateLogs)) db.gateLogs = [];
      const profile = getOrCreateStudentProfile(db, usn) || {};
      const newLog = {
        id: generateRecordId('GLOG'),
        registrationId: clampString(req.body?.registrationId, 64, generateRecordId('REG')),
        barcode: clampString(req.body?.barcode, 64, `*${usn}*`),
        usn,
        studentName: profile.name || clampString(req.body?.studentName, 100, usn),
        roomNumber: profile.roomNumber || clampString(req.body?.roomNumber, 20, ''),
        type: ['Outing', 'Leave', 'Resident Pass'].includes(req.body?.type) ? req.body.type : 'Outing',
        destination: clampString(req.body?.destination, 160),
        action,
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 16),
        station: clampString(req.body?.station, 80, 'Campus Main Gate 1'),
        guardName: req.user.name,
        remarks: clampString(req.body?.remarks, 300, 'Barcode scan logged.'),
        isLate: Boolean(req.body?.isLate),
      };
      db.gateLogs.unshift(newLog);
      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'GATE_LOG_RECORDED',
        targetType: 'gateLog',
        targetId: newLog.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `${action} for ${usn}`,
      });
      return newLog;
    });

    res.status(201).json(entry);
  })
);

// =========================================================
// 10. AO SPECIAL PETITIONS (Scoped Read | Strictly AO Approval)
// =========================================================
app.get('/api/ao/petitions', requireAuth, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  let list = db.aoPetitions || [];
  if (req.user.role === 'Student') {
    list = list.filter((p) => String(p.usn || '').toUpperCase() === req.user.usn);
  } else if (req.user.role !== 'AO') {
    return res.status(403).json({ error: 'Access denied. Only AO or the owning student may view petitions.' });
  } else if (req.query.usn && isValidUsn(req.query.usn)) {
    const clean = req.query.usn.trim().toUpperCase();
    list = list.filter((p) => String(p.usn || '').toUpperCase() === clean);
  }
  res.json(list);
}));

app.post(
  '/api/ao/petitions',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    const ALLOWED_TYPES = [
      'Fees Delay Permission',
      'Mess Bill Reduction',
      'Study Certificate',
      'Marks Card / Grade Transcript',
    ];
    const type = ALLOWED_TYPES.includes(req.body?.type) ? req.body.type : 'Fees Delay Permission';
    const reason = clampString(req.body?.reason, 1000);
    if (!reason) {
      return res.status(400).json({ error: 'Petition reason is required.' });
    }

    const newPetition = await executeMutation((db) => {
      if (!Array.isArray(db.aoPetitions)) db.aoPetitions = [];
      const profile = getOrCreateStudentProfile(db, req.user.usn) || {};
      const petition = {
        id: generateRecordId('AO-PET'),
        usn: req.user.usn,
        studentName: profile.name || req.user.name,
        roomNumber: profile.roomNumber || '',
        hostelBlock: profile.hostelBlock || '',
        type,
        reason,
        requestedDate: new Date().toISOString().split('T')[0],
        expectedPaymentDate: isValidDateString(req.body?.expectedPaymentDate)
          ? req.body.expectedPaymentDate
          : undefined,
        reductionDays:
          req.body?.reductionDays !== undefined
            ? Math.min(Math.max(Number(req.body.reductionDays) || 1, 1), 90)
            : undefined,
        purpose: clampString(req.body?.purpose, 200) || undefined,
        targetSemester:
          req.body?.targetSemester !== undefined
            ? Math.min(Math.max(Math.round(Number(req.body.targetSemester) || 1), 1), 8)
            : undefined,
        status: 'Pending AO Approval',
      };

      db.aoPetitions.unshift(petition);
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: petition.usn,
        title: `Petition Submitted: ${petition.type}`,
        message: `Your application (${petition.id}) for ${petition.type} has been forwarded to the Administrative Officer (AO Desk). Only the AO can review and sanction this request.`,
        timestamp: 'Just now',
        read: false,
      });
      return petition;
    });

    res.status(201).json(newPetition);
  })
);

app.put(
  '/api/ao/petitions/:id/approve',
  requireAuth,
  requireRole('AO'),
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const petition = (db.aoPetitions || []).find((p) => p.id === req.params.id);
      if (!petition) return { status: 404, body: { error: 'Petition not found' } };
      if (petition.status !== 'Pending AO Approval') {
        return { status: 409, body: { error: `Petition already processed (${petition.status}).` } };
      }

      const refNumber =
        clampString(req.body?.certificateRefNumber, 60) ||
        `AIET/AO/${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const aoRemarks = clampString(
        req.body?.aoRemarks,
        500,
        'Approved by Administrative Officer with institutional compliance.'
      );

      petition.status = 'Approved by AO';
      petition.aoRemarks = aoRemarks;
      petition.approvedDate = new Date().toISOString().split('T')[0];
      petition.certificateRefNumber = refNumber;
      petition.dispatchedDocumentTitle =
        petition.type === 'Study Certificate'
          ? `Official_Study_Certificate_${petition.usn}.pdf`
          : petition.type === 'Marks Card / Grade Transcript'
          ? `Verified_Transcript_Sem${petition.targetSemester || 4}_${petition.usn}.pdf`
          : undefined;

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: petition.usn,
        title: `AO Approved: ${petition.type}`,
        message: `Your request for ${petition.type} (Ref: ${refNumber}) has been sanctioned by the Administrative Officer.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'AO_PETITION_APPROVED',
        targetType: 'aoPetition',
        targetId: petition.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `Ref: ${refNumber}`,
      });

      return { status: 200, body: { success: true, petition } };
    });

    res.status(result.status).json(result.body);
  })
);

app.put(
  '/api/ao/petitions/:id/reject',
  requireAuth,
  requireRole('AO'),
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const petition = (db.aoPetitions || []).find((p) => p.id === req.params.id);
      if (!petition) return { status: 404, body: { error: 'Petition not found' } };
      if (petition.status !== 'Pending AO Approval') {
        return { status: 409, body: { error: `Petition already processed (${petition.status}).` } };
      }

      const aoRemarks = clampString(
        req.body?.aoRemarks,
        500,
        'Declined by Administrative Officer after institutional compliance review.'
      );
      petition.status = 'Rejected by AO';
      petition.aoRemarks = aoRemarks;
      petition.approvedDate = new Date().toISOString().split('T')[0];

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: petition.usn,
        title: `Petition Rejected: ${petition.type}`,
        message: `Your request for ${petition.type} was declined by the Administrative Officer.\nReason: "${aoRemarks}"`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'AO_PETITION_REJECTED',
        targetType: 'aoPetition',
        targetId: petition.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: { success: true, petition } };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 11. ADMIN LEAVES MANAGEMENT (Strict Role & Day-Limit RBAC!)
// =========================================================
function checkLeaveTierAuthorization(role, days) {
  if (role === 'Warden' && days > 5) {
    return 'Warden may only process leaves up to 5 days.';
  }
  if (role === 'SWO' && days > 8) {
    return 'SWO may only process leaves up to 8 days.';
  }
  if (role === 'HOD' && days > 10) {
    return 'HOD may only process leaves up to 10 days. Leaves over 10 days require AO sanction.';
  }
  return null;
}

app.get('/api/admin/leaves', anyAdmin, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  res.json(db.leaves || []);
}));

app.put(
  '/api/admin/leaves/:id/approve',
  anyAdmin,
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const leave = (db.leaves || []).find((l) => l.id === req.params.id);
      if (!leave) return { status: 404, body: { error: 'Leave not found' } };
      if (leave.status === 'Approved') {
        return { status: 409, body: { error: 'Leave is already approved.' } };
      }
      if (leave.status === 'Rejected') {
        return { status: 409, body: { error: 'Cannot approve an already rejected leave.' } };
      }

      // Compute days from stored dates (fallback to stored totalDays only if dates missing)
      const days =
        isValidDateString(leave.startDate) && isValidDateString(leave.endDate)
          ? calculateLeaveDaysFromDates(leave.startDate, leave.endDate)
          : Number(leave.totalDays) || 1;
      leave.totalDays = days;

      const approverRole = req.user.role;
      const approverName = req.user.name;
      const tierError = checkLeaveTierAuthorization(approverRole, days);
      if (tierError) {
        return { status: 403, body: { error: tierError } };
      }

      const remarks = clampString(req.body?.remarks, 400, 'Sanctioned');
      const token = generateSecureToken('TK', 6);

      leave.status = 'Approved';
      leave.gateToken = token;
      leave.tokenGeneratedAt = new Date().toISOString();

      if (!Array.isArray(leave.approvalSteps)) leave.approvalSteps = [];
      leave.approvalSteps.push({
        role: approverRole,
        status: 'Approved',
        approverName,
        timestamp: new Date().toISOString(),
        remarks,
      });

      const ownerProfile = getOrCreateStudentProfile(db, leave.usn);
      if (!leave.isGovtHoliday && ownerProfile) {
        ownerProfile.leavesCount =
          (ownerProfile.leavesCount || 0) + (Number(leave.chargedDays ?? days) || 0);
        if (db.profile && String(db.profile.usn).toUpperCase() === String(leave.usn).toUpperCase()) {
          db.profile.leavesCount = ownerProfile.leavesCount;
        }
      }

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: leave.usn,
        title: `Leave Sanctioned by ${approverRole}`,
        message: `Your leave application (${leave.id}) has been approved by ${approverName}.\nGate Pass Token: ${token}.\nRemarks: "${remarks}"`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: approverRole,
        action: 'LEAVE_APPROVED',
        targetType: 'leave',
        targetId: leave.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `Token issued for ${leave.usn} (${days}d)`,
      });

      return { status: 200, body: { success: true, leave } };
    });

    res.status(result.status).json(result.body);
  })
);

app.put(
  '/api/admin/leaves/:id/reject',
  anyAdmin,
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const leave = (db.leaves || []).find((l) => l.id === req.params.id);
      if (!leave) return { status: 404, body: { error: 'Leave not found' } };
      if (leave.status === 'Approved' || leave.status === 'Rejected') {
        return { status: 409, body: { error: `Leave already finalized (${leave.status}).` } };
      }

      const days =
        isValidDateString(leave.startDate) && isValidDateString(leave.endDate)
          ? calculateLeaveDaysFromDates(leave.startDate, leave.endDate)
          : Number(leave.totalDays) || 1;
      const approverRole = req.user.role;
      const approverName = req.user.name;
      const tierError = checkLeaveTierAuthorization(approverRole, days);
      if (tierError) {
        return { status: 403, body: { error: tierError } };
      }

      const remarks = clampString(req.body?.remarks, 400, 'Rejected');

      leave.status = 'Rejected';
      if (!Array.isArray(leave.approvalSteps)) leave.approvalSteps = [];
      leave.approvalSteps.push({
        role: approverRole,
        status: 'Rejected',
        approverName,
        timestamp: new Date().toISOString(),
        remarks,
      });

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: leave.usn,
        title: `Leave Declined by ${approverRole}`,
        message: `Your leave application (${leave.id}) was declined.\nReason: "${remarks}"`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: approverRole,
        action: 'LEAVE_REJECTED',
        targetType: 'leave',
        targetId: leave.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: { success: true, leave } };
    });

    res.status(result.status).json(result.body);
  })
);

// AO Emergency Leave Grant (Strictly AO)
app.post(
  '/api/admin/leaves/emergency',
  requireAuth,
  requireRole('AO'),
  asyncHandler(async (req, res) => {
    const usn = clampString(req.body?.usn, 20).toUpperCase();
    if (!isValidUsn(usn)) return res.status(400).json({ error: 'Valid student USN is required.' });
    if (!isValidDateString(req.body?.startDate) || !isValidDateString(req.body?.endDate)) {
      return res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
    }
    if (req.body.endDate < req.body.startDate) {
      return res.status(400).json({ error: 'endDate cannot be earlier than startDate.' });
    }

    const totalDays = calculateLeaveDaysFromDates(req.body.startDate, req.body.endDate);
    if (totalDays < 1 || totalDays > 60) {
      return res.status(400).json({ error: 'Emergency leave duration must be between 1 and 60 days.' });
    }

    const emergencyLeave = await executeMutation((db) => {
      const leaveId = generateRecordId('LV-EMG');
      const regId = `REG-EMG-${usn}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const gateToken = generateSecureToken('TK-EMG', 6);
      const profile = getOrCreateStudentProfile(db, usn) || {};

      const record = {
        id: leaveId,
        registrationId: regId,
        barcode: `*${regId}*`,
        usn,
        studentName: profile.name || clampString(req.body?.studentName, 100, 'Hosteller'),
        roomNumber: profile.roomNumber || clampString(req.body?.roomNumber, 20, ''),
        leaveType: 'Emergency Leave (AO Sanctioned)',
        startDate: req.body.startDate,
        endDate: req.body.endDate,
        totalDays,
        reason: clampString(req.body?.reason, 500, 'Emergency Leave'),
        destination: clampString(req.body?.destination, 160, 'Home'),
        appliedDate: new Date().toISOString().split('T')[0],
        status: 'Approved',
        gateToken,
        tokenGeneratedAt: new Date().toISOString(),
        isEmergency: true,
        chargedDays: totalDays,
        isAutoApproved: true,
        remarks: clampString(req.body?.remarks, 400, 'Sanctioned under AO emergency discretionary powers.'),
        movementHistory: [],
      };

      if (!Array.isArray(db.leaves)) db.leaves = [];
      db.leaves.unshift(record);
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn,
        title: 'Emergency Leave Granted by AO',
        message: `Immediate Gate Pass Token: ${gateToken}. Departure authorized for ${record.destination}.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'AO_EMERGENCY_LEAVE_GRANTED',
        targetType: 'leave',
        targetId: leaveId,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `USN: ${usn}, Days: ${totalDays}`,
      });

      return record;
    });

    res.status(201).json(emergencyLeave);
  })
);

// AO Duplicate / Compensation Pass (Strictly AO)
app.post(
  '/api/admin/leaves/duplicate-coupon',
  requireAuth,
  requireRole('AO'),
  asyncHandler(async (req, res) => {
    const usn = clampString(req.body?.usn, 20).toUpperCase();
    if (!isValidUsn(usn)) return res.status(400).json({ error: 'Valid student USN is required.' });
    if (!isValidDateString(req.body?.startDate) || !isValidDateString(req.body?.endDate)) {
      return res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
    }
    if (req.body.endDate < req.body.startDate) {
      return res.status(400).json({ error: 'endDate cannot be earlier than startDate.' });
    }

    const totalDays = calculateLeaveDaysFromDates(req.body.startDate, req.body.endDate);
    const startSession = req.body?.startSession === 'Morning' ? 'Morning' : 'Evening';
    const returnSession = req.body?.returnSession === 'Evening' ? 'Evening' : 'Morning';
    const chargedDays = calculateChargedDaysServer(totalDays, startSession, returnSession, false);

    const couponPass = await executeMutation((db) => {
      const leaveId = generateRecordId('LV-CUP');
      const couponNum = `AO-CUP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const regId = `REG-CUP-${usn}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const gateToken = generateSecureToken('TK-CUP', 6);
      const profile = getOrCreateStudentProfile(db, usn) || {};

      const record = {
        id: leaveId,
        duplicateCouponNumber: couponNum,
        compensationPassNumber: couponNum,
        registrationId: regId,
        barcode: `*${regId}*`,
        usn,
        studentName: profile.name || clampString(req.body?.studentName, 100, 'Hosteller'),
        roomNumber: profile.roomNumber || clampString(req.body?.roomNumber, 20, ''),
        leaveType: clampString(req.body?.leaveType, 60, 'Home Visit'),
        startDate: req.body.startDate,
        endDate: req.body.endDate,
        startSession,
        departureTime: clampString(req.body?.departureTime, 20, '05:00 PM'),
        returnSession,
        expectedReturnTime: clampString(req.body?.expectedReturnTime, 20, '08:30 AM'),
        totalDays,
        chargedDays,
        reason: clampString(req.body?.reason, 500, 'Late leave compensation'),
        destination: clampString(req.body?.destination, 160, 'Home'),
        appliedDate: new Date().toISOString().split('T')[0],
        status: 'Approved',
        gateToken,
        tokenGeneratedAt: new Date().toISOString(),
        isDuplicateCoupon: true,
        isCompensationPass: true,
        remarks: clampString(req.body?.remarks, 400, 'AO compensation pass overriding 2-day cutoff.'),
        movementHistory: [],
      };

      if (!Array.isArray(db.leaves)) db.leaves = [];
      db.leaves.unshift(record);
      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn,
        title: 'AO Duplicate / Compensation Pass Sanctioned',
        message: `Coupon #${couponNum} issued. Gate Pass Token: ${gateToken}. Departure permitted.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'AO_DUPLICATE_COUPON_ISSUED',
        targetType: 'leave',
        targetId: record.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `USN: ${usn}, Coupon: ${couponNum}`,
      });

      return record;
    });

    res.status(201).json(couponPass);
  })
);

// =========================================================
// 12. SWO OUTPASS PRIVILEGE CONTROLS (Strict Role Guards)
// =========================================================
app.get('/api/admin/swo/blocked-students', requireAuth, requireRole('SWO', 'Warden', 'AO'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  res.json(db.blockedStudents || []);
}));

app.post(
  '/api/admin/swo/lock-outing',
  requireAuth,
  requireRole('SWO', 'AO'),
  asyncHandler(async (req, res) => {
    const cleanUsn = clampString(req.body?.usn, 20).toUpperCase();
    if (!isValidUsn(cleanUsn)) return res.status(400).json({ error: 'Valid student USN is required.' });

    const blockedRecord = await executeMutation((db) => {
      if (!Array.isArray(db.blockedStudents)) db.blockedStudents = [];
      const existing = db.blockedStudents.find((b) => String(b.usn).toUpperCase() === cleanUsn);

      const record = {
        usn: cleanUsn,
        name: clampString(req.body?.name, 100, cleanUsn),
        roomNumber: clampString(req.body?.roomNumber, 20, ''),
        hostelBlock: clampString(req.body?.hostelBlock, 80, ''),
        branch: clampString(req.body?.branch, 60, ''),
        reason: clampString(req.body?.reason, 300, 'Late return curfew breach (overdue check-in)'),
        blockedAt: new Date().toISOString().replace('T', ' ').substring(0, 16),
      };

      if (!existing) {
        db.blockedStudents.unshift(record);
      }

      const ownerProfile = getOrCreateStudentProfile(db, cleanUsn);
      if (ownerProfile) {
        ownerProfile.isOutingBlocked = true;
        ownerProfile.outingBlockReason = record.reason;
      }
      if (db.profile && String(db.profile.usn).toUpperCase() === cleanUsn) {
        db.profile.isOutingBlocked = true;
        db.profile.outingBlockReason = record.reason;
      }

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: cleanUsn,
        title: 'Outpass Suspended by SWO',
        message: `Your outing generation privileges have been suspended.\nReason: "${record.reason}". Report to SWO Desk for clearance.`,
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'SWO_OUTING_LOCKED',
        targetType: 'student',
        targetId: cleanUsn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: record.reason,
      });

      return record;
    });

    res.json({ success: true, blockedStudent: blockedRecord });
  })
);

app.put(
  '/api/admin/swo/permit-outing/:usn',
  requireAuth,
  requireRole('SWO', 'AO'),
  asyncHandler(async (req, res) => {
    const cleanUsn = clampString(req.params.usn, 20).toUpperCase();
    if (!isValidUsn(cleanUsn)) return res.status(400).json({ error: 'Valid student USN is required.' });

    await executeMutation((db) => {
      if (Array.isArray(db.blockedStudents)) {
        db.blockedStudents = db.blockedStudents.filter((b) => String(b.usn).toUpperCase() !== cleanUsn);
      }

      const ownerProfile = getOrCreateStudentProfile(db, cleanUsn);
      if (ownerProfile) {
        ownerProfile.isOutingBlocked = false;
        ownerProfile.outingBlockReason = null;
      }
      if (db.profile && String(db.profile.usn).toUpperCase() === cleanUsn) {
        db.profile.isOutingBlocked = false;
        db.profile.outingBlockReason = null;
      }

      db.notifications.unshift({
        id: generateRecordId('NOTIF'),
        usn: cleanUsn,
        title: 'Outpass Privileges Restored by SWO',
        message: 'Your disciplinary suspension has been cleared by the Student Welfare Officer. You may now generate outings.',
        timestamp: 'Just now',
        read: false,
      });

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'SWO_OUTING_UNLOCKED',
        targetType: 'student',
        targetId: cleanUsn,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });
    });

    res.json({ success: true, message: `Outpass unlocked for ${cleanUsn}` });
  })
);

// =========================================================
// 13. HOD ACADEMICS & ATTENDANCE (Authenticated Read | HOD/AO Write)
// =========================================================
app.get('/api/academics', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  res.json(db.academics || []);
}));

app.put(
  '/api/academics/update',
  requireAuth,
  requireRole('HOD', 'AO'),
  asyncHandler(async (req, res) => {
    const semester = Number(req.body?.semester);
    const subjectCode = clampString(req.body?.subjectCode, 30);
    if (!Number.isInteger(semester) || semester < 1 || semester > 8 || !subjectCode) {
      return res.status(400).json({ error: 'Valid semester (1-8) and subjectCode are required.' });
    }

    const result = await executeMutation((db) => {
      const semRecord = (db.academics || []).find((s) => s.semester === semester);
      if (!semRecord) return { status: 404, body: { error: `Semester ${semester} not found.` } };
      const sub = (semRecord.subjects || []).find((s) => s.code === subjectCode);
      if (!sub) return { status: 404, body: { error: `Subject ${subjectCode} not found.` } };

      const maxIa = Number(sub.maxIa) || 30;
      const validateRange = (val, min, max) => Number.isFinite(val) && val >= min && val <= max;

      if (req.body.totalClasses !== undefined) {
        const v = Number(req.body.totalClasses);
        if (!validateRange(v, 0, 500)) return { status: 400, body: { error: 'totalClasses must be 0..500.' } };
        sub.totalClasses = Math.round(v);
      }
      if (req.body.classesAttended !== undefined) {
        const v = Number(req.body.classesAttended);
        if (!validateRange(v, 0, sub.totalClasses)) {
          return { status: 400, body: { error: 'classesAttended must be between 0 and totalClasses.' } };
        }
        sub.classesAttended = Math.round(v);
      }
      if (req.body.attendancePercentage !== undefined) {
        const v = Number(req.body.attendancePercentage);
        if (!validateRange(v, 0, 100)) return { status: 400, body: { error: 'attendancePercentage must be 0..100.' } };
        sub.attendancePercentage = Number(v.toFixed(1));
      } else if (sub.totalClasses > 0) {
        sub.attendancePercentage = Number(((sub.classesAttended / sub.totalClasses) * 100).toFixed(1));
      }

      for (const iaKey of ['ia1', 'ia2', 'ia3']) {
        if (req.body[iaKey] !== undefined) {
          const v = Number(req.body[iaKey]);
          if (!validateRange(v, 0, maxIa)) {
            return { status: 400, body: { error: `${iaKey} must be between 0 and ${maxIa}.` } };
          }
          sub[iaKey] = v;
        }
      }

      const totalPct = semRecord.subjects.reduce((sum, s) => sum + (Number(s.attendancePercentage) || 0), 0);
      semRecord.overallAttendance = Number((totalPct / semRecord.subjects.length).toFixed(1));

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'ACADEMICS_UPDATED',
        targetType: 'subject',
        targetId: `${semester}:${subjectCode}`,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: { success: true, academics: db.academics } };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 14. WARDEN HEALTH ROOM (No Fabricated Doctor or Medicines!)
// =========================================================
app.get('/api/health-logs', requireAuth, requireRole('Warden', 'AO', 'SWO'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  res.json(db.healthLogs || []);
}));

app.post(
  '/api/health-logs',
  requireAuth,
  requireRole('Warden', 'AO'),
  asyncHandler(async (req, res) => {
    const usn = clampString(req.body?.usn, 20).toUpperCase();
    if (!isValidUsn(usn)) return res.status(400).json({ error: 'Valid student USN is required.' });
    const symptoms = clampString(req.body?.symptomsOrDiagnosis, 500);
    if (!symptoms) return res.status(400).json({ error: 'Symptoms or diagnosis is required.' });

    const newLog = await executeMutation((db) => {
      if (!Array.isArray(db.healthLogs)) db.healthLogs = [];
      const profile = getOrCreateStudentProfile(db, usn) || {};
      const entry = {
        id: generateRecordId('HLOG'),
        usn,
        studentName: profile.name || clampString(req.body?.studentName, 100, usn),
        roomNumber: profile.roomNumber || clampString(req.body?.roomNumber, 20, ''),
        hostelBlock: profile.hostelBlock || clampString(req.body?.hostelBlock, 80, ''),
        date: isValidDateString(req.body?.date) ? req.body.date : new Date().toISOString().split('T')[0],
        status: ['Resting in Health Room', 'Referred to Hospital', 'Discharged / Recovered'].includes(req.body?.status)
          ? req.body.status
          : 'Resting in Health Room',
        location: clampString(req.body?.location, 100, 'Hostel Health Room / Sick Bay'),
        hospitalName: clampString(req.body?.hospitalName, 120) || undefined,
        symptomsOrDiagnosis: symptoms,
        // Leave doctorName and prescribedMedicines blank unless explicitly recorded — never fabricate treatment!
        doctorName: clampString(req.body?.doctorName, 100),
        prescribedMedicines: clampString(req.body?.prescribedMedicines, 300),
        guardianIntimated: Boolean(req.body?.guardianIntimated),
        checkInTime: new Date().toISOString().replace('T', ' ').substring(0, 16),
        recordedByWarden: req.user.name,
        remarks: clampString(req.body?.remarks, 500),
      };
      db.healthLogs.unshift(entry);
      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'HEALTH_LOG_CREATED',
        targetType: 'healthLog',
        targetId: entry.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
        details: `USN: ${usn}`,
      });
      return entry;
    });

    res.status(201).json(newLog);
  })
);

app.put(
  '/api/health-logs/:id/discharge',
  requireAuth,
  requireRole('Warden', 'AO'),
  asyncHandler(async (req, res) => {
    const result = await executeMutation((db) => {
      const log = (db.healthLogs || []).find((h) => h.id === req.params.id);
      if (!log) return { status: 404, body: { error: 'Health log not found.' } };
      if (log.status === 'Discharged / Recovered') {
        return { status: 409, body: { error: 'Student is already discharged.' } };
      }

      log.status = 'Discharged / Recovered';
      log.checkOutTime = clampString(
        req.body?.checkOutTime,
        40,
        new Date().toISOString().replace('T', ' ').substring(0, 16)
      );
      const dischargeNote = clampString(req.body?.remarks, 300);
      if (dischargeNote) {
        log.remarks = log.remarks ? `${log.remarks} • Discharge Note: ${dischargeNote}` : dischargeNote;
      }

      appendAuditLog(db, {
        actor: req.user.sub,
        role: req.user.role,
        action: 'HEALTH_LOG_DISCHARGED',
        targetType: 'healthLog',
        targetId: log.id,
        outcome: 'SUCCESS',
        ip: getClientIp(req),
      });

      return { status: 200, body: { success: true, log } };
    });

    res.status(result.status).json(result.body);
  })
);

// =========================================================
// 15. REGISTERED STUDENTS DIRECTORY (Strictly Authenticated Admin)
// =========================================================
app.get('/api/admin/students', anyAdmin, asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  res.json(db.students || []);
}));

// =========================================================
// 16. VEHICLE BOOKINGS (Authenticated & Scoped)
// =========================================================
app.get('/api/vehicle-bookings', requireAuth, requireRole('Student', 'AO', 'Warden', 'SWO', 'HOD'), asyncHandler(async (req, res) => {
  const db = await readDbAsync();
  if (req.user.role === 'Student') {
    return res.json(
      (db.vehicleBookings || []).filter((b) => String(b.usn || '').toUpperCase() === req.user.usn)
    );
  }
  res.json(db.vehicleBookings || []);
}));

app.post(
  '/api/vehicle-bookings',
  requireAuth,
  requireRole('Student'),
  asyncHandler(async (req, res) => {
    const ALLOWED_DESTS = ['Vidyagiri', 'Health Center', 'Mijar (Hostel)'];
    const ALLOWED_VEHICLES = ['Eeco', 'TT', 'Mini Bus', 'Bus'];
    const destination = ALLOWED_DESTS.includes(req.body?.destination) ? req.body.destination : 'Health Center';
    const vehicleType = ALLOWED_VEHICLES.includes(req.body?.vehicleType) ? req.body.vehicleType : 'Eeco';
    const departureTime = clampString(req.body?.departureTime, 20, '09:30 AM');
    const departureDate = isValidDateString(req.body?.departureDate)
      ? req.body.departureDate
      : new Date().toISOString().split('T')[0];

    const result = await executeMutation((db) => {
      if (!Array.isArray(db.vehicleBookings)) db.vehicleBookings = [];
      const usn = req.user.usn;
      const profile = getOrCreateStudentProfile(db, usn) || {};

      const duplicate = db.vehicleBookings.find(
        (b) =>
          String(b.usn).toUpperCase() === usn &&
          b.departureDate === departureDate &&
          b.departureTime === departureTime &&
          b.status === 'Confirmed'
      );
      if (duplicate) {
        return {
          status: 409,
          body: { error: `Duplicate booking blocked. Active pass exists: ${duplicate.bookingToken}` },
        };
      }

      const prefix = destination === 'Vidyagiri' ? 'VID' : destination === 'Mijar (Hostel)' ? 'MJR' : 'HLT';
      const token = generateSecureToken(`VB-${prefix}`, 6);
      const sameSlotCount = db.vehicleBookings.filter(
        (b) =>
          b.destination === destination &&
          b.departureDate === departureDate &&
          b.departureTime === departureTime &&
          b.status === 'Confirmed'
      ).length;

      const newBooking = {
        id: generateRecordId('VB'),
        bookingToken: token,
        usn,
        studentName: profile.name || req.user.name,
        roomNumber: profile.roomNumber || '',
        contactNumber: isValidPhone(req.body?.contactNumber)
          ? req.body.contactNumber
          : profile.contactNumber || '',
        destination,
        vehicleType,
        departureTime,
        departureDate,
        pickupPoint: clampString(req.body?.pickupPoint, 100, 'Hostel Care Porch'),
        driverName: clampString(req.body?.driverName, 80),
        driverContact: clampString(req.body?.driverContact, 30),
        vehiclePlate: clampString(req.body?.vehiclePlate, 24),
        seatNumber: sameSlotCount + 1,
        reason: clampString(req.body?.reason, 300, 'Medical / Exam Transit'),
        status: 'Confirmed',
        bookedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isHealthCareEmergency: Boolean(req.body?.isHealthCareEmergency),
      };

      db.vehicleBookings.unshift(newBooking);
      return { status: 201, body: newBooking };
    });

    res.status(result.status).json(result.body);
  })
);

// 404 Handler for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global Error Handler (never leaks stack traces to clients)
app.use((err, req, res, next) => {
  if (err && err.message === 'CORS origin not allowed') {
    return res.status(403).json({ error: 'Origin not permitted by CORS policy.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload exceeds allowed limit.' });
  }
  console.error('[SERVER ERROR]', err?.message || err);
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module) {
  (async () => {
    const { engine } = await initDb();
    const integrity = await getIntegrityStatusAsync();
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`===============================================`);
      console.log(`🛡️  AIETNEST Hardened API Server v2.2 on port ${PORT}`);
      console.log(`🔗 REST API URL: http://localhost:${PORT}/api`);
      console.log(`🗄️  Database Engine: ${engine === 'postgresql' ? 'PostgreSQL (ACID Transactions)' : 'JSON Fallback (set DATABASE_URL for PostgreSQL)'}`);
      console.log(`✅ DB Health: ${integrity.healthy ? 'HEALTHY' : 'DEGRADED'}`);
      console.log(`===============================================`);
    });

    const shutdown = async (sig) => {
      console.log(`[SERVER] Received ${sig}, shutting down gracefully...`);
      server.close(async () => {
        await closeDb().catch(() => {});
        process.exit(0);
      });
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  })().catch((err) => {
    console.error('[FATAL STARTUP ERROR]', err.message);
    process.exit(1);
  });
}

module.exports = { app, HOLIDAYS, findGovtHoliday, calculateLeaveDaysFromDates };
