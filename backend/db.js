const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pg = require('./postgres');
const { setPgRevocationHooks } = require('./security');

const USE_POSTGRES = pg.isPostgresConfigured();

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const SCHEMA_VERSION = 2;
const MAX_BACKUPS = 10;
const MAX_AUDIT_LOGS = 500;

// Ensure required directories exist with restrictive permissions where supported
function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

ensureDir(DATA_DIR);
ensureDir(BACKUP_DIR);

// Initial seed data (only used when initializing a brand new database or if all backups are gone)
const initialData = {
  profile: {
    usn: '1RV22CS089',
    name: 'Aditya Sharma',
    branch: 'Computer Science & Engineering',
    mail: 'aditya.cs22@rvce.edu.in',
    contactNumber: '+91 98765 43210',
    guardianContact: '+91 98765 01234',
    hostelBlock: 'Cauvery Block (B-3)',
    roomNumber: 'B-304',
    currentSemester: 5,
    academicYear: '3rd Year (2024-2025)',
    avatarUri: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&auto=format&fit=crop&q=80',
    leavesCount: 4,
    isOutingBlocked: false,
    outingBlockReason: null,
  },
  outings: [
    {
      id: 'OUT-3013',
      registrationId: 'REG-OUT-1RV22CS089-3013',
      barcode: '*REG-OUT-1RV22CS089-3013*',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      outingType: 'Regular Outing',
      outDate: new Date().toISOString().split('T')[0],
      outTime: '09:00 AM',
      expectedInTime: '04:00 PM',
      checkOutTime: '09:30 AM',
      checkOutGate: 'Campus Main Gate 1',
      checkOutGuard: 'Security Guard Ramu',
      destination: 'Local City Center',
      purpose: 'Books purchase and project discussion',
      contactNumber: '+91 98765 43210',
      emergencyContact: '+91 98765 01234',
      appliedAt: 'Today 08:40 AM',
      status: 'Outpass Generated',
      outpassToken: 'OP-59821',
      qrCodeValue: 'AIETNEST-OP-59821-1RV22CS089',
      movementHistory: [
        {
          id: 'EVT-OUT-3013-1',
          action: 'Check Out',
          timestamp: 'Today 09:30 AM',
          gate: 'Campus Main Gate 1',
          guardName: 'Security Guard Ramu',
          remarks: 'Outpass verified at gate.',
          barcode: '*REG-OUT-1RV22CS089-3013*',
          usn: '1RV22CS089',
        },
      ],
    },
    {
      id: 'OUT-3012',
      registrationId: 'REG-OUT-1RV22CS089-3012',
      barcode: '*REG-OUT-1RV22CS089-3012*',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      outingType: 'Govt Holiday Outing',
      outDate: '2026-09-27',
      outTime: '09:00 AM',
      expectedInTime: '02:00 PM',
      checkOutTime: '09:15 AM',
      checkOutGate: 'Campus Main Gate 1',
      checkOutGuard: 'Security Guard Somanna',
      checkInTime: '01:45 PM',
      checkInGate: 'Campus Main Gate 1',
      checkInGuard: 'Security Guard Somanna',
      destination: 'Town Library',
      purpose: 'Reference study',
      appliedAt: '2026-09-27 08:30 AM',
      status: 'Returned & Closed',
      outpassToken: 'OP-59810',
      movementHistory: [],
    },
  ],
  leaves: [
    {
      id: 'LV-1004',
      registrationId: 'REG-LV-1RV22CS089-1004',
      barcode: '*REG-LV-1RV22CS089-1004*',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      leaveType: 'Home Visit',
      startDate: '2026-10-18',
      endDate: '2026-10-21',
      startSession: 'Morning',
      returnSession: 'Evening',
      totalDays: 3,
      reason: 'Family function visit',
      appliedDate: '2026-10-14',
      status: 'Approved',
      gateToken: 'TK-84920',
      tokenGeneratedAt: '2026-10-14 16:30',
      isGovtHoliday: true,
      holidayName: 'Deepavali Holidays',
      chargedDays: 0,
      isAutoApproved: true,
      movementHistory: [],
    },
  ],
  grievances: [
    {
      id: 'GR-101',
      usn: '1RV22CS089',
      roomNumber: 'B-304',
      category: 'Maintenance',
      title: 'Study Lamp Switch Replacement',
      description: 'Switch in room B-304 is loose and sparks intermittently.',
      status: 'In Progress',
      createdAt: '2026-09-28',
      assignedTo: 'Electrician Ramesh',
    },
  ],
  messRatings: [],
  notifications: [
    {
      id: 'NOTIF-1',
      usn: '1RV22CS089',
      title: 'Gate Pass Approved',
      message: 'Your outing pass for today has been auto-approved.',
      timestamp: 'Today 08:45 AM',
      read: false,
    },
  ],
  aoPetitions: [
    {
      id: 'AO-PET-101',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      type: 'Fees Delay Permission',
      reason: 'Education loan disbursement pending from Canara Bank main branch. Requesting 15-day payment extension till Oct 15th.',
      requestedDate: '2026-09-28',
      expectedPaymentDate: '2026-10-15',
      status: 'Pending AO Approval',
    },
    {
      id: 'AO-PET-102',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      type: 'Mess Bill Reduction',
      reason: 'Participated in VTU Inter-Collegiate Athletics Meet and was away from campus for 8 consecutive days.',
      requestedDate: '2026-09-25',
      reductionDays: 8,
      status: 'Pending AO Approval',
    },
    {
      id: 'AO-PET-103',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      type: 'Study Certificate',
      reason: 'Required for State Post-Matric e-Pass Scholarship Renewal application portal.',
      requestedDate: '2026-09-26',
      purpose: 'State Scholarship Portal Verification',
      targetSemester: 5,
      status: 'Pending AO Approval',
    },
    {
      id: 'AO-PET-104',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      type: 'Marks Card / Grade Transcript',
      reason: 'Official verified 4th Semester grade transcript copy required for off-campus summer technical internship background verification.',
      requestedDate: '2026-09-27',
      purpose: 'Internship Onboarding Verification',
      targetSemester: 4,
      status: 'Pending AO Approval',
    },
  ],
  academics: [
    {
      semester: 5,
      academicYear: '2024-2025',
      sgpa: 8.85,
      cgpa: 8.95,
      overallAttendance: 86.4,
      subjects: [
        { code: '21CS51', name: 'Management & Entrepreneurship', ia1: 28, ia2: 27, ia3: 29, maxIa: 30, classesAttended: 42, totalClasses: 48, attendancePercentage: 87.5 },
        { code: '21CS52', name: 'Computer Networks', ia1: 26, ia2: 28, ia3: 27, maxIa: 30, classesAttended: 38, totalClasses: 44, attendancePercentage: 86.4 },
        { code: '21CS53', name: 'Database Management Systems', ia1: 29, ia2: 29, ia3: 30, maxIa: 30, classesAttended: 44, totalClasses: 48, attendancePercentage: 91.7 },
        { code: '21CS54', name: 'Theory of Computation', ia1: 24, ia2: 25, ia3: 26, maxIa: 30, classesAttended: 34, totalClasses: 46, attendancePercentage: 73.9 },
        { code: '21CS55', name: 'Software Engineering', ia1: 27, ia2: 28, ia3: 28, maxIa: 30, classesAttended: 40, totalClasses: 44, attendancePercentage: 90.9 },
      ],
    },
    {
      semester: 4,
      academicYear: '2023-2024',
      sgpa: 9.2,
      cgpa: 8.98,
      overallAttendance: 89.2,
      subjects: [
        { code: '21MAT41', name: 'Complex Analysis & Transforms', ia1: 28, ia2: 29, ia3: 30, maxIa: 30, classesAttended: 43, totalClasses: 48, attendancePercentage: 89.6 },
        { code: '21CS42', name: 'Design & Analysis of Algorithms', ia1: 29, ia2: 30, ia3: 29, maxIa: 30, classesAttended: 42, totalClasses: 46, attendancePercentage: 91.3 },
      ],
    },
  ],
  healthLogs: [
    {
      id: 'HLOG-001',
      usn: '1RV22CS089',
      studentName: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      date: '2026-09-28',
      status: 'Resting in Health Room',
      location: 'Hostel Health Room / Sick Bay',
      symptomsOrDiagnosis: 'Acute viral fever (102°F), shivering and fatigue',
      doctorName: 'Dr. Preethi Rao (Hostel Physician)',
      prescribedMedicines: 'Paracetamol 650mg TDS, ORS Electrolytes',
      guardianIntimated: true,
      checkInTime: '2026-09-28 08:30 AM',
      recordedByWarden: 'Mr. R. K. Gowda (Warden)',
      remarks: 'Student advised complete bed rest in hostel sick bay.',
    },
  ],
  students: [
    {
      usn: '1RV22CS089',
      name: 'Aditya Sharma',
      roomNumber: 'B-304',
      hostelBlock: 'Cauvery Block B-3',
      branch: 'Computer Science & Engineering',
      year: '3rd Year',
      guardianContact: '+91 98765 01234',
      deviceModel: 'Pixel 8 Pro (Android 14)',
      activeDeviceId: 'HWID-PX8-9921',
      isInsideCampus: true,
    },
    {
      usn: '1RV22EC045',
      name: 'Rohan Mehta',
      roomNumber: 'A-102',
      hostelBlock: 'Sharavathi Block A-1',
      branch: 'Electronics & Communication',
      year: '3rd Year',
      guardianContact: '+91 98451 11223',
      deviceModel: 'iPhone 15 Pro (iOS 17)',
      activeDeviceId: 'HWID-IP15-4412',
      isInsideCampus: false,
    },
    {
      usn: '1RV21ME078',
      name: 'Vignesh Rao',
      roomNumber: 'B-110',
      hostelBlock: 'Cauvery Block B-1',
      branch: 'Mechanical Engineering',
      year: '4th Year',
      guardianContact: '+91 99002 99887',
      deviceModel: 'Samsung Galaxy S23 (Android 14)',
      activeDeviceId: 'HWID-S23-7721',
      isInsideCampus: true,
    },
  ],
  blockedStudents: [
    {
      usn: '1RV22EC045',
      name: 'Rohan Mehta',
      roomNumber: 'A-102',
      hostelBlock: 'Sharavathi Block A-1',
      branch: 'ECE',
      reason: 'Late return curfew breach (+45m past 04:30 PM cutoff)',
      blockedAt: '2026-09-28 17:15',
    },
  ],
  vehicleBookings: [],
  gateLogs: [],
  auditLogs: [],
  profiles: {},
  studentAuth: {},
  deviceResetRequests: [],
};

