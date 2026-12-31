const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const SCHEMA_FILE = path.join(__dirname, 'schema.sql');
const ENV_FILE = path.join(__dirname, '.env');
const ADVISORY_LOCK_KEY = 84729103; // Serializes snapshot transactions cleanly across server instances

// Lightweight .env loader (zero external deps; never overrides explicit process.env)
function loadServerEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  try {
    const raw = fs.readFileSync(ENV_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn('[PG] Could not read backend/.env:', err.message);
  }
}

loadServerEnv();

function isPostgresConfigured() {
  return Boolean(
    process.env.DATABASE_URL ||
      process.env.DB_ENGINE === 'postgres' ||
      process.env.PGHOST
  );
}

let pool = null;

function buildPoolConfig() {
  const sslMode = (process.env.PGSSLMODE || '').toLowerCase();
  const ssl =
    sslMode === 'require' || sslMode === 'verify-full'
      ? { rejectUnauthorized: sslMode === 'verify-full' }
      : false;

  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      ssl,
      max: Math.min(Math.max(parseInt(process.env.PG_POOL_MAX, 10) || 15, 2), 50),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    };
  }

  return {
    host: process.env.PGHOST || 'localhost',
    port: parseInt(process.env.PGPORT, 10) || 5432,
    database: process.env.PGDATABASE || 'aietnest',
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || '',
    ssl,
    max: Math.min(Math.max(parseInt(process.env.PG_POOL_MAX, 10) || 15, 2), 50),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  };
}

function getPool() {
  if (!pool) {
    pool = new Pool(buildPoolConfig());
    pool.on('error', (err) => {
      console.error('[PG POOL ERROR]', err.message);
    });
  }
  return pool;
}

function fmtDate(val) {
  if (!val) return undefined;
  if (typeof val === 'string') return val.slice(0, 10);
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return undefined;
}

function safeDate(val, fallback = null) {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
    return val.trim().slice(0, 10);
  }
  return fallback;
}

function safeIso(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function withTransaction(fn, { lock = true } = {}) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    if (lock) {
      await client.query('SELECT pg_advisory_xact_lock($1)', [ADVISORY_LOCK_KEY]);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    throw err;
  } finally {
    client.release();
  }
}

async function initPostgres(initialSeed) {
  const schemaSql = fs.readFileSync(SCHEMA_FILE, 'utf8');
  await withTransaction(async (client) => {
    await client.query(schemaSql);
    const { rows } = await client.query('SELECT COUNT(*)::int AS cnt FROM profiles');
    if (rows[0].cnt === 0 && initialSeed) {
      await writeSnapshot(client, initialSeed);
      console.log('[PG] Seeded fresh PostgreSQL database with initial institutional data.');
    }
  });
  console.log('[PG] Connected and schema verified (ACID transactions enabled).');
}

