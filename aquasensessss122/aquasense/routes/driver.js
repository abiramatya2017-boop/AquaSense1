const express = require('express');
const { db } = require('../database');
const { authMiddleware, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware, requireRole('driver'));

// GET /api/driver/profile
router.get('/profile', (req, res) => {
    const user = db.prepare('SELECT id,name,email,phone,vehicle_number,vehicle_capacity_kl,ward,is_approved,created_at FROM users WHERE id=?').get(req.user.id);
    res.json(user);
});

// GET /api/driver/assignments
router.get('/assignments', (req, res) => {
    const assignments = db.prepare(`
    SELECT b.*, u.name as resident_name, u.phone as resident_phone, u.society, u.address
    FROM bookings b
    JOIN users u ON b.resident_id = u.id
    WHERE b.driver_id=? AND b.status IN ('assigned','en_route')
    ORDER BY b.created_at ASC
  `).all(req.user.id);
    res.json(assignments);
});

// PATCH /api/driver/assignments/:id/start
router.patch('/assignments/:id/start', (req, res) => {
    const booking = db.prepare("SELECT * FROM bookings WHERE id=? AND driver_id=? AND status='assigned'").get(req.params.id, req.user.id);
    if (!booking) return res.status(404).json({ error: 'Assignment not found or already started' });

    db.prepare("UPDATE bookings SET status='en_route' WHERE id=?").run(req.params.id);

    const { v4: uuidv4 } = require('uuid');
    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), booking.resident_id,
        `Your tanker is on the way! Driver is now en route to ${booking.society || booking.address}. Keep your OTP ready.`
    );

    res.json({ message: 'Delivery started — status updated to en route' });
});

// POST /api/driver/assignments/:id/deliver
router.post('/assignments/:id/deliver', (req, res) => {
    const { otp } = req.body;
    if (!otp) return res.status(400).json({ error: 'OTP is required' });

    const booking = db.prepare("SELECT * FROM bookings WHERE id=? AND driver_id=? AND status='en_route'").get(req.params.id, req.user.id);
    if (!booking) return res.status(404).json({ error: 'Assignment not found or not yet started' });

    if (booking.otp !== otp) {
        return res.status(400).json({ error: 'Invalid OTP. Please ask the resident for the correct OTP.' });
    }

    const deliveredAt = new Date().toISOString();
    db.prepare("UPDATE bookings SET status='delivered', delivered_at=? WHERE id=?").run(deliveredAt, req.params.id);

    const { v4: uuidv4 } = require('uuid');
    db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
        uuidv4(), booking.resident_id,
        `Delivery confirmed for ${booking.invoice_no}. ${booking.quantity_kl}kL of water delivered. Thank you!`
    );

    res.json({ message: 'Delivery confirmed successfully', deliveredAt });
});

// POST /api/driver/location
router.post('/location', (req, res) => {
    const { booking_id, lat, lng } = req.body;
    if (!booking_id || lat == null || lng == null) {
        return res.status(400).json({ error: 'booking_id, lat, and lng are required' });
    }
    const booking = db.prepare("SELECT id FROM bookings WHERE id=? AND driver_id=? AND status='en_route'").get(booking_id, req.user.id);
    if (!booking) return res.status(404).json({ error: 'Active booking not found' });

    db.prepare('UPDATE bookings SET driver_lat=?, driver_lng=? WHERE id=?').run(lat, lng, booking_id);
    res.json({ ok: true });
});

// GET /api/driver/history
router.get('/history', (req, res) => {
    const history = db.prepare(`
    SELECT b.*, u.name as resident_name, u.society
    FROM bookings b
    JOIN users u ON b.resident_id = u.id
    WHERE b.driver_id=? AND b.status='delivered'
    ORDER BY b.delivered_at DESC
    LIMIT 50
  `).all(req.user.id);
    res.json(history);
});

// GET /api/driver/stats
router.get('/stats', (req, res) => {
    const total = db.prepare("SELECT COUNT(*) as cnt FROM bookings WHERE driver_id=? AND status='delivered'").get(req.user.id);
    const today = db.prepare(`
    SELECT COUNT(*) as cnt FROM bookings 
    WHERE driver_id=? AND status='delivered' AND date(delivered_at)=date('now')
  `).get(req.user.id);
    const revenue = db.prepare("SELECT COALESCE(SUM(amount),0) as total FROM bookings WHERE driver_id=? AND status='delivered'").get(req.user.id);
    res.json({
        totalDeliveries: total.cnt,
        todayDeliveries: today.cnt,
        totalRevenue: revenue.total
    });
});

// GET /api/driver/notifications
router.get('/notifications', (req, res) => {
    const notes = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(req.user.id);
    db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
    res.json(notes);
});

module.exports = router;