const REQUIRED_ARRAYS = [
  'outings',
  'leaves',
  'grievances',
  'messRatings',
  'notifications',
  'aoPetitions',
  'academics',
  'healthLogs',
  'students',
  'blockedStudents',
  'vehicleBookings',
  'gateLogs',
  'auditLogs',
  'deviceResetRequests',
];

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function deepClone(val) {
  return JSON.parse(JSON.stringify(val));
}

function computeChecksum(data) {
  return crypto.createHash('sha256').update(JSON.stringify(data), 'utf8').digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function validateSchema(data) {
  if (!isPlainObject(data)) return { valid: false, reason: 'Root database value is not an object' };
  if (!isPlainObject(data.profile) || typeof data.profile.usn !== 'string') {
    return { valid: false, reason: 'Missing or invalid profile object' };
  }
  for (const key of REQUIRED_ARRAYS) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      return { valid: false, reason: `Collection "${key}" must be an array` };
    }
  }
  return { valid: true };
}

function fillMissingCollections(data) {
  let mutated = false;
  for (const key of Object.keys(initialData)) {
    if (data[key] === undefined) {
      // Only fill truly missing keys; NEVER overwrite intentional empty arrays []
      data[key] = Array.isArray(initialData[key]) ? [] : deepClone(initialData[key]);
      if (key === 'profile' || (key !== 'auditLogs' && key !== 'gateLogs' && key !== 'vehicleBookings' && key !== 'messRatings')) {
        data[key] = deepClone(initialData[key]);
      }
      mutated = true;
    }
  }
  return mutated;
}