async function readSnapshot(client) {
  const q = client || getPool();

  const [
    profilesRes,
    studentsRes,
    outingsRes,
    leavesRes,
    grievancesRes,
    messRes,
    notifsRes,
    petitionsRes,
    academicsRes,
    healthRes,
    blockedRes,
    gateLogsRes,
    vehicleRes,
    auditRes,
    resetReqsRes,
  ] = await Promise.all([
    q.query('SELECT * FROM profiles ORDER BY usn ASC'),
    q.query('SELECT * FROM students ORDER BY usn ASC'),
    q.query('SELECT * FROM outings ORDER BY created_at DESC'),
    q.query('SELECT * FROM leaves ORDER BY created_at DESC'),
    q.query('SELECT * FROM grievances ORDER BY created_at DESC'),
    q.query('SELECT * FROM mess_ratings ORDER BY created_at DESC'),
    q.query('SELECT * FROM notifications ORDER BY created_at DESC'),
    q.query('SELECT * FROM ao_petitions ORDER BY created_at DESC'),
    q.query('SELECT * FROM academics ORDER BY semester DESC'),
    q.query('SELECT * FROM health_logs ORDER BY created_at DESC'),
    q.query('SELECT * FROM blocked_students ORDER BY blocked_at DESC'),
    q.query('SELECT * FROM gate_logs ORDER BY created_at DESC'),
    q.query('SELECT * FROM vehicle_bookings ORDER BY created_at DESC'),
    q.query('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 500'),
    q.query("SELECT value FROM app_state WHERE key = 'device_reset_requests' LIMIT 1"),
  ]);

  const profiles = {};
  for (const r of profilesRes.rows) {
    profiles[r.usn] = {
      usn: r.usn,
      name: r.name,
      branch: r.branch,
      mail: r.mail,
      contactNumber: r.contact_number,
      guardianContact: r.guardian_contact,
      hostelBlock: r.hostel_block,
      roomNumber: r.room_number,
      currentSemester: r.current_semester,
      academicYear: r.academic_year,
      avatarUri: r.avatar_uri || undefined,
      leavesCount: Number(r.leaves_count) || 0,
      isOutingBlocked: Boolean(r.is_outing_blocked),
      outingBlockReason: r.outing_block_reason || null,
    };
  }

  const profileList = Object.values(profiles);
  const primaryProfile = profiles['1RV22CS089'] || profileList[0] || null;

  return {
    profile: primaryProfile,
    profiles,
    students: studentsRes.rows.map((r) => ({
      usn: r.usn,
      name: r.name,
      roomNumber: r.room_number,
      hostelBlock: r.hostel_block,
      branch: r.branch,
      year: r.year,
      guardianContact: r.guardian_contact,
      deviceModel: r.device_model,
      activeDeviceId: r.active_device_id,
      isInsideCampus: Boolean(r.is_inside_campus),
    })),
    outings: outingsRes.rows.map((r) => ({
      id: r.id,
      registrationId: r.registration_id,
      barcode: r.barcode,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      hostelBlock: r.hostel_block,
      outingType: r.outing_type,
      outDate: fmtDate(r.out_date),
      outTime: r.out_time,
      expectedInTime: r.expected_in_time,
      checkOutTime: r.check_out_time || undefined,
      checkOutTimestamp: r.check_out_timestamp ? Number(r.check_out_timestamp) : undefined,
      checkOutGate: r.check_out_gate || undefined,
      checkOutGuard: r.check_out_guard || undefined,
      checkInTime: r.check_in_time || undefined,
      checkInGate: r.check_in_gate || undefined,
      checkInGuard: r.check_in_guard || undefined,
      destination: r.destination,
      purpose: r.purpose,
      contactNumber: r.contact_number,
      emergencyContact: r.emergency_contact,
      appliedAt: r.applied_at,
      status: r.status,
      outpassToken: r.outpass_token,
      qrCodeValue: r.qr_code_value || undefined,
      isGovtHolidayOuting: Boolean(r.is_govt_holiday_outing),
      movementHistory: Array.isArray(r.movement_history) ? r.movement_history : [],
    })),
    leaves: leavesRes.rows.map((r) => ({
      id: r.id,
      registrationId: r.registration_id,
      barcode: r.barcode,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      leaveType: r.leave_type,
      startDate: fmtDate(r.start_date),
      endDate: fmtDate(r.end_date),
      startSession: r.start_session,
      returnSession: r.return_session,
      departureTime: r.departure_time || undefined,
      expectedReturnTime: r.expected_return_time || undefined,
      totalDays: Number(r.total_days) || 1,
      chargedDays: Number(r.charged_days) || 0,
      reason: r.reason,
      destination: r.destination,
      appliedDate: fmtDate(r.applied_date),
      status: r.status,
      gateToken: r.gate_token || undefined,
      tokenGeneratedAt: r.token_generated_at ? safeIso(r.token_generated_at) : undefined,
      isGovtHoliday: Boolean(r.is_govt_holiday),
      holidayName: r.holiday_name || '',
      isAutoApproved: Boolean(r.is_auto_approved),
      isEmergency: Boolean(r.is_emergency),
      isDuplicateCoupon: Boolean(r.is_duplicate_coupon),
      isCompensationPass: Boolean(r.is_compensation_pass),
      duplicateCouponNumber: r.duplicate_coupon_number || undefined,
      compensationPassNumber: r.compensation_pass_number || undefined,
      medicalDocumentUri: r.medical_document_uri || undefined,
      medicalDocumentName: r.medical_document_name || undefined,
      remarks: r.remarks || undefined,
      checkInTime: r.check_in_time || undefined,
      checkInGate: r.check_in_gate || undefined,
      checkInGuard: r.check_in_guard || undefined,
      approvalSteps: Array.isArray(r.approval_steps) ? r.approval_steps : [],
      movementHistory: Array.isArray(r.movement_history) ? r.movement_history : [],
    })),
    grievances: grievancesRes.rows.map((r) => ({
      id: r.id,
      usn: r.usn,
      roomNumber: r.room_number,
      category: r.category,
      title: r.title || undefined,
      description: r.description,
      photoUri: r.photo_uri || undefined,
      urgency: r.urgency,
      status: r.status,
      assignedTo: r.assigned_to || undefined,
      adminRemark: r.admin_remark || undefined,
      createdAt: r.created_at_text || safeIso(r.created_at),
    })),
    messRatings: messRes.rows.map((r) => ({
      id: r.id,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      mealType: r.meal_type,
      rating: Number(r.rating),
      feedback: r.feedback,
      photoUri: r.photo_uri || undefined,
      date: fmtDate(r.date),
      createdAt: r.created_at_text || safeIso(r.created_at),
    })),
    notifications: notifsRes.rows.map((r) => ({
      id: r.id,
      usn: r.usn,
      title: r.title,
      message: r.message,
      timestamp: r.timestamp,
      type: r.type || undefined,
      severity: r.severity || undefined,
      read: Boolean(r.read),
    })),
    aoPetitions: petitionsRes.rows.map((r) => ({
      id: r.id,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      hostelBlock: r.hostel_block,
      type: r.type,
      reason: r.reason,
      requestedDate: fmtDate(r.requested_date),
      expectedPaymentDate: fmtDate(r.expected_payment_date),
      reductionDays: r.reduction_days !== null ? Number(r.reduction_days) : undefined,
      purpose: r.purpose || undefined,
      targetSemester: r.target_semester !== null ? Number(r.target_semester) : undefined,
      status: r.status,
      aoRemarks: r.ao_remarks || undefined,
      approvedDate: fmtDate(r.approved_date),
      certificateRefNumber: r.certificate_ref_number || undefined,
      dispatchedDocumentTitle: r.dispatched_document_title || undefined,
    })),
    academics: academicsRes.rows.map((r) => ({
      semester: Number(r.semester),
      academicYear: r.academic_year,
      sgpa: Number(r.sgpa),
      cgpa: Number(r.cgpa),
      overallAttendance: Number(r.overall_attendance),
      subjects: Array.isArray(r.subjects) ? r.subjects : [],
    })),
    healthLogs: healthRes.rows.map((r) => ({
      id: r.id,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      hostelBlock: r.hostel_block,
      date: fmtDate(r.date),
      status: r.status,
      location: r.location,
      hospitalName: r.hospital_name || undefined,
      symptomsOrDiagnosis: r.symptoms_or_diagnosis,
      doctorName: r.doctor_name || '',
      prescribedMedicines: r.prescribed_medicines || '',
      guardianIntimated: Boolean(r.guardian_intimated),
      checkInTime: r.check_in_time,
      checkOutTime: r.check_out_time || undefined,
      recordedByWarden: r.recorded_by_warden,
      remarks: r.remarks || '',
    })),
    blockedStudents: blockedRes.rows.map((r) => ({
      usn: r.usn,
      name: r.name,
      roomNumber: r.room_number,
      hostelBlock: r.hostel_block,
      branch: r.branch,
      reason: r.reason,
      blockedAt: r.blocked_at,
    })),
    gateLogs: gateLogsRes.rows.map((r) => ({
      id: r.id,
      registrationId: r.registration_id,
      barcode: r.barcode,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      type: r.type,
      destination: r.destination,
      action: r.action,
      timestamp: r.timestamp,
      station: r.station,
      guardName: r.guard_name,
      remarks: r.remarks,
      isLate: Boolean(r.is_late),
    })),
    vehicleBookings: vehicleRes.rows.map((r) => ({
      id: r.id,
      bookingToken: r.booking_token,
      usn: r.usn,
      studentName: r.student_name,
      roomNumber: r.room_number,
      contactNumber: r.contact_number,
      destination: r.destination,
      vehicleType: r.vehicle_type,
      departureTime: r.departure_time,
      departureDate: fmtDate(r.departure_date),
      pickupPoint: r.pickup_point,
      driverName: r.driver_name,
      driverContact: r.driver_contact,
      vehiclePlate: r.vehicle_plate,
      seatNumber: Number(r.seat_number),
      reason: r.reason,
      status: r.status,
      bookedAt: r.booked_at,
      isHealthCareEmergency: Boolean(r.is_health_care_emergency),
    })),
    auditLogs: auditRes.rows.map((r) => ({
      id: r.id,
      timestamp: safeIso(r.timestamp),
      actor: r.actor,
      role: r.role,
      action: r.action,
      targetType: r.target_type || undefined,
      targetId: r.target_id || undefined,
      outcome: r.outcome,
      ip: r.ip || undefined,
      details: r.details || undefined,
    })),
    deviceResetRequests:
      resetReqsRes.rows.length > 0 && Array.isArray(resetReqsRes.rows[0].value)
        ? resetReqsRes.rows[0].value
        : [],
  };
}

