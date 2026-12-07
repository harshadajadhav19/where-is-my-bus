const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());
app.use(express.json());

/* ---------- file upload (fee receipt photos) ---------- */
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) =>
      cb(null, Date.now() + '-' + String(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_'))
  }),
  limits: { fileSize: 15 * 1024 * 1024 }
});

app.use('/uploads', express.static(UPLOAD_DIR));

const SECRET = 'change_this_secret_later';
const DB_HOST = 'localhost';
const DB_USER = 'busapp';
const DB_PASSWORD = 'Bus@12345'; // <-- tuza MySQL password ithe tak
const DB_NAME = 'where_is_my_bus_db';

const ROLES = ['STUDENT', 'PARENT', 'DRIVER', 'COORDINATOR', 'STAFF', 'ADMIN'];

let pool;
const q = async (sql, params = []) => {
  const [rows] = await pool.query(sql, params);
  return rows;
};

/* ---------- helpers ---------- */
const fmt = d =>
  new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const fix = v => {
  if (v instanceof Date) return fmt(v);
  if (Array.isArray(v)) return v.map(fix);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = fix(v[k]);
    return o;
  }
  return v;
};

const ok = (res, payload = {}) => res.json(fix({ success: true, ...payload }));
const fail = (res, code, message) => res.status(code).json({ success: false, message });
const wrap = fn => (req, res) =>
  fn(req, res).catch(err => {
    console.error(err);
    res.status(500).json({ success: false, message: 'Server error. Please try again.' });
  });

const normPhone = p => String(p || '').replace(/\D/g, '').slice(-10);

const publicUser = u => ({
  id: u.id,
  role: u.role,
  full_name: u.full_name,
  email: u.email,
  phone: u.phone
});

const haversineKm = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const auth = roles => (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return fail(res, 401, 'Please login first.');
  try {
    const p = jwt.verify(token, SECRET);
    if (roles && !roles.includes(p.role)) return fail(res, 403, 'You are not allowed to do this.');
    req.user = p;
    next();
  } catch (e) {
    return fail(res, 401, 'Session expired. Please login again.');
  }
};

const audit = (userId, action, targetType, targetId, details) =>
  q('INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details) VALUES (?,?,?,?,?)', [
    userId,
    action,
    targetType,
    targetId || null,
    details
  ]);

const notify = async (ids, n) => {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return;
  const { title, message, type = 'GENERAL', bus_id = null, trip_id = null } = n;
  await pool.query('INSERT INTO notifications (user_id, bus_id, trip_id, title, message, type) VALUES ?', [
    uniq.map(id => [id, bus_id, trip_id, title, message, type])
  ]);
};

const adminIds = async () => (await q("SELECT id FROM users WHERE role='ADMIN'")).map(r => r.id);

const riderIds = async busId => {
  const a = await q("SELECT user_id AS id FROM student_profiles WHERE assigned_bus_id=? AND fee_status='APPROVED'", [busId]);
  const b = await q("SELECT user_id AS id FROM staff_profiles WHERE assigned_bus_id=? AND transport_status='APPROVED'", [busId]);
  const c = await q(
    `SELECT DISTINCT u.id FROM users u JOIN student_profiles s ON s.parent_phone=u.phone
     WHERE u.role='PARENT' AND s.assigned_bus_id=? AND s.fee_status='APPROVED'`,
    [busId]
  );
  return [...a, ...b, ...c].map(r => r.id);
};

async function getBus(busId) {
  if (!busId) return null;
  const rows = await q(
    `SELECT b.*, d.full_name AS driver_name, d.phone AS driver_phone,
            c.full_name AS coordinator_name, c.phone AS coordinator_phone, r.route_name
     FROM buses b
     LEFT JOIN users d ON d.id=b.driver_user_id
     LEFT JOIN users c ON c.id=b.coordinator_user_id
     LEFT JOIN routes r ON r.id=b.route_id
     WHERE b.id=?`,
    [busId]
  );
  if (!rows[0]) return null;
  const t = await q("SELECT id FROM trips WHERE bus_id=? AND status='ACTIVE' LIMIT 1", [busId]);
  return { ...rows[0], is_trip_active: t.length > 0 };
}

async function getRoute(routeId) {
  if (!routeId) return null;
  const rows = await q('SELECT * FROM routes WHERE id=?', [routeId]);
  if (!rows[0]) return null;
  const stops = await q('SELECT * FROM route_stops WHERE route_id=? ORDER BY stop_order', [routeId]);
  return { ...rows[0], stops };
}

async function getActiveTrip(busId) {
  if (!busId) return null;
  const rows = await q("SELECT * FROM trips WHERE bus_id=? AND status='ACTIVE' ORDER BY id DESC LIMIT 1", [busId]);
  return rows[0] || null;
}

const matchStop = (stops, text) => {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return null;
  return (
    stops.find(s => {
      const n = s.stop_name.toLowerCase();
      return n.includes(t) || t.includes(n);
    }) || null
  );
};