function parseAndVerifyEnvelope(raw) {
  const parsed = JSON.parse(raw);

  // V2 integrity envelope
  if (isPlainObject(parsed) && parsed.schemaVersion === SCHEMA_VERSION && typeof parsed.checksum === 'string' && 'data' in parsed) {
    const expected = computeChecksum(parsed.data);
    if (!timingSafeHexEqual(parsed.checksum, expected)) {
      return { ok: false, reason: 'SHA-256 checksum mismatch (file corrupted or tampered)' };
    }
    const schemaCheck = validateSchema(parsed.data);
    if (!schemaCheck.valid) {
      return { ok: false, reason: `Schema validation failed: ${schemaCheck.reason}` };
    }
    const migrated = fillMissingCollections(parsed.data);
    return { ok: true, data: parsed.data, migrated, legacy: false, updatedAt: parsed.updatedAt, checksum: parsed.checksum };
  }

  // Legacy unwrapped v1 db.json migration path
  if (process.env.ALLOW_LEGACY_DB !== '1') {
    return { ok: false, reason: 'Unsigned legacy database rejected (set ALLOW_LEGACY_DB=1 only during an authorized migration)' };
  }
  const schemaCheck = validateSchema(parsed);
  if (!schemaCheck.valid) {
    return { ok: false, reason: `Invalid database structure: ${schemaCheck.reason}` };
  }
  fillMissingCollections(parsed);
  return { ok: true, data: parsed, migrated: true, legacy: true };
}

