require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDB } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialise database
initDB();

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/resident', require('./routes/resident'));
app.use('/api/driver', require('./routes/driver'));
app.use('/api/admin', require('./routes/admin'));

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', app: 'AquaSense — Smart Water Tank Monitoring & Tanker Booking System', time: new Date().toISOString() });
});

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Route-specific HTML pages
app.get('/login.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.get('/register.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'register.html'));
});
app.get('/resident/dashboard.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'resident', 'dashboard.html'));
});
app.get('/driver/dashboard.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'driver', 'dashboard.html'));
});
app.get('/admin/dashboard.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin', 'dashboard.html'));
});

// SPA fallback
app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Server error:', err);
    res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
    console.log(`\n=============================================`);
    console.log(`  AquaSense Server Running`);
    console.log(`  http://localhost:${PORT}`);
    console.log(`  Admin: ${process.env.ADMIN_EMAIL}`);
    console.log(`=============================================\n`);
});