const etaFor = (trip, route, pickup) => {
  const none = { etaMinutes: null, distanceKm: null };
  if (!trip || !route || trip.current_lat == null) return none;
  const stop = matchStop(route.stops, pickup);
  if (!stop) return none;
  const d = haversineKm(trip.current_lat, trip.current_lng, stop.latitude, stop.longitude);
  return { etaMinutes: Math.max(1, Math.round((d / 30) * 60)), distanceKm: Number(d.toFixed(1)) };
};

const approachNotified = new Set();

/* ---------- database setup ---------- */
async function initDb() {
  const conn = await mysql.createConnection({ host: DB_HOST, user: DB_USER, password: DB_PASSWORD });
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
  await conn.end();

  pool = mysql.createPool({
    host: DB_HOST,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    decimalNumbers: true
  });

  const tables = [
    `CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      role VARCHAR(20) NOT NULL,
      full_name VARCHAR(150) NOT NULL,
      email VARCHAR(150) NOT NULL UNIQUE,
      phone VARCHAR(15) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      extra TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS routes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      route_name VARCHAR(200) NOT NULL,
      start_point VARCHAR(200) NULL,
      end_point VARCHAR(200) NULL,
      distance_km DOUBLE DEFAULT 0,
      is_active TINYINT DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS route_stops (
      id INT AUTO_INCREMENT PRIMARY KEY,
      route_id INT NOT NULL,
      stop_name VARCHAR(200) NOT NULL,
      stop_order INT NOT NULL,
      latitude DOUBLE NOT NULL,
      longitude DOUBLE NOT NULL,
      eta_from_start_mins INT DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS buses (
      id INT AUTO_INCREMENT PRIMARY KEY,
      bus_number VARCHAR(30) NOT NULL UNIQUE,
      capacity INT DEFAULT 50,
      model VARCHAR(100) NULL,
      is_active TINYINT DEFAULT 1,
      driver_user_id INT NULL,
      coordinator_user_id INT NULL,
      route_id INT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS student_profiles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL UNIQUE,
      pickup_point VARCHAR(200) NULL,
      drop_location VARCHAR(200) NULL,
      parent_phone VARCHAR(15) NULL,
      assigned_bus_id INT NULL,
      assigned_route_id INT NULL,
      fee_status VARCHAR(10) DEFAULT 'PENDING',
      rejection_reason VARCHAR(255) NULL
    )`,
    `CREATE TABLE IF NOT EXISTS staff_profiles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL UNIQUE,
      pickup_point VARCHAR(200) NULL,
      drop_location VARCHAR(200) NULL,
      assigned_bus_id INT NULL,
      assigned_route_id INT NULL,
      transport_status VARCHAR(10) DEFAULT 'PENDING',
      salary_deduction_consent TINYINT DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS fee_receipts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_profile_id INT NOT NULL,
      receipt_url VARCHAR(255) NULL,
      receipt_original_name VARCHAR(255) NULL,
      amount DOUBLE NOT NULL,
      term_semester VARCHAR(100) NULL,
      status VARCHAR(10) DEFAULT 'PENDING',
      reviewed_by_admin_id INT NULL,
      rejection_reason VARCHAR(255) NULL,
      reviewed_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS trips (
      id INT AUTO_INCREMENT PRIMARY KEY,
      bus_id INT NOT NULL,
      started_by_user_id INT NOT NULL,
      controller_role VARCHAR(20) NOT NULL,
      status VARCHAR(12) DEFAULT 'ACTIVE',
      current_lat DOUBLE NULL,
      current_lng DOUBLE NULL,
      current_speed DOUBLE DEFAULT 0,
      started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      ended_at DATETIME NULL,
      last_updated DATETIME NULL
    )`,
    `CREATE TABLE IF NOT EXISTS trip_permissions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      bus_id INT NOT NULL,
      coordinator_user_id INT NOT NULL,
      is_permitted TINYINT DEFAULT 0,
      UNIQUE KEY uq_perm (bus_id, coordinator_user_id)
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      bus_id INT NULL,
      trip_id INT NULL,
      title VARCHAR(200) NOT NULL,
      message VARCHAR(500) NOT NULL,
      type VARCHAR(30) DEFAULT 'GENERAL',
      is_read TINYINT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS lost_found (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      bus_id INT NULL,
      type VARCHAR(10) NOT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT NULL,
      item_date VARCHAR(20) NULL,
      photo_url VARCHAR(255) NULL,
      status VARCHAR(10) DEFAULT 'OPEN',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS breakdown_reports (
      id INT AUTO_INCREMENT PRIMARY KEY,
      trip_id INT NULL,
      bus_id INT NOT NULL,
      driver_user_id INT NOT NULL,
      description TEXT NOT NULL,
      latitude DOUBLE NULL,
      longitude DOUBLE NULL,
      status VARCHAR(15) DEFAULT 'REPORTED',
      reported_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      actor_user_id INT NULL,
      action VARCHAR(60) NOT NULL,
      target_type VARCHAR(60) NOT NULL,
      target_id INT NULL,
      details TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`
  ];
  for (const sql of tables) await pool.query(sql);
  console.log('MySQL connected. All tables are ready.');
}