function writeFileAtomically(filePath, content) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmpPath = path.join(dir, `${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`);
  const buffer = Buffer.from(content, 'utf8');

  let fd;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    const bytesWritten = fs.writeSync(fd, buffer, 0, buffer.length);
    if (bytesWritten !== buffer.length) {
      throw new Error(`Incomplete write: wrote ${bytesWritten} of ${buffer.length} bytes`);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    // Verify temp file is intact before renaming over primary
    const verifyRaw = fs.readFileSync(tmpPath, 'utf8');
    if (verifyRaw.length !== content.length) {
      throw new Error('Temp file read-back verification failed');
    }

    // Retry rename briefly on Windows if AV/indexer momentarily holds target
    let lastErr;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        return true;
      } catch (err) {
        lastErr = err;
        if (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES') {
          const waitUntil = Date.now() + 25 * (attempt + 1);
          while (Date.now() < waitUntil) {
            // brief spin wait for atomic sync lock release
          }
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

let lastBackupTimestamp = 0;

function createBackupFromRaw(raw, prefix = 'db.backup') {
  try {
    ensureDir(BACKUP_DIR);
    const now = Date.now();
    if (prefix === 'db.backup' && now - lastBackupTimestamp < 1000) {
      return; // throttle normal backups to 1/sec
    }
    lastBackupTimestamp = now;
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(BACKUP_DIR, `${prefix}.${stamp}.${crypto.randomBytes(2).toString('hex')}.json`);
    writeFileAtomically(backupFile, raw);

    // Prune oldest backups beyond MAX_BACKUPS
    if (prefix === 'db.backup') {
      const files = fs
        .readdirSync(BACKUP_DIR)
        .filter((f) => f.startsWith('db.backup.') && f.endsWith('.json'))
        .sort()
        .reverse();
      for (const oldFile of files.slice(MAX_BACKUPS)) {
        try { fs.unlinkSync(path.join(BACKUP_DIR, oldFile)); } catch {}
      }
    }
  } catch (err) {
    console.error('[DB] Failed to create backup:', err.message);
  }
}

function quarantineCorruptFile(raw, reason) {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const quarantinePath = path.join(DATA_DIR, `db.corrupt.${stamp}.json`);
    writeFileAtomically(quarantinePath, raw);
    console.error(`[DB CRITICAL] Quarantined corrupted db.json to ${quarantinePath}. Reason: ${reason}`);
  } catch (err) {
    console.error('[DB CRITICAL] Failed to quarantine corrupt db.json:', err.message);
  }
}

function recoverFromLatestBackup() {
  try {
    ensureDir(BACKUP_DIR);
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => (f.startsWith('db.backup.') || f.startsWith('db.legacy.')) && f.endsWith('.json'))
      .sort()
      .reverse();

    for (const file of files) {
      const fullPath = path.join(BACKUP_DIR, file);
      try {
        const raw = fs.readFileSync(fullPath, 'utf8');
        const verified = parseAndVerifyEnvelope(raw);
        if (verified.ok) {
          console.warn(`[DB RECOVERY] Restored verified database from backup: ${file}`);
          return { data: verified.data, source: file };
        }
      } catch {
        // try next older backup
      }
    }
  } catch (err) {
    console.error('[DB RECOVERY] Error scanning backups:', err.message);
  }
  return null;
}

