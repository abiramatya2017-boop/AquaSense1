const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database');
const { authMiddleware, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware, requireRole('admin'));

// GET /api/admin/stats
router.get('/stats', (req, res) => {
    const totalBookings = db.prepare("SELECT COUNT(*) as cnt FROM bookings").get();
    const pending = db.prepare("SELECT COUNT(*) as cnt FROM bookings WHERE status='pending'").get();
    const delivered = db.prepare("SELECT COUNT(*) as cnt FROM bookings WHERE status='delivered'").get();
    const revenue = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM bookings WHERE status='delivered'").get();
    const residents = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role='resident'").get();
    const drivers = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role='driver' AND is_approved=1").get();
    const pending_drivers = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role='driver' AND is_approved=0").get();
    const open_grievances = db.prepare("SELECT COUNT(*) as cnt FROM grievances WHERE status='open'").get();

    res.json({
        totalBookings: totalBookings.cnt,
        pendingBookings: pending.cnt,
        deliveredBookings: delivered.cnt,
        totalRevenue: revenue.total,
        totalResidents: residents.cnt,
        activeDrivers: drivers.cnt,
        pendingDriverApprovals: pending_drivers.cnt,
        openGrievances: open_grievances.cnt
    });
});

// GET /api/admin/heatmap
router.get('/heatmap', (req, res) => {
    const heatmap = db.prepare(`
    SELECT ward, COUNT(*) as total_bookings, 
           SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending,
           SUM(CASE WHEN status='delivered' THEN 1 ELSE 0 END) as delivered,
           SUM(quantity_kl) as total_kl
    FROM bookings WHERE ward IS NOT NULL
    GROUP BY ward ORDER BY total_bookings DESC
  `).all();
    res.json(heatmap);
});

// GET /api/admin/users
router.get('/users', (req, res) => {
    const { role } = req.query;
    let query = 'SELECT id,name,email,role,society,ward,phone,vehicle_number,is_approved,is_active,created_at FROM users WHERE role!=\'admin\'';
    const params = [];
    if (role) { query += ' AND role=?'; params.push(role); }
    query += ' ORDER BY created_at DESC';
    const users = db.prepare(query).all(...params);
    res.json(users);
});

// PATCH /api/admin/users/:id/approve
router.patch('/users/:id/approve', (req, res) => {
    const user = db.prepare("SELECT * FROM users WHERE id=? AND role='driver'").get(req.params.id);
    if (!user) return res.status(404).json({ error: 'Driver not found' });

    db.prepare('UPDATE users SET is_approved=1 WHERE id=?').run(req.params.id);
    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), req.params.id,
        'Congratulations! Your driver account has been approved. You can now log in and accept deliveries.'
    );
    res.json({ message: 'Driver approved successfully' });
});

// PATCH /api/admin/users/:id/deactivate
router.patch('/users/:id/deactivate', (req, res) => {
    db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(req.params.id);
    res.json({ message: 'User deactivated' });
});

// PATCH /api/admin/users/:id/activate
router.patch('/users/:id/activate', (req, res) => {
    db.prepare('UPDATE users SET is_active=1 WHERE id=?').run(req.params.id);
    res.json({ message: 'User activated' });
});

// GET /api/admin/bookings
router.get('/bookings', (req, res) => {
    const { status, ward, driver_id } = req.query;
    let query = `
    SELECT b.*, r.name as resident_name, r.society, r.ward as resident_ward,
           d.name as driver_name, d.phone as driver_phone, d.vehicle_number
    FROM bookings b
    JOIN users r ON b.resident_id = r.id
    LEFT JOIN users d ON b.driver_id = d.id
    WHERE 1=1
  `;
    const params = [];
    if (status) { query += ' AND b.status=?'; params.push(status); }
    if (ward) { query += ' AND b.ward=?'; params.push(ward); }
    if (driver_id) { query += ' AND b.driver_id=?'; params.push(driver_id); }
    query += ' ORDER BY b.created_at DESC LIMIT 100';
    const bookings = db.prepare(query).all(...params);
    res.json(bookings);
});

// PATCH /api/admin/bookings/:id/assign
router.patch('/bookings/:id/assign', (req, res) => {
    const { driver_id } = req.body;
    if (!driver_id) return res.status(400).json({ error: 'driver_id required' });

    const driver = db.prepare("SELECT * FROM users WHERE id=? AND role='driver' AND is_approved=1").get(driver_id);
    if (!driver) return res.status(404).json({ error: 'Driver not found or not approved' });

    const booking = db.prepare("SELECT * FROM bookings WHERE id=?").get(req.params.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    db.prepare("UPDATE bookings SET driver_id=?, status='assigned' WHERE id=?").run(driver_id, req.params.id);

    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), booking.resident_id,
        `Driver ${driver.name} has been assigned to your booking ${booking.invoice_no}. Phone: ${driver.phone}`
    );
    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), driver_id,
        `New assignment: ${booking.quantity_kl}kL delivery to ${booking.society || booking.address}, Ward ${booking.ward}.`
    );

    res.json({ message: 'Driver assigned successfully' });
});

// GET /api/admin/grievances
router.get('/grievances', (req, res) => {
    const { status } = req.query;
    let query = `
    SELECT g.*, u.name as resident_name, u.email as resident_email, u.phone as resident_phone
    FROM grievances g
    JOIN users u ON g.resident_id = u.id
    WHERE 1=1
  `;
    const params = [];
    if (status) { query += ' AND g.status=?'; params.push(status); }
    query += ' ORDER BY g.created_at DESC';
    res.json(db.prepare(query).all(...params));
});

// PATCH /api/admin/grievances/:id
router.patch('/grievances/:id', (req, res) => {
    const { status, admin_notes } = req.body;
    db.prepare("UPDATE grievances SET status=?, admin_notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .run(status, admin_notes, req.params.id);
    res.json({ message: 'Grievance updated' });
});

// GET /api/admin/config
router.get('/config', (req, res) => {
    const rows = db.prepare('SELECT key,value FROM system_config').all();
    const config = {};
    rows.forEach(r => { config[r.key] = r.value; });
    res.json(config);
});

// POST /api/admin/crisis-mode
router.post('/crisis-mode', (req, res) => {
    const { enabled, weekly_quota } = req.body;
    db.prepare("UPDATE system_config SET value=?, updated_at=CURRENT_TIMESTAMP WHERE key='crisis_mode'").run(String(enabled));
    if (weekly_quota) {
        db.prepare("UPDATE system_config SET value=?, updated_at=CURRENT_TIMESTAMP WHERE key='weekly_quota'").run(String(weekly_quota));
    }
    res.json({ message: `Crisis mode ${enabled ? 'enabled' : 'disabled'}` });
});

// GET /api/admin/drivers
router.get('/drivers', (req, res) => {
    const drivers = db.prepare("SELECT id,name,phone,vehicle_number,vehicle_capacity_kl FROM users WHERE role='driver' AND is_approved=1 AND is_active=1").all();
    res.json(drivers);
});

module.exports = router;