/* ---------- AUTH ---------- */
app.get('/api/health', (req, res) => res.json({ success: true }));

app.post(
  '/api/auth/register',
  wrap(async (req, res) => {
    const {
      role, full_name, email, phone, password,
      pickup_point, drop_location, parent_phone,
      salary_deduction_consent, license_number, department
    } = req.body;

    if (!ROLES.includes(role)) return fail(res, 400, 'Invalid role.');
    if (!full_name || !email || !phone || !password) return fail(res, 400, 'All basic details are required.');

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPhone = normPhone(phone);
    if (cleanPhone.length !== 10) return fail(res, 400, 'Enter a valid 10-digit mobile number.');
    if (String(password).length < 6) return fail(res, 400, 'Password must be at least 6 characters.');

    if (role === 'ADMIN') {
      const a = await q("SELECT id FROM users WHERE role='ADMIN' LIMIT 1");
      if (a.length) return fail(res, 403, 'An Admin account already exists. Only one Admin is allowed.');
    }

    const dup = await q('SELECT email, phone FROM users WHERE email=? OR phone=?', [cleanEmail, cleanPhone]);
    if (dup.length) {
      return fail(res, 409, dup.some(u => u.email === cleanEmail)
        ? 'This email is already registered.'
        : 'This mobile number is already registered.');
    }

    const hash = await bcrypt.hash(String(password), 10);
    const ins = await q(
      'INSERT INTO users (role, full_name, email, phone, password_hash, extra) VALUES (?,?,?,?,?,?)',
      [role, String(full_name).trim(), cleanEmail, cleanPhone, hash,
        JSON.stringify({ license_number: license_number || '', department: department || '' })]
    );
    const userId = ins.insertId;

    if (role === 'STUDENT') {
      await q(
        'INSERT INTO student_profiles (user_id, pickup_point, drop_location, parent_phone) VALUES (?,?,?,?)',
        [userId, pickup_point || '', drop_location || '', normPhone(parent_phone)]
      );
    }
    if (role === 'STAFF') {
      await q(
        'INSERT INTO staff_profiles (user_id, pickup_point, drop_location, salary_deduction_consent) VALUES (?,?,?,?)',
        [userId, pickup_point || '', drop_location || '', salary_deduction_consent === false ? 0 : 1]
      );
      await notify(await adminIds(), {
        title: 'New Staff Transport Request',
        message: `${String(full_name).trim()} registered for staff transport. Please review.`,
        type: 'GENERAL'
      });
    }

    const user = { id: userId, role, full_name: String(full_name).trim(), email: cleanEmail, phone: cleanPhone };
    const token = jwt.sign({ id: userId, role }, SECRET, { expiresIn: '7d' });
    ok(res, { message: 'Registered successfully', token, user });
  })
);

app.post(
  '/api/auth/login',
  wrap(async (req, res) => {
    const { role, identifier, password } = req.body;
    if (!identifier || !password) return fail(res, 400, 'Email/mobile and password are required.');

    const ident = String(identifier).trim().toLowerCase();
    const key = ident.includes('@') ? ident : normPhone(ident);
    const rows = await q('SELECT * FROM users WHERE email=? OR phone=?', [key, key]);
    const user = rows[0];

    if (!user || !(await bcrypt.compare(String(password), user.password_hash))) {
      return fail(res, 401, 'Invalid email/mobile or password.');
    }
    if (role && user.role !== role) {
      return fail(res, 403, `This account is registered as ${user.role}. Please select the ${user.role} role.`);
    }

    const token = jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '7d' });
    ok(res, { token, user: publicUser(user) });
  })
);

/* ---------- STUDENT ---------- */
app.get(
  '/api/student/dashboard',
  auth(['STUDENT']),
  wrap(async (req, res) => {
    const [student] = await q('SELECT id, role, full_name, email, phone FROM users WHERE id=?', [req.user.id]);
    const [profile] = await q('SELECT * FROM student_profiles WHERE user_id=?', [req.user.id]);
    if (!profile) return fail(res, 404, 'Student profile not found.');

    const bus = await getBus(profile.assigned_bus_id);
    const route = bus ? await getRoute(bus.route_id) : null;
    const receipts = await q('SELECT * FROM fee_receipts WHERE student_profile_id=? ORDER BY id DESC', [profile.id]);
    const activeTrip = bus ? await getActiveTrip(bus.id) : null;
    const eta = etaFor(activeTrip, route, profile.pickup_point);

    ok(res, {
      data: {
        student, profile, bus, route, receipts, activeTrip,
        etaMinutes: eta.etaMinutes,
        distanceToPickupKm: eta.distanceKm,
        canTrackBus: profile.fee_status === 'APPROVED' && !!bus
      }
    });
  })
);