function appendAuditLogInternal(db, entry) {
  if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
  const logEntry = {
    id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actor: String(entry.actor || 'system').slice(0, 120),
    role: String(entry.role || 'system').slice(0, 40),
    action: String(entry.action || 'UNKNOWN').slice(0, 80),
    targetType: entry.targetType ? String(entry.targetType).slice(0, 40) : undefined,
    targetId: entry.targetId ? String(entry.targetId).slice(0, 80) : undefined,
    outcome: entry.outcome === 'DENIED' || entry.outcome === 'FAILURE' ? entry.outcome : 'SUCCESS',
    ip: entry.ip ? String(entry.ip).slice(0, 64) : undefined,
    details: entry.details ? String(entry.details).slice(0, 300) : undefined,
  };
  db.auditLogs.unshift(logEntry);
  if (db.auditLogs.length > MAX_AUDIT_LOGS) {
    db.auditLogs = db.auditLogs.slice(0, MAX_AUDIT_LOGS);
  }
  return logEntry;
}

function buildEnvelope(data) {
  const schemaCheck = validateSchema(data);
  if (!schemaCheck.valid) {
    throw new Error(`Refusing to write invalid DB state: ${schemaCheck.reason}`);
  }
  const cloned = deepClone(data);
  const checksum = computeChecksum(cloned);
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    checksum,
    data: cloned,
  };
}

let lastIntegrityStatus = {
  healthy: true,
  schemaVersion: SCHEMA_VERSION,
  lastCheckedAt: new Date().toISOString(),
  lastRecovery: null,
};

function writeDb(data) {
  try {
    // Snapshot existing healthy file before replacing
    if (fs.existsSync(DB_FILE)) {
      const existingRaw = fs.readFileSync(DB_FILE, 'utf8');
      const existingCheck = parseAndVerifyEnvelope(existingRaw);
      if (existingCheck.ok) {
        createBackupFromRaw(existingRaw, 'db.backup');
      }
    }

    const envelope = buildEnvelope(data);
    writeFileAtomically(DB_FILE, JSON.stringify(envelope, null, 2));
    lastIntegrityStatus = {
      ...lastIntegrityStatus,
      healthy: true,
      lastCheckedAt: new Date().toISOString(),
      checksum: envelope.checksum,
    };
    return true;
  } catch (err) {
    console.error('[DB ERROR] Atomic write failed (previous db.json preserved):', err.message);
    throw err;
  }
}

function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    const seed = deepClone(initialData);
    appendAuditLogInternal(seed, {
      actor: 'system',
      role: 'system',
      action: 'DB_INITIALIZED',
      outcome: 'SUCCESS',
      details: 'Initialized new checksum-protected database.',
    });
    writeDb(seed);
    return deepClone(seed);
  }

  let raw;
  try {
    raw = fs.readFileSync(DB_FILE, 'utf8');
  } catch (err) {
    console.error('[DB CRITICAL] Failed reading db.json:', err.message);
    const recovered = recoverFromLatestBackup();
    if (recovered) {
      lastIntegrityStatus = {
        healthy: true,
        schemaVersion: SCHEMA_VERSION,
        lastCheckedAt: new Date().toISOString(),
        lastRecovery: { at: new Date().toISOString(), source: recovered.source, reason: err.message },
      };
      return deepClone(recovered.data);
    }
    throw err;
  }

  let verified;
  try {
    verified = parseAndVerifyEnvelope(raw);
  } catch (err) {
    verified = { ok: false, reason: `JSON parse error: ${err.message}` };
  }

  if (verified.ok) {
    if (verified.legacy) {
      createBackupFromRaw(raw, 'db.legacy');
      appendAuditLogInternal(verified.data, {
        actor: 'system',
        role: 'system',
        action: 'DB_MIGRATED_TO_V2_INTEGRITY_ENVELOPE',
        outcome: 'SUCCESS',
        details: 'Migrated legacy db.json into SHA-256 checksummed v2 envelope.',
      });
      writeDb(verified.data);
    } else if (verified.migrated) {
      writeDb(verified.data);
    }
    lastIntegrityStatus = {
      ...lastIntegrityStatus,
      healthy: true,
      lastCheckedAt: new Date().toISOString(),
      checksum: verified.checksum || computeChecksum(verified.data),
    };
    return deepClone(verified.data);
  }

  // Primary db.json is corrupted or tampered: quarantine and recover from verified backup
  quarantineCorruptFile(raw, verified.reason);
  const recovered = recoverFromLatestBackup();
  if (recovered) {
    appendAuditLogInternal(recovered.data, {
      actor: 'system',
      role: 'system',
      action: 'DB_AUTO_RECOVERED_FROM_BACKUP',
      outcome: 'SUCCESS',
      details: `Recovered from ${recovered.source} after primary failure: ${verified.reason}`,
    });
    writeDb(recovered.data);
    lastIntegrityStatus = {
      healthy: true,
      schemaVersion: SCHEMA_VERSION,
      lastCheckedAt: new Date().toISOString(),
      lastRecovery: { at: new Date().toISOString(), source: recovered.source, reason: verified.reason },
    };
    return deepClone(recovered.data);
  }

  throw new Error(`Database corrupt and no valid backup. Restore db.json manually. Reason: ${verified.reason}`);
}

