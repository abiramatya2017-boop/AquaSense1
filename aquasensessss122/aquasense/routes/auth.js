const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database');
const { authMiddleware } = require('../middleware/auth');
require('dotenv').config();

const router = express.Router();

// POST /api/auth/register
router.post('/register', (req, res) => {
    const { name, email, password, role, society, address, ward, phone, vehicle_number, vehicle_capacity_kl } = req.body;

    if (!name || !email || !password || !role) {
        return res.status(400).json({ error: 'Name, email, password and role are required' });
    }
    if (!['resident', 'driver'].includes(role)) {
        return res.status(400).json({ error: 'Self-registration only allowed for resident or driver' });
    }
    if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
        return res.status(409).json({ error: 'Email already registered' });
    }

    const hash = bcrypt.hashSync(password, 10);
    const id = uuidv4();
    const is_approved = role === 'resident' ? 1 : 0;

    db.prepare(`
    INSERT INTO users(id,name,email,password_hash,role,society,address,ward,phone,vehicle_number,vehicle_capacity_kl,is_approved)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(id, name, email, hash, role, society || null, address || null, ward || null, phone || null,
        vehicle_number || null, vehicle_capacity_kl || 10, is_approved);

    if (role === 'resident') {
        db.prepare('INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)').run(
            uuidv4(), id, `Welcome to AquaSense, ${name}! You can now monitor your water tank and book water tankers.`
        );
    }

    res.status(201).json({
        message: role === 'driver'
            ? 'Registered successfully. Please wait for admin approval before logging in.'
            : 'Registered successfully. You can now log in.'
    });
});

// POST /api/auth/login
router.post('/login', (req, res) => {
    const { email, password, role } = req.body;
    if (!email || !password || !role) {
        return res.status(400).json({ error: 'Email, password and role are required' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ? AND role = ?').get(email, role);
    if (!user) {
        return res.status(401).json({ error: 'Invalid credentials or wrong role selected' });
    }

    const validPassword = bcrypt.compareSync(password, user.password_hash);
    if (!validPassword) {
        return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (!user.is_approved) {
        return res.status(403).json({ error: 'Your account is pending admin approval' });
    }

    if (!user.is_active) {
        return res.status(403).json({ error: 'Your account has been deactivated' });
    }

    const token = jwt.sign(
        { id: user.id, role: user.role, email: user.email, name: user.name },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    res.json({
        token,
        role: user.role,
        user: {
            id: user.id,
            name: user.name,
            email: user.email,
            society: user.society,
            ward: user.ward,
            phone: user.phone
        }
    });
});

// GET /api/auth/me
router.get('/me', authMiddleware, (req, res) => {
    const user = db.prepare('SELECT id,name,email,role,society,address,ward,phone,vehicle_number,vehicle_capacity_kl,created_at FROM users WHERE id=?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
});

module.exports = router;