app.post(
  ['/api/student/receipt', '/api/student/receipts'],
  auth(['STUDENT']),
  (req, res, next) => {
    upload.single('receipt')(req, res, (err) => {
      if (err) {
        return fail(res, 400, err.message || 'Error processing receipt photo upload.');
      }
      next();
    });
  },
  wrap(async (req, res) => {
    const { amount, term_semester, receipt_original_name } = req.body;
    if (!amount || Number(amount) <= 0) return fail(res, 400, 'Enter a valid amount.');

    const [profile] = await q('SELECT * FROM student_profiles WHERE user_id=?', [req.user.id]);
    if (!profile) return fail(res, 404, 'Student profile not found.');

    const name = req.file ? req.file.originalname : receipt_original_name || 'fee_receipt';
    const url = req.file ? '/uploads/' + req.file.filename : '/uploads/' + name;
    const ins = await q(
      'INSERT INTO fee_receipts (student_profile_id, receipt_url, receipt_original_name, amount, term_semester) VALUES (?,?,?,?,?)',
      [profile.id, url, name, Number(amount), term_semester || '']
    );
    await q("UPDATE student_profiles SET fee_status='PENDING', rejection_reason=NULL WHERE id=?", [profile.id]);

    const [u] = await q('SELECT full_name FROM users WHERE id=?', [req.user.id]);
    await notify(await adminIds(), {
      title: 'New Fee Receipt',
      message: `${u.full_name} submitted a bus fee receipt of ₹${Number(amount)}. Please review.`,
      type: 'FEE_STATUS'
    });

    ok(res, { receipt_id: ins.insertId });
  })
);

/* ---------- STAFF ---------- */
app.get(
  '/api/staff/dashboard',
  auth(['STAFF']),
  wrap(async (req, res) => {
    const [staff] = await q('SELECT id, role, full_name, email, phone FROM users WHERE id=?', [req.user.id]);
    const [profile] = await q('SELECT * FROM staff_profiles WHERE user_id=?', [req.user.id]);
    if (!profile) return fail(res, 404, 'Staff profile not found.');

    const bus = await getBus(profile.assigned_bus_id);
    const route = bus ? await getRoute(bus.route_id) : null;
    const activeTrip = bus ? await getActiveTrip(bus.id) : null;
    const eta = etaFor(activeTrip, route, profile.pickup_point);

    ok(res, {
      data: {
        staff, profile, bus, route, activeTrip,
        etaMinutes: eta.etaMinutes,
        distanceToPickupKm: eta.distanceKm,
        canTrackBus: profile.transport_status === 'APPROVED' && !!bus
      }
    });
  })
);

/* ---------- PARENT ---------- */
app.get(
  '/api/parent/dashboard',
  auth(['PARENT']),
  wrap(async (req, res) => {
    const [parent] = await q('SELECT id, role, full_name, email, phone FROM users WHERE id=?', [req.user.id]);
    const kids = await q(
      `SELECT sp.*, u.full_name AS student_name, u.phone AS student_phone
       FROM student_profiles sp JOIN users u ON u.id=sp.user_id WHERE sp.parent_phone=?`,
      [parent.phone]
    );

    const children = [];
    for (const k of kids) {
      const bus = await getBus(k.assigned_bus_id);
      const route = bus ? await getRoute(bus.route_id) : null;
      const activeTrip = bus ? await getActiveTrip(bus.id) : null;
      const eta = etaFor(activeTrip, route, k.pickup_point);
      children.push({
        student: { id: k.user_id, full_name: k.student_name, phone: k.student_phone },
        profile: k,
        bus,
        route,
        activeTrip,
        etaMinutes: eta.etaMinutes,
        distanceToPickupKm: eta.distanceKm
      });
    }
    ok(res, { data: { parent, children } });
  })
);

/* ---------- DRIVER ---------- */
app.get(
  '/api/driver/dashboard',
  auth(['DRIVER']),
  wrap(async (req, res) => {
    const [driver] = await q('SELECT id, role, full_name, email, phone, extra FROM users WHERE id=?', [req.user.id]);
    const rows = await q('SELECT id FROM buses WHERE driver_user_id=? LIMIT 1', [req.user.id]);
    const bus = rows[0] ? await getBus(rows[0].id) : null;
    const route = bus ? await getRoute(bus.route_id) : null;
    const activeTrip = bus ? await getActiveTrip(bus.id) : null;
    ok(res, { data: { driver, bus, route, activeTrip } });
  })
);

/* ---------- helpers for trips ---------- */
const busOfUser = async user => {
  const col = user.role === 'DRIVER' ? 'driver_user_id' : 'coordinator_user_id';
  const rows = await q(`SELECT id FROM buses WHERE ${col}=? AND is_active=1 LIMIT 1`, [user.id]);
  return rows[0] ? getBus(rows[0].id) : null;
};

