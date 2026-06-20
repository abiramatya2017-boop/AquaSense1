const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database');
const { authMiddleware, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware, requireRole('resident'));

function generateOTP() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function generateInvoice() {
    return 'AQS-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
}

function checkCrisisQuota(residentId) {
    const config = db.prepare("SELECT value FROM system_config WHERE key='crisis_mode'").get();
    const quotaRow = db.prepare("SELECT value FROM system_config WHERE key='weekly_quota'").get();
    if (config && config.value === 'true') {
        const quota = parseInt(quotaRow ? quotaRow.value : '5', 10);
        const weekStart = new Date();
        weekStart.setDate(weekStart.getDate() - weekStart.getDay());
        const count = db.prepare(`
      SELECT COUNT(*) as cnt FROM bookings 
      WHERE resident_id=? AND created_at >= ? AND status NOT IN ('cancelled')
    `).get(residentId, weekStart.toISOString());
        return { crisisMode: true, quota, used: count.cnt, exceeded: count.cnt >= quota };
    }
    return { crisisMode: false, quota: null, used: null, exceeded: false };
}

// GET /api/resident/quota
router.get('/quota', (req, res) => {
    const quota = checkCrisisQuota(req.user.id);
    res.json(quota);
});

// POST /api/resident/bookings
router.post('/bookings', (req, res) => {
    const { quantity_kl, payment_method, notes, scheduled_at } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const quotaCheck = checkCrisisQuota(req.user.id);
    if (quotaCheck.exceeded) {
        return res.status(429).json({
            error: `Crisis Mode active: You have reached your weekly quota of ${quotaCheck.quota} tankers.`,
            crisisMode: true
        });
    }

    const driver = db.prepare(`
    SELECT id FROM users 
    WHERE role='driver' AND is_approved=1 AND is_active=1
    AND id NOT IN (
      SELECT driver_id FROM bookings WHERE status IN ('assigned','en_route') AND driver_id IS NOT NULL
    )
    ORDER BY RANDOM() LIMIT 1
  `).get();

    const id = uuidv4();
    const otp = generateOTP();
    const invoiceNo = generateInvoice();
    // Pricing: Rs. 50 per 100L (per kL)
    const amount = (quantity_kl || 10) * 50;

    db.prepare(`
    INSERT INTO bookings(id,resident_id,driver_id,status,quantity_kl,ward,society,address,scheduled_at,otp,payment_method,amount,invoice_no,notes)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
        id, user.id,
        driver ? driver.id : null,
        driver ? 'assigned' : 'pending',
        quantity_kl || 10,
        user.ward, user.society, user.address,
        scheduled_at || null,
        otp, payment_method || 'esewa',
        amount, invoiceNo, notes || null
    );

    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), user.id,
        driver
            ? `Booking ${invoiceNo} confirmed! A tanker has been assigned. Your delivery OTP is: ${otp}`
            : `Booking ${invoiceNo} received. Waiting for driver assignment.`
    );

    if (driver) {
        db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
            uuidv4(), driver.id,
            `New delivery: ${quantity_kl || 10}kL to ${user.society || user.address}, Ward: ${user.ward}. Use OTP to confirm.`
        );
    }

    res.status(201).json({
        message: 'Booking created successfully',
        bookingId: id,
        invoiceNo,
        otp,
        status: driver ? 'assigned' : 'pending',
        amount,
        crisisWarning: quotaCheck.crisisMode
            ? `Crisis Mode: ${quotaCheck.used + 1}/${quotaCheck.quota} tankers used this week.`
            : null
    });
});

// GET /api/resident/bookings
router.get('/bookings', (req, res) => {
    const bookings = db.prepare(`
    SELECT b.*, u.name as driver_name, u.phone as driver_phone, u.vehicle_number
    FROM bookings b
    LEFT JOIN users u ON b.driver_id = u.id
    WHERE b.resident_id = ?
    ORDER BY b.created_at DESC
  `).all(req.user.id);
    res.json(bookings);
});

// GET /api/resident/bookings/:id/location
router.get('/bookings/:id/location', (req, res) => {
    const row = db.prepare(`
    SELECT b.status, b.driver_lat, b.driver_lng, u.name as driver_name, u.vehicle_number
    FROM bookings b
    LEFT JOIN users u ON b.driver_id = u.id
    WHERE b.id=? AND b.resident_id=?
  `).get(req.params.id, req.user.id);
    if (!row) return res.status(404).json({ error: 'Booking not found' });
    res.json(row);
});

// PATCH /api/resident/bookings/:id/cancel
router.patch('/bookings/:id/cancel', (req, res) => {
    const booking = db.prepare('SELECT * FROM bookings WHERE id=? AND resident_id=?').get(req.params.id, req.user.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (['delivered', 'cancelled'].includes(booking.status)) {
        return res.status(400).json({ error: 'Cannot cancel this booking' });
    }
    db.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").run(req.params.id);
    res.json({ message: 'Booking cancelled' });
});

// POST /api/resident/grievances
router.post('/grievances', (req, res) => {
    const { booking_id, type, description } = req.body;
    if (!type || !description) return res.status(400).json({ error: 'Type and description required' });

    const id = uuidv4();
    db.prepare('INSERT INTO grievances(id,resident_id,booking_id,type,description) VALUES(?,?,?,?,?)').run(
        id, req.user.id, booking_id || null, type, description
    );
    res.status(201).json({ message: 'Grievance submitted', grievanceId: id });
});

// GET /api/resident/grievances
router.get('/grievances', (req, res) => {
    const grievances = db.prepare('SELECT * FROM grievances WHERE resident_id=? ORDER BY created_at DESC').all(req.user.id);
    res.json(grievances);
});

// GET /api/resident/notifications
router.get('/notifications', (req, res) => {
    const notes = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(req.user.id);
    db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
    res.json(notes);
});

// PATCH /api/resident/bookings/:id/confirm
router.patch('/bookings/:id/confirm', (req, res) => {
    const booking = db.prepare("SELECT * FROM bookings WHERE id=? AND resident_id=? AND status='en_route'").get(req.params.id, req.user.id);
    if (!booking) return res.status(404).json({ error: 'Booking not found or not currently en route' });

    const deliveredAt = new Date().toISOString();
    db.prepare("UPDATE bookings SET status='delivered', delivered_at=? WHERE id=?").run(deliveredAt, req.params.id);

    const { v4: uuidv4 } = require('uuid');
    if (booking.driver_id) {
        db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
            uuidv4(), booking.driver_id,
            `Delivery for ${booking.invoice_no} has been confirmed by the resident.`
        );
    }

    res.json({ message: 'Delivery confirmed successfully', deliveredAt });
});

module.exports = router;