// Serialized async mutation queue to prevent concurrent read-modify-write race conditions
let dbLockChain = Promise.resolve();

function withDbLock(fn) {
  const next = dbLockChain.then(() => fn(), () => fn());
  dbLockChain = next.catch(() => {});
  return next;
}

function getIntegrityStatus() {
  let backupCount = 0;
  try {
    ensureDir(BACKUP_DIR);
    backupCount = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).length;
  } catch {}
  return {
    ...lastIntegrityStatus,
    backupCount,
  };
}

// Initialize JSON fallback only when PostgreSQL is not configured
if (!USE_POSTGRES) {
  console.warn(
    '[DB NOTICE] DATABASE_URL not configured — running in checksum-protected JSON fallback mode (backend/data/db.json). ' +
    'Set DATABASE_URL in backend/.env to enable PostgreSQL.'
  );
  readDb();
}

let pgInitialized = false;

async function initDb() {
  if (USE_POSTGRES) {
    if (!pgInitialized) {
      await pg.initPostgres(deepClone(initialData));
      setPgRevocationHooks({
        revoke: pg.revokeTokenPg,
        isRevoked: pg.isTokenRevokedPg,
      });
      pgInitialized = true;
    }
    return { engine: 'postgresql' };
  }
  readDb();
  return { engine: 'json-fallback' };
}

async function readDbAsync() {
  if (USE_POSTGRES) {
    if (!pgInitialized) await initDb();
    return pg.readSnapshot();
  }
  return readDb();
}

async function mutateDb(fn) {
  if (USE_POSTGRES) {
    if (!pgInitialized) await initDb();
    return pg.withTransaction(async (client) => {
      const db = await pg.readSnapshot(client);
      const result = await fn(db);
      if (result && typeof result.status === 'number' && result.status >= 400 && !result.forceWrite) {
        return result;
      }
      await pg.writeSnapshot(client, db);
      return result;
    });
  }
  return withDbLock(async () => {
    const db = readDb();
    const result = await fn(db);
    if (result && typeof result.status === 'number' && result.status >= 400 && !result.forceWrite) {
      return result;
    }
    writeDb(db);
    return result;
  });
}

async function getIntegrityStatusAsync() {
  if (USE_POSTGRES) {
    return pg.getPgHealth();
  }
  return {
    ...getIntegrityStatus(),
    engine: 'json-fallback',
  };
}

module.exports = {
  USE_POSTGRES,
  initDb,
  readDbAsync,
  mutateDb,
  getIntegrityStatusAsync,
  getStudentAuthPg: pg.getStudentAuthPg,
  getStudentAuthByEmailPg: pg.getStudentAuthByEmailPg,
  upsertStudentAuthPg: pg.upsertStudentAuthPg,
  deleteStudentAuthPg: pg.deleteStudentAuthPg,
  getAdminAuthPg: pg.getAdminAuthPg,
  readDb,
  writeDb,
  withDbLock,
  appendAuditLog: appendAuditLogInternal,
  getIntegrityStatus,
  computeChecksum,
  SCHEMA_VERSION,
  DB_FILE,
  BACKUP_DIR,
  closeDb: pg.closePool,
};