const checkApproach = async (trip, bus, lat, lng) => {
  const route = await getRoute(bus.route_id);
  if (!route) return;
  const riders = [
    ...(await q("SELECT user_id, pickup_point FROM student_profiles WHERE assigned_bus_id=? AND fee_status='APPROVED'", [bus.id])),
    ...(await q("SELECT user_id, pickup_point FROM staff_profiles WHERE assigned_bus_id=? AND transport_status='APPROVED'", [bus.id]))
  ];
  for (const r of riders) {
    const stop = matchStop(route.stops, r.pickup_point);
    if (!stop) continue;
    const d = haversineKm(lat, lng, stop.latitude, stop.longitude);
    const key = `${trip.id}:${r.user_id}`;
    if (d <= 1 && !approachNotified.has(key)) {
      approachNotified.add(key);
      await notify([r.user_id], {
        title: 'Bus is near!',
        message: `Bus ${bus.bus_number} is about ${Math.max(1, Math.round((d / 30) * 60))} min away from ${stop.stop_name}.`,
        type: 'BUS_APPROACHING',
        bus_id: bus.id,
        trip_id: trip.id
      });
    }
  }
};

/* ---------- COORDINATOR ---------- */
app.get(
  '/api/coordinator/dashboard',
  auth(['COORDINATOR']),
  wrap(async (req, res) => {
    const [coordinator] = await q('SELECT id, role, full_name, email, phone, extra FROM users WHERE id=?', [req.user.id]);
    const bus = await busOfUser(req.user);
    const route = bus ? await getRoute(bus.route_id) : null;
    const activeTrip = bus ? await getActiveTrip(bus.id) : null;
    let canStartTrip = false;
    if (bus) {
      const p = await q('SELECT is_permitted FROM trip_permissions WHERE bus_id=? AND coordinator_user_id=?', [bus.id, req.user.id]);
      canStartTrip = !!(p[0] && p[0].is_permitted);
    }
    ok(res, { data: { coordinator, bus, route, activeTrip, canStartTrip } });
  })
);

/* ---------- TRIPS (DRIVER / COORDINATOR) ---------- */
app.post(
  '/api/trip/start',
  auth(['DRIVER', 'COORDINATOR']),
  wrap(async (req, res) => {
    const bus = await busOfUser(req.user);
    if (!bus) return fail(res, 404, 'No bus is assigned to you.');

    if (req.user.role === 'COORDINATOR') {
      const p = await q('SELECT is_permitted FROM trip_permissions WHERE bus_id=? AND coordinator_user_id=?', [bus.id, req.user.id]);
      if (!p[0] || !p[0].is_permitted) return fail(res, 403, 'Admin has not given you permission to start the trip.');
    }
    if (await getActiveTrip(bus.id)) return fail(res, 409, 'A trip is already active for this bus.');

    const ins = await q('INSERT INTO trips (bus_id, started_by_user_id, controller_role) VALUES (?,?,?)', [
      bus.id, req.user.id, req.user.role
    ]);
    await notify(await riderIds(bus.id), {
      title: 'Trip Started',
      message: `Bus ${bus.bus_number} has started its trip.`,
      type: 'TRIP_STARTED',
      bus_id: bus.id,
      trip_id: ins.insertId
    });
    await audit(req.user.id, 'TRIP_START', 'trip', ins.insertId, `Bus ${bus.bus_number}`);
    ok(res, { trip_id: ins.insertId });
  })
);

app.post(
  '/api/trip/location',
  auth(['DRIVER', 'COORDINATOR']),
  wrap(async (req, res) => {
    const { latitude, longitude, speed } = req.body;
    if (latitude == null || longitude == null) return fail(res, 400, 'Latitude and longitude are required.');

    const bus = await busOfUser(req.user);
    const trip = bus ? await getActiveTrip(bus.id) : null;
    if (!trip) return fail(res, 404, 'No active trip.');

    await q('UPDATE trips SET current_lat=?, current_lng=?, current_speed=?, last_updated=NOW() WHERE id=?', [
      Number(latitude), Number(longitude), Number(speed || 0), trip.id
    ]);
    await checkApproach(trip, bus, Number(latitude), Number(longitude));
    ok(res);
  })
);

app.post(
  '/api/trip/end',
  auth(['DRIVER', 'COORDINATOR']),
  wrap(async (req, res) => {
    const bus = await busOfUser(req.user);
    const trip = bus ? await getActiveTrip(bus.id) : null;
    if (!trip) return fail(res, 404, 'No active trip.');

    await q("UPDATE trips SET status='ENDED', ended_at=NOW() WHERE id=?", [trip.id]);
    for (const k of [...approachNotified]) if (k.startsWith(trip.id + ':')) approachNotified.delete(k);

    await notify(await riderIds(bus.id), {
      title: 'Trip Ended',
      message: `Bus ${bus.bus_number} has completed its trip.`,
      type: 'TRIP_ENDED',
      bus_id: bus.id,
      trip_id: trip.id
    });
    await audit(req.user.id, 'TRIP_END', 'trip', trip.id, `Bus ${bus.bus_number}`);
    ok(res);
  })
);