async function writeSnapshot(client, data) {
  // 1. Merge db.profile + db.profiles safely
  const profilesMap = { ...(data.profiles || {}) };
  if (data.profile && data.profile.usn) {
    profilesMap[String(data.profile.usn).toUpperCase()] = data.profile;
  }
  for (const p of Object.values(profilesMap)) {
    if (!p || !p.usn) continue;
    await client.query(
      `INSERT INTO profiles (
         usn, name, branch, mail, contact_number, guardian_contact,
         hostel_block, room_number, current_semester, academic_year,
         avatar_uri, leaves_count, is_outing_blocked, outing_block_reason, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
       ON CONFLICT (usn) DO UPDATE SET
         name = EXCLUDED.name,
         branch = EXCLUDED.branch,
         mail = EXCLUDED.mail,
         contact_number = EXCLUDED.contact_number,
         guardian_contact = EXCLUDED.guardian_contact,
         hostel_block = EXCLUDED.hostel_block,
         room_number = EXCLUDED.room_number,
         current_semester = EXCLUDED.current_semester,
         academic_year = EXCLUDED.academic_year,
         avatar_uri = EXCLUDED.avatar_uri,
         leaves_count = EXCLUDED.leaves_count,
         is_outing_blocked = EXCLUDED.is_outing_blocked,
         outing_block_reason = EXCLUDED.outing_block_reason,
         updated_at = NOW()`,
      [
        String(p.usn).toUpperCase(),
        p.name || p.usn,
        p.branch || '',
        p.mail || '',
        p.contactNumber || '',
        p.guardianContact || '',
        p.hostelBlock || '',
        p.roomNumber || '',
        Math.min(Math.max(Number(p.currentSemester) || 1, 1), 8),
        p.academicYear || '',
        p.avatarUri || null,
        Math.max(Number(p.leavesCount) || 0, 0),
        Boolean(p.isOutingBlocked),
        p.outingBlockReason || null,
      ]
    );
  }

  // 2. Students directory
  for (const s of data.students || []) {
    await client.query(
      `INSERT INTO students (
         usn, name, room_number, hostel_block, branch, year,
         guardian_contact, device_model, active_device_id, is_inside_campus
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (usn) DO UPDATE SET
         name = EXCLUDED.name,
         room_number = EXCLUDED.room_number,
         hostel_block = EXCLUDED.hostel_block,
         branch = EXCLUDED.branch,
         year = EXCLUDED.year,
         guardian_contact = EXCLUDED.guardian_contact,
         device_model = EXCLUDED.device_model,
         active_device_id = EXCLUDED.active_device_id,
         is_inside_campus = EXCLUDED.is_inside_campus`,
      [
        String(s.usn).toUpperCase(),
        s.name || s.usn,
        s.roomNumber || '',
        s.hostelBlock || '',
        s.branch || '',
        s.year || '',
        s.guardianContact || '',
        s.deviceModel || '',
        s.activeDeviceId || '',
        s.isInsideCampus !== false,
      ]
    );
  }

  // 3. Outings
  const today = new Date().toISOString().slice(0, 10);
  for (const o of data.outings || []) {
    await client.query(
      `INSERT INTO outings (
         id, registration_id, barcode, usn, student_name, room_number, hostel_block,
         outing_type, out_date, out_time, expected_in_time,
         check_out_time, check_out_timestamp, check_out_gate, check_out_guard,
         check_in_time, check_in_gate, check_in_guard,
         destination, purpose, contact_number, emergency_contact, applied_at,
         status, outpass_token, qr_code_value, is_govt_holiday_outing, movement_history, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28::jsonb,NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         check_out_time = EXCLUDED.check_out_time,
         check_out_timestamp = EXCLUDED.check_out_timestamp,
         check_out_gate = EXCLUDED.check_out_gate,
         check_out_guard = EXCLUDED.check_out_guard,
         check_in_time = EXCLUDED.check_in_time,
         check_in_gate = EXCLUDED.check_in_gate,
         check_in_guard = EXCLUDED.check_in_guard,
         status = EXCLUDED.status,
         movement_history = EXCLUDED.movement_history,
         updated_at = NOW()`,
      [
        o.id,
        o.registrationId || `REG-${o.id}`,
        o.barcode || `*REG-${o.id}*`,
        String(o.usn).toUpperCase(),
        o.studentName || '',
        o.roomNumber || '',
        o.hostelBlock || '',
        o.outingType || 'Regular Outing',
        safeDate(o.outDate, today),
        o.outTime || '09:00 AM',
        o.expectedInTime || '04:00 PM',
        o.checkOutTime || null,
        o.checkOutTimestamp || null,
        o.checkOutGate || null,
        o.checkOutGuard || null,
        o.checkInTime || null,
        o.checkInGate || null,
        o.checkInGuard || null,
        o.destination || '',
        o.purpose || '',
        o.contactNumber || '',
        o.emergencyContact || '',
        o.appliedAt || '',
        o.status || 'Outpass Generated',
        o.outpassToken || o.id,
        o.qrCodeValue || null,
        Boolean(o.isGovtHolidayOuting),
        JSON.stringify(o.movementHistory || []),
      ]
    );
  }

  // 4. Leaves
  for (const l of data.leaves || []) {
    await client.query(
      `INSERT INTO leaves (
         id, registration_id, barcode, usn, student_name, room_number,
         leave_type, start_date, end_date, start_session, return_session,
         departure_time, expected_return_time, total_days, charged_days,
         reason, destination, applied_date, status, gate_token, token_generated_at,
         is_govt_holiday, holiday_name, is_auto_approved, is_emergency,
         is_duplicate_coupon, is_compensation_pass, duplicate_coupon_number, compensation_pass_number,
         medical_document_uri, medical_document_name, remarks,
         check_in_time, check_in_gate, check_in_guard,
         approval_steps, movement_history, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36::jsonb,$37::jsonb,NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         total_days = EXCLUDED.total_days,
         charged_days = EXCLUDED.charged_days,
         status = EXCLUDED.status,
         gate_token = EXCLUDED.gate_token,
         token_generated_at = EXCLUDED.token_generated_at,
         check_in_time = EXCLUDED.check_in_time,
         check_in_gate = EXCLUDED.check_in_gate,
         check_in_guard = EXCLUDED.check_in_guard,
         approval_steps = EXCLUDED.approval_steps,
         movement_history = EXCLUDED.movement_history,
         updated_at = NOW()`,
      [
        l.id,
        l.registrationId || `REG-${l.id}`,
        l.barcode || `*REG-${l.id}*`,
        String(l.usn).toUpperCase(),
        l.studentName || '',
        l.roomNumber || '',
        l.leaveType || 'Home Visit',
        safeDate(l.startDate, today),
        safeDate(l.endDate, safeDate(l.startDate, today)),
        l.startSession || 'Morning',
        l.returnSession || 'Morning',
        l.departureTime || null,
        l.expectedReturnTime || null,
        Math.max(Number(l.totalDays) || 1, 0.5),
        Math.max(Number(l.chargedDays) || 0, 0),
        l.reason || '',
        l.destination || '',
        safeDate(l.appliedDate, today),
        l.status || 'Pending',
        l.gateToken || null,
        safeIso(l.tokenGeneratedAt),
        Boolean(l.isGovtHoliday),
        l.holidayName || '',
        Boolean(l.isAutoApproved),
        Boolean(l.isEmergency),
        Boolean(l.isDuplicateCoupon),
        Boolean(l.isCompensationPass),
        l.duplicateCouponNumber || null,
        l.compensationPassNumber || null,
        l.medicalDocumentUri || null,
        l.medicalDocumentName || null,
        l.remarks || null,
        l.checkInTime || null,
        l.checkInGate || null,
        l.checkInGuard || null,
        JSON.stringify(l.approvalSteps || []),
        JSON.stringify(l.movementHistory || []),
      ]
    );
  }

  // 5. Grievances
  for (const g of data.grievances || []) {
    await client.query(
      `INSERT INTO grievances (
         id, usn, room_number, category, title, description, photo_uri,
         urgency, status, assigned_to, admin_remark, created_at_text
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         assigned_to = EXCLUDED.assigned_to,
         admin_remark = EXCLUDED.admin_remark`,
      [
        g.id,
        String(g.usn || '').toUpperCase(),
        g.roomNumber || '',
        g.category || 'General',
        g.title || null,
        g.description || '',
        g.photoUri || null,
        g.urgency || 'Medium',
        g.status || 'Submitted',
        g.assignedTo || null,
        g.adminRemark || null,
        g.createdAt || null,
      ]
    );
  }

  // 6. Mess Ratings
  for (const m of data.messRatings || []) {
    await client.query(
      `INSERT INTO mess_ratings (
         id, usn, student_name, room_number, meal_type, rating, feedback, photo_uri, date, created_at_text
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [
        m.id,
        String(m.usn || '').toUpperCase(),
        m.studentName || '',
        m.roomNumber || '',
        m.mealType || 'Lunch',
        Math.min(Math.max(Math.round(Number(m.rating) || 5), 1), 5),
        m.feedback || '',
        m.photoUri || null,
        safeDate(m.date, today),
        m.createdAt || null,
      ]
    );
  }

  // 7. Notifications
  for (const n of data.notifications || []) {
    await client.query(
      `INSERT INTO notifications (id, usn, title, message, timestamp, type, severity, read)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET read = EXCLUDED.read`,
      [
        n.id,
        String(n.usn || '').toUpperCase(),
        n.title || '',
        n.message || '',
        n.timestamp || '',
        n.type || null,
        n.severity || null,
        Boolean(n.read),
      ]
    );
  }

  // 8. AO Petitions
  for (const p of data.aoPetitions || []) {
    await client.query(
      `INSERT INTO ao_petitions (
         id, usn, student_name, room_number, hostel_block, type, reason,
         requested_date, expected_payment_date, reduction_days, purpose,
         target_semester, status, ao_remarks, approved_date,
         certificate_ref_number, dispatched_document_title
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         ao_remarks = EXCLUDED.ao_remarks,
         approved_date = EXCLUDED.approved_date,
         certificate_ref_number = EXCLUDED.certificate_ref_number,
         dispatched_document_title = EXCLUDED.dispatched_document_title`,
      [
        p.id,
        String(p.usn || '').toUpperCase(),
        p.studentName || '',
        p.roomNumber || '',
        p.hostelBlock || '',
        p.type || 'Fees Delay Permission',
        p.reason || '',
        safeDate(p.requestedDate, today),
        safeDate(p.expectedPaymentDate, null),
        p.reductionDays !== undefined ? Number(p.reductionDays) : null,
        p.purpose || null,
        p.targetSemester !== undefined ? Number(p.targetSemester) : null,
        p.status || 'Pending AO Approval',
        p.aoRemarks || null,
        safeDate(p.approvedDate, null),
        p.certificateRefNumber || null,
        p.dispatchedDocumentTitle || null,
      ]
    );
  }

  // 9. Academics
  for (const a of data.academics || []) {
    await client.query(
      `INSERT INTO academics (semester, academic_year, sgpa, cgpa, overall_attendance, subjects, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,NOW())
       ON CONFLICT (semester) DO UPDATE SET
         academic_year = EXCLUDED.academic_year,
         sgpa = EXCLUDED.sgpa,
         cgpa = EXCLUDED.cgpa,
         overall_attendance = EXCLUDED.overall_attendance,
         subjects = EXCLUDED.subjects,
         updated_at = NOW()`,
      [
        Math.min(Math.max(Number(a.semester) || 1, 1), 8),
        a.academicYear || '',
        Number(a.sgpa) || 0,
        Number(a.cgpa) || 0,
        Number(a.overallAttendance) || 0,
        JSON.stringify(a.subjects || []),
      ]
    );
  }

  // 10. Health Logs
  for (const h of data.healthLogs || []) {
    await client.query(
      `INSERT INTO health_logs (
         id, usn, student_name, room_number, hostel_block, date, status,
         location, hospital_name, symptoms_or_diagnosis, doctor_name,
         prescribed_medicines, guardian_intimated, check_in_time, check_out_time,
         recorded_by_warden, remarks
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         location = EXCLUDED.location,
         hospital_name = EXCLUDED.hospital_name,
         check_out_time = EXCLUDED.check_out_time,
         remarks = EXCLUDED.remarks`,
      [
        h.id,
        String(h.usn || '').toUpperCase(),
        h.studentName || '',
        h.roomNumber || '',
        h.hostelBlock || '',
        safeDate(h.date, today),
        h.status || 'Resting in Health Room',
        h.location || '',
        h.hospitalName || null,
        h.symptomsOrDiagnosis || '',
        h.doctorName || '',
        h.prescribedMedicines || '',
        Boolean(h.guardianIntimated),
        h.checkInTime || '',
        h.checkOutTime || null,
        h.recordedByWarden || '',
        h.remarks || '',
      ]
    );
  }

  // 11. Blocked Students (exact sync so unlocked students are removed)
  const blockedUsns = (data.blockedStudents || []).map((b) => String(b.usn).toUpperCase());
  if (blockedUsns.length === 0) {
    await client.query('DELETE FROM blocked_students');
  } else {
    await client.query('DELETE FROM blocked_students WHERE NOT (usn = ANY($1::text[]))', [blockedUsns]);
  }
  for (const b of data.blockedStudents || []) {
    await client.query(
      `INSERT INTO blocked_students (usn, name, room_number, hostel_block, branch, reason, blocked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (usn) DO UPDATE SET
         reason = EXCLUDED.reason,
         blocked_at = EXCLUDED.blocked_at`,
      [
        String(b.usn).toUpperCase(),
        b.name || b.usn,
        b.roomNumber || '',
        b.hostelBlock || '',
        b.branch || '',
        b.reason || '',
        b.blockedAt || '',
      ]
    );
  }

  // 12. Gate Logs (append-only)
  for (const g of data.gateLogs || []) {
    await client.query(
      `INSERT INTO gate_logs (
         id, registration_id, barcode, usn, student_name, room_number,
         type, destination, action, timestamp, station, guard_name, remarks, is_late
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO NOTHING`,
      [
        g.id,
        g.registrationId || '',
        g.barcode || '',
        String(g.usn || '').toUpperCase(),
        g.studentName || '',
        g.roomNumber || '',
        g.type || 'Outing',
        g.destination || '',
        g.action === 'Check In' ? 'Check In' : 'Check Out',
        g.timestamp || '',
        g.station || '',
        g.guardName || '',
        g.remarks || '',
        Boolean(g.isLate),
      ]
    );
  }

  // 13. Vehicle Bookings
  for (const v of data.vehicleBookings || []) {
    await client.query(
      `INSERT INTO vehicle_bookings (
         id, booking_token, usn, student_name, room_number, contact_number,
         destination, vehicle_type, departure_time, departure_date,
         pickup_point, driver_name, driver_contact, vehicle_plate,
         seat_number, reason, status, booked_at, is_health_care_emergency
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
      [
        v.id,
        v.bookingToken,
        String(v.usn || '').toUpperCase(),
        v.studentName || '',
        v.roomNumber || '',
        v.contactNumber || '',
        v.destination || 'Health Center',
        v.vehicleType || 'Eeco',
        v.departureTime || '09:30 AM',
        safeDate(v.departureDate, today),
        v.pickupPoint || '',
        v.driverName || '',
        v.driverContact || '',
        v.vehiclePlate || '',
        Math.max(Number(v.seatNumber) || 1, 1),
        v.reason || '',
        v.status || 'Confirmed',
        v.bookedAt || '',
        Boolean(v.isHealthCareEmergency),
      ]
    );
  }

  // 14. Audit Logs (append-only)
  for (const a of data.auditLogs || []) {
    await client.query(
      `INSERT INTO audit_logs (id, timestamp, actor, role, action, target_type, target_id, outcome, ip, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [
        a.id,
        safeIso(a.timestamp) || new Date().toISOString(),
        String(a.actor || 'system').slice(0, 160),
        String(a.role || 'system').slice(0, 40),
        String(a.action || 'UNKNOWN').slice(0, 100),
        a.targetType || null,
        a.targetId || null,
        a.outcome === 'DENIED' || a.outcome === 'FAILURE' ? a.outcome : 'SUCCESS',
        a.ip || null,
        a.details || null,
      ]
    );
  }

  // 15. Device Reset Requests (stored cleanly in app_state JSONB)
  if (Array.isArray(data.deviceResetRequests)) {
    await client.query(
      `INSERT INTO app_state (key, value, updated_at)
       VALUES ('device_reset_requests', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(data.deviceResetRequests)]
    );
  }
}

async function getStudentAuthPg(usn) {
  const { rows } = await getPool().query(
    'SELECT usn, email, name, password_hash FROM student_auth WHERE usn = $1 LIMIT 1',
    [String(usn).toUpperCase()]
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return { usn: r.usn, email: r.email, name: r.name, role: 'Student', passwordHash: r.password_hash };
}

async function getStudentAuthByEmailPg(email) {
  const { rows } = await getPool().query(
    'SELECT usn, email, name, password_hash FROM student_auth WHERE LOWER(email) = $1 LIMIT 1',
    [String(email).trim().toLowerCase()]
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return { usn: r.usn, email: r.email, name: r.name, role: 'Student', passwordHash: r.password_hash };
}

async function upsertStudentAuthPg({ usn, email, name, passwordHash }) {
  await getPool().query(
    `INSERT INTO student_auth (usn, email, name, password_hash, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (usn) DO UPDATE SET
       email = EXCLUDED.email,
       name = EXCLUDED.name,
       password_hash = EXCLUDED.password_hash,
       updated_at = NOW()`,
    [String(usn).toUpperCase(), String(email).toLowerCase(), String(name), String(passwordHash)]
  );
}

async function deleteStudentAuthPg(usn) {
  await getPool().query('DELETE FROM student_auth WHERE usn = $1', [String(usn).toUpperCase()]);
}

async function getAdminAuthPg(email) {
  const { rows } = await getPool().query(
    'SELECT role, role_name, admin_name, department, email, password_hash FROM admin_auth WHERE email = $1 LIMIT 1',
    [String(email).toLowerCase()]
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    role: r.role,
    roleName: r.role_name,
    adminName: r.admin_name,
    department: r.department,
    email: r.email,
    passwordHash: r.password_hash,
  };
}

async function revokeTokenPg(jti, expiresAtMs) {
  await getPool().query(
    'INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING',
    [jti, new Date(expiresAtMs).toISOString()]
  );
  // opportunistic cleanup of expired JTIs
  await getPool().query('DELETE FROM revoked_tokens WHERE expires_at <= NOW()');
}

async function isTokenRevokedPg(jti) {
  const { rows } = await getPool().query(
    'SELECT 1 FROM revoked_tokens WHERE jti = $1 AND expires_at > NOW() LIMIT 1',
    [jti]
  );
  return rows.length > 0;
}

async function getPgHealth() {
  const start = Date.now();
  try {
    await getPool().query('SELECT 1');
    return {
      healthy: true,
      engine: 'postgresql',
      latencyMs: Date.now() - start,
      lastCheckedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      healthy: false,
      engine: 'postgresql',
      error: err.message,
      lastCheckedAt: new Date().toISOString(),
    };
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  isPostgresConfigured,
  getPool,
  initPostgres,
  withTransaction,
  readSnapshot,
  writeSnapshot,
  getStudentAuthPg,
  getStudentAuthByEmailPg,
  upsertStudentAuthPg,
  deleteStudentAuthPg,
  getAdminAuthPg,
  revokeTokenPg,
  isTokenRevokedPg,
  getPgHealth,
  closePool,
  ADVISORY_LOCK_KEY,
};