/* ---------- BREAKDOWN ---------- */
app.post(
  '/api/driver/breakdown',
  auth(['DRIVER']),
  wrap(async (req, res) => {
    const { description, latitude, longitude } = req.body;
    if (!description) return fail(res, 400, 'Please describe the problem.');

    const bus = await busOfUser(req.user);
    if (!bus) return fail(res, 404, 'No bus is assigned to you.');
    const trip = await getActiveTrip(bus.id);

    const ins = await q(
      'INSERT INTO breakdown_reports (trip_id, bus_id, driver_user_id, description, latitude, longitude) VALUES (?,?,?,?,?,?)',
      [trip ? trip.id : null, bus.id, req.user.id, description, latitude ?? null, longitude ?? null]
    );
    const ids = [...(await adminIds()), ...(await riderIds(bus.id))];
    if (bus.coordinator_user_id) ids.push(bus.coordinator_user_id);
    await notify(ids, {
      title: 'Bus Breakdown',
      message: `Bus ${bus.bus_number} reported a problem: ${String(description).slice(0, 300)}`,
      type: 'BREAKDOWN',
      bus_id: bus.id,
      trip_id: trip ? trip.id : null
    });
    ok(res, { report_id: ins.insertId });
  })
);

/* ---------- NOTIFICATIONS (all roles) ---------- */
app.get(
  '/api/notifications',
  auth(),
  wrap(async (req, res) => {
    const list = await q('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', [req.user.id]);
    const unread = list.filter(n => !n.is_read).length;
    ok(res, { data: list, unread });
  })
);

app.post(
  '/api/notifications/read',
  auth(),
  wrap(async (req, res) => {
    await q('UPDATE notifications SET is_read=1 WHERE user_id=?', [req.user.id]);
    ok(res);
  })
);

/* ---------- LOST & FOUND (all roles) ---------- */
app.get(
  '/api/lost-found',
  auth(),
  wrap(async (req, res) => {
    const rows = await q(
      `SELECT l.*, u.full_name AS posted_by, b.bus_number
       FROM lost_found l JOIN users u ON u.id=l.user_id LEFT JOIN buses b ON b.id=l.bus_id
       ORDER BY l.id DESC LIMIT 100`
    );
    ok(res, { data: rows });
  })
);

app.post(
  '/api/lost-found',
  auth(),
  wrap(async (req, res) => {
    const { type, title, description, item_date, bus_id, photo_url } = req.body;
    if (!['LOST', 'FOUND'].includes(type)) return fail(res, 400, 'Type must be LOST or FOUND.');
    if (!title) return fail(res, 400, 'Title is required.');

    const ins = await q(
      'INSERT INTO lost_found (user_id, bus_id, type, title, description, item_date, photo_url) VALUES (?,?,?,?,?,?,?)',
      [req.user.id, bus_id || null, type, title, description || '', item_date || '', photo_url || null]
    );
    ok(res, { id: ins.insertId });
  })
);

app.post(
  '/api/lost-found/:id/resolve',
  auth(),
  wrap(async (req, res) => {
    const rows = await q('SELECT * FROM lost_found WHERE id=?', [req.params.id]);
    if (!rows[0]) return fail(res, 404, 'Item not found.');
    if (rows[0].user_id !== req.user.id && req.user.role !== 'ADMIN') return fail(res, 403, 'You are not allowed to do this.');
    await q("UPDATE lost_found SET status='RESOLVED' WHERE id=?", [req.params.id]);
    ok(res);
  })
);

/* ---------- ADMIN ---------- */
app.get(
  '/api/admin/dashboard',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const count = async sql => (await q(sql))[0].c;
    const stats = {
      students: await count("SELECT COUNT(*) c FROM users WHERE role='STUDENT'"),
      parents: await count("SELECT COUNT(*) c FROM users WHERE role='PARENT'"),
      drivers: await count("SELECT COUNT(*) c FROM users WHERE role='DRIVER'"),
      coordinators: await count("SELECT COUNT(*) c FROM users WHERE role='COORDINATOR'"),
      staff: await count("SELECT COUNT(*) c FROM users WHERE role='STAFF'"),
      buses: await count('SELECT COUNT(*) c FROM buses'),
      activeTrips: await count("SELECT COUNT(*) c FROM trips WHERE status='ACTIVE'")
    };
    const pendingReceipts = await q(
      `SELECT fr.*, u.full_name AS student_name, sp.pickup_point
       FROM fee_receipts fr JOIN student_profiles sp ON sp.id=fr.student_profile_id JOIN users u ON u.id=sp.user_id
       WHERE fr.status='PENDING' ORDER BY fr.id DESC`
    );
    const pendingStaff = await q(
      `SELECT st.*, u.full_name, u.phone FROM staff_profiles st JOIN users u ON u.id=st.user_id
       WHERE st.transport_status='PENDING'`
    );
    const breakdowns = await q(
      `SELECT br.*, b.bus_number FROM breakdown_reports br JOIN buses b ON b.id=br.bus_id ORDER BY br.id DESC LIMIT 20`
    );
    ok(res, { data: { stats, pendingReceipts, pendingStaff, breakdowns } });
  })
);

app.get(
  '/api/admin/users',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const role = req.query.role;
    const rows = role
      ? await q('SELECT id, role, full_name, email, phone, created_at FROM users WHERE role=? ORDER BY id DESC', [role])
      : await q('SELECT id, role, full_name, email, phone, created_at FROM users ORDER BY id DESC');
    ok(res, { data: rows });
  })
);

app.get(
  '/api/admin/routes',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const routes = await q('SELECT id FROM routes ORDER BY id DESC');
    const data = [];
    for (const r of routes) data.push(await getRoute(r.id));
    ok(res, { data });
  })
);

app.post(
  '/api/admin/routes',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { route_name, start_point, end_point, distance_km, stops } = req.body;
    if (!route_name) return fail(res, 400, 'Route name is required.');
    if (!Array.isArray(stops) || !stops.length) return fail(res, 400, 'Add at least one stop.');

    const ins = await q('INSERT INTO routes (route_name, start_point, end_point, distance_km) VALUES (?,?,?,?)', [
      route_name, start_point || '', end_point || '', Number(distance_km || 0)
    ]);
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (!s.stop_name || s.latitude == null || s.longitude == null) {
        return fail(res, 400, `Stop ${i + 1} needs a name, latitude and longitude.`);
      }
      await q(
        'INSERT INTO route_stops (route_id, stop_name, stop_order, latitude, longitude, eta_from_start_mins) VALUES (?,?,?,?,?,?)',
        [ins.insertId, s.stop_name, i + 1, Number(s.latitude), Number(s.longitude), Number(s.eta_from_start_mins || 0)]
      );
    }
    await audit(req.user.id, 'ROUTE_CREATE', 'route', ins.insertId, route_name);
    ok(res, { route_id: ins.insertId });
  })
);

app.get(
  '/api/admin/buses',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const rows = await q('SELECT id FROM buses ORDER BY id DESC');
    const data = [];
    for (const r of rows) data.push(await getBus(r.id));
    ok(res, { data });
  })
);

app.post(
  '/api/admin/buses',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { bus_number, capacity, model, driver_user_id, coordinator_user_id, route_id } = req.body;
    if (!bus_number) return fail(res, 400, 'Bus number is required.');
    const dup = await q('SELECT id FROM buses WHERE bus_number=?', [bus_number]);
    if (dup.length) return fail(res, 409, 'This bus number already exists.');

    const ins = await q(
      'INSERT INTO buses (bus_number, capacity, model, driver_user_id, coordinator_user_id, route_id) VALUES (?,?,?,?,?,?)',
      [bus_number, Number(capacity || 50), model || '', driver_user_id || null, coordinator_user_id || null, route_id || null]
    );
    await audit(req.user.id, 'BUS_CREATE', 'bus', ins.insertId, bus_number);
    ok(res, { bus_id: ins.insertId });
  })
);

app.put(
  '/api/admin/buses/:id',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { capacity, model, driver_user_id, coordinator_user_id, route_id, is_active } = req.body;
    const rows = await q('SELECT * FROM buses WHERE id=?', [req.params.id]);
    if (!rows[0]) return fail(res, 404, 'Bus not found.');
    const b = rows[0];
    const pick = (v, old) => (v === undefined ? old : v === '' ? null : v);

    await q(
      'UPDATE buses SET capacity=?, model=?, driver_user_id=?, coordinator_user_id=?, route_id=?, is_active=? WHERE id=?',
      [
        capacity === undefined ? b.capacity : Number(capacity),
        model === undefined ? b.model : model,
        pick(driver_user_id, b.driver_user_id),
        pick(coordinator_user_id, b.coordinator_user_id),
        pick(route_id, b.route_id),
        is_active === undefined ? b.is_active : is_active ? 1 : 0,
        req.params.id
      ]
    );
    await audit(req.user.id, 'BUS_UPDATE', 'bus', Number(req.params.id), b.bus_number);
    ok(res);
  })
);

app.post(
  '/api/admin/trip-permission',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { bus_id, coordinator_user_id, is_permitted } = req.body;
    if (!bus_id || !coordinator_user_id) return fail(res, 400, 'Bus and coordinator are required.');
    await q(
      `INSERT INTO trip_permissions (bus_id, coordinator_user_id, is_permitted) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE is_permitted=VALUES(is_permitted)`,
      [bus_id, coordinator_user_id, is_permitted ? 1 : 0]
    );
    await notify([coordinator_user_id], {
      title: 'Trip Permission',
      message: is_permitted ? 'You can now start trips for your bus.' : 'Your permission to start trips was removed.',
      bus_id
    });
    await audit(req.user.id, 'TRIP_PERMISSION', 'bus', bus_id, is_permitted ? 'granted' : 'revoked');
    ok(res);
  })
);

const parentIdsOfStudent = async studentUserId =>
  (
    await q(
      `SELECT u.id FROM users u JOIN student_profiles s ON s.parent_phone=u.phone
       WHERE u.role='PARENT' AND s.user_id=?`,
      [studentUserId]
    )
  ).map(r => r.id);

app.post(
  '/api/admin/receipts/:id/approve',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { bus_id } = req.body;
    if (!bus_id) return fail(res, 400, 'Please select a bus to assign.');
    const bus = await getBus(bus_id);
    if (!bus) return fail(res, 404, 'Bus not found.');

    const [rc] = await q('SELECT * FROM fee_receipts WHERE id=?', [req.params.id]);
    if (!rc) return fail(res, 404, 'Receipt not found.');
    const [sp] = await q('SELECT * FROM student_profiles WHERE id=?', [rc.student_profile_id]);

    await q("UPDATE fee_receipts SET status='APPROVED', reviewed_by_admin_id=?, reviewed_at=NOW(), rejection_reason=NULL WHERE id=?", [
      req.user.id, rc.id
    ]);
    await q("UPDATE student_profiles SET fee_status='APPROVED', assigned_bus_id=?, assigned_route_id=?, rejection_reason=NULL WHERE id=?", [
      bus.id, bus.route_id, sp.id
    ]);
    await notify([sp.user_id, ...(await parentIdsOfStudent(sp.user_id))], {
      title: 'Fee Approved',
      message: `Fee approved. Assigned bus: ${bus.bus_number}. You can now track the bus.`,
      type: 'FEE_STATUS',
      bus_id: bus.id
    });
    await audit(req.user.id, 'RECEIPT_APPROVE', 'fee_receipt', rc.id, `Bus ${bus.bus_number}`);
    ok(res);
  })
);

app.post(
  '/api/admin/receipts/:id/reject',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const reason = req.body.reason || 'Receipt not valid.';
    const [rc] = await q('SELECT * FROM fee_receipts WHERE id=?', [req.params.id]);
    if (!rc) return fail(res, 404, 'Receipt not found.');
    const [sp] = await q('SELECT * FROM student_profiles WHERE id=?', [rc.student_profile_id]);

    await q("UPDATE fee_receipts SET status='REJECTED', reviewed_by_admin_id=?, reviewed_at=NOW(), rejection_reason=? WHERE id=?", [
      req.user.id, reason, rc.id
    ]);
    await q("UPDATE student_profiles SET fee_status='REJECTED', rejection_reason=? WHERE id=?", [reason, sp.id]);
    await notify([sp.user_id, ...(await parentIdsOfStudent(sp.user_id))], {
      title: 'Fee Rejected',
      message: `Your fee receipt was rejected: ${reason}`,
      type: 'FEE_STATUS'
    });
    await audit(req.user.id, 'RECEIPT_REJECT', 'fee_receipt', rc.id, reason);
    ok(res);
  })
);

app.post(
  '/api/admin/staff/:id/approve',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const { bus_id } = req.body;
    const bus = await getBus(bus_id);
    if (!bus) return fail(res, 404, 'Please select a valid bus.');
    const [sp] = await q('SELECT * FROM staff_profiles WHERE id=?', [req.params.id]);
    if (!sp) return fail(res, 404, 'Staff request not found.');

    await q("UPDATE staff_profiles SET transport_status='APPROVED', assigned_bus_id=?, assigned_route_id=? WHERE id=?", [
      bus.id, bus.route_id, sp.id
    ]);
    await notify([sp.user_id], {
      title: 'Transport Approved',
      message: `Your transport request is approved. Bus: ${bus.bus_number}.`,
      type: 'FEE_STATUS',
      bus_id: bus.id
    });
    await audit(req.user.id, 'STAFF_APPROVE', 'staff_profile', sp.id, `Bus ${bus.bus_number}`);
    ok(res);
  })
);

app.post(
  '/api/admin/staff/:id/reject',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const [sp] = await q('SELECT * FROM staff_profiles WHERE id=?', [req.params.id]);
    if (!sp) return fail(res, 404, 'Staff request not found.');
    await q("UPDATE staff_profiles SET transport_status='REJECTED' WHERE id=?", [sp.id]);
    await notify([sp.user_id], {
      title: 'Transport Rejected',
      message: 'Your transport request was rejected.',
      type: 'FEE_STATUS'
    });
    await audit(req.user.id, 'STAFF_REJECT', 'staff_profile', sp.id, req.body.reason || '');
    ok(res);
  })
);

app.get(
  '/api/admin/audit',
  auth(['ADMIN']),
  wrap(async (req, res) => {
    const rows = await q(
      `SELECT a.*, u.full_name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id
       ORDER BY a.id DESC LIMIT 100`
    );
    ok(res, { data: rows });
  })
);

/* ---------- START SERVER ---------- */
const PORT = process.env.PORT || 5001;
initDb()
  .then(() => app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`)))
  .catch(err => {
    console.error('Could not start server:', err.message);
    process.exit(1);
  });
