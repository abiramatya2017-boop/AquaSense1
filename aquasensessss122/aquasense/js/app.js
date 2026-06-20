// ===== AQUASENSE THEME MANAGER =====
const ThemeManager = (() => {
    const STORAGE_KEY = 'aquasense_theme';

    function getTheme() {
        return localStorage.getItem(STORAGE_KEY) || 'light';
    }

    function setTheme(theme) {
        localStorage.setItem(STORAGE_KEY, theme);
        document.documentElement.setAttribute('data-theme', theme);
        document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
            btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
        });
        const checkbox = document.getElementById('theme-checkbox');
        if (checkbox) checkbox.checked = theme === 'dark';
    }

    function toggle() {
        const current = getTheme();
        setTheme(current === 'dark' ? 'light' : 'dark');
    }

    function init() {
        setTheme(getTheme());
    }

    return { init, toggle, getTheme, setTheme };
})();

// ===== AUTH MANAGER =====
const Auth = (() => {
    const TOKEN_KEY = 'aquasense_token';
    const USER_KEY = 'aquasense_user';
    const ROLE_KEY = 'aquasense_role';

    function getToken() { return localStorage.getItem(TOKEN_KEY); }
    function getUser() {
        try { return JSON.parse(localStorage.getItem(USER_KEY)); }
        catch { return null; }
    }
    function getRole() { return localStorage.getItem(ROLE_KEY); }

    function save(token, role, user) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(ROLE_KEY, role);
        localStorage.setItem(USER_KEY, JSON.stringify(user));
    }

    function clear() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(ROLE_KEY);
        localStorage.removeItem(USER_KEY);
    }

    function logout() {
        clear();
        window.location.href = '/login.html';
    }

    function requireAuth(expectedRole) {
        const token = getToken();
        const role = getRole();
        if (!token || !role) {
            window.location.href = '/login.html';
            return false;
        }
        if (expectedRole && role !== expectedRole) {
            window.location.href = '/login.html';
            return false;
        }
        return true;
    }

    function authHeaders() {
        return { 'Authorization': `Bearer ${getToken()}`, 'Content-Type': 'application/json' };
    }

    return { getToken, getUser, getRole, save, clear, logout, requireAuth, authHeaders };
})();

// ===== API HELPER =====
const API = (() => {
    const BASE = '/api';

    async function request(path, options = {}) {
        const { headers: optHeaders, ...restOptions } = options;
        const res = await fetch(BASE + path, {
            headers: { 'Content-Type': 'application/json', ...optHeaders },
            ...restOptions
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        return data;
    }

    async function get(path, auth = false) {
        const headers = auth ? Auth.authHeaders() : {};
        return request(path, { headers });
    }

    async function post(path, body, auth = false) {
        const headers = auth ? Auth.authHeaders() : { 'Content-Type': 'application/json' };
        return request(path, { method: 'POST', headers, body: JSON.stringify(body) });
    }

    async function patch(path, body = {}, auth = true) {
        return request(path, { method: 'PATCH', headers: Auth.authHeaders(), body: JSON.stringify(body) });
    }

    return { get, post, patch };
})();

// ===== TOAST NOTIFICATIONS =====
const Toast = (() => {
    let container;

    function getContainer() {
        if (!container) {
            container = document.getElementById('toast-container');
            if (!container) {
                container = document.createElement('div');
                container.id = 'toast-container';
                document.body.appendChild(container);
            }
        }
        return container;
    }

    function show(message, type = 'info', duration = 4000) {
        const icons = { success: '&#9989;', error: '&#10060;', info: '&#8505;', warning: '&#9888;' };
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `<span>${icons[type] || '&#8505;'}</span><span>${message}</span>`;
        getContainer().appendChild(toast);
        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease forwards';
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }

    return { show };
})();

// ===== WATER TANK SIMULATOR =====
const WaterTankSimulator = (() => {
    const TANK_CAPACITY = 10000; // Liters
    let currentLevel = 78; // Percentage
    let dailyUsage = 450; // Liters per day

    function getSimulatedLevel() {
        // Simulate gradual decrease with occasional refill
        const hour = new Date().getHours();
        const randomFactor = (Math.random() - 0.5) * 2; // -1 to 1
        
        // Night time usage is lower
        if (hour >= 23 || hour <= 5) {
            dailyUsage = 200 + Math.floor(Math.random() * 100);
        } else if (hour >= 6 && hour <= 9) {
            dailyUsage = 500 + Math.floor(Math.random() * 200); // Morning peak
        } else if (hour >= 18 && hour <= 21) {
            dailyUsage = 600 + Math.floor(Math.random() * 200); // Evening peak
        } else {
            dailyUsage = 350 + Math.floor(Math.random() * 150);
        }

        // Slowly decrease level
        currentLevel -= 0.05 * (Math.random());
        
        // Auto-refill simulation when very low
        if (currentLevel < 5) {
            currentLevel = 85 + Math.random() * 10;
        }

        // Keep within bounds
        currentLevel = Math.max(2, Math.min(98, currentLevel));
        
        return {
            level: Math.round(currentLevel),
            capacity: TANK_CAPACITY,
            currentVolume: Math.round(TANK_CAPACITY * (currentLevel / 100)),
            remaining: Math.round(TANK_CAPACITY * (currentLevel / 100)),
            dailyUsage: dailyUsage,
            lastUpdated: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            daysRemaining: Math.round((TANK_CAPACITY * (currentLevel / 100)) / dailyUsage)
        };
    }

    function updateDisplay() {
        const data = getSimulatedLevel();
        
        // Update all elements with water-data attributes
        const levelEl = document.getElementById('water-level');
        const volumeEl = document.getElementById('water-volume');
        const remainingEl = document.getElementById('water-remaining');
        const dailyEl = document.getElementById('water-daily');
        const updatedEl = document.getElementById('water-updated');
        const tankWater = document.getElementById('tank-water');
        const tankLevelText = document.getElementById('tank-level-text');
        const alertBox = document.getElementById('water-alert');
        const daysLeftEl = document.getElementById('water-days-left');

        if (levelEl) levelEl.textContent = data.level + '%';
        if (volumeEl) volumeEl.textContent = data.currentVolume.toLocaleString() + ' Liters';
        if (remainingEl) remainingEl.textContent = data.remaining.toLocaleString() + ' Liters';
        if (dailyEl) dailyEl.textContent = data.dailyUsage + ' Liters';
        if (updatedEl) updatedEl.textContent = 'Updated: ' + data.lastUpdated;
        if (daysLeftEl) daysLeftEl.textContent = data.daysRemaining + ' days';

        if (tankWater) {
            tankWater.style.height = data.level + '%';
            // Change color based on level
            if (data.level < 25) {
                tankWater.style.background = 'linear-gradient(to top, #c0392b, #e04545, #e74c3c)';
            } else if (data.level < 50) {
                tankWater.style.background = 'linear-gradient(to top, #e8910f, #f39c12, #f5b041)';
            } else {
                tankWater.style.background = 'linear-gradient(to top, #004e92, #0099ff, #00c6ff)';
            }
        }

        if (tankLevelText) {
            tankLevelText.textContent = data.level + '%';
            if (data.level < 25) {
                tankLevelText.style.color = '#e04545';
            } else if (data.level < 50) {
                tankLevelText.style.color = '#e8910f';
            } else {
                tankLevelText.style.color = 'var(--text-primary)';
            }
        }

        // Alert system
        if (alertBox) {
            if (data.level < 15) {
                alertBox.className = 'alert alert-danger';
                alertBox.innerHTML = '<span class="alert-icon">&#9888;</span><span><strong>Critical:</strong> Water level below 15%! Refill immediately. Expected depletion: ' + data.daysRemaining + ' day(s).</span>';
                alertBox.style.display = 'flex';
            } else if (data.level < 30) {
                alertBox.className = 'alert alert-warning';
                alertBox.innerHTML = '<span class="alert-icon">&#9888;</span><span><strong>Warning:</strong> Water level below 30%. Refill recommended. Expected depletion: ' + data.daysRemaining + ' day(s).</span>';
                alertBox.style.display = 'flex';
            } else {
                alertBox.style.display = 'none';
            }
        }

        // Progress bar
        const progressBar = document.getElementById('water-progress-bar');
        if (progressBar) {
            progressBar.style.width = data.level + '%';
            progressBar.className = 'progress-bar';
            if (data.level < 25) progressBar.classList.add('danger');
            else if (data.level < 50) progressBar.classList.add('warning');
        }

        return data;
    }

    function init() {
        updateDisplay();
        // Update every 30 seconds
        setInterval(updateDisplay, 30000);
    }

    return { init, getSimulatedLevel, updateDisplay };
})();

// ===== UTILITY HELPERS =====
function formatDate(dateStr) {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
}

function formatCurrency(amount) {
    if (!amount && amount !== 0) return '—';
    return 'Rs. ' + Number(amount).toLocaleString('en-IN');
}

function getStatusBadge(status) {
    const map = {
        pending: 'badge-warning',
        assigned: 'badge-info',
        en_route: 'badge-info',
        delivered: 'badge-success',
        cancelled: 'badge-danger',
        open: 'badge-warning',
        in_progress: 'badge-info',
        resolved: 'badge-success',
        closed: 'badge-secondary'
    };
    const label = (status || '').replace('_', ' ');
    return `<span class="badge ${map[status] || 'badge-secondary'}">${label}</span>`;
}

function initSidebar() {
    const items = document.querySelectorAll('.nav-item[data-section]');
    const sections = document.querySelectorAll('.section');
    items.forEach(item => {
        item.addEventListener('click', () => {
            items.forEach(i => i.classList.remove('active'));
            sections.forEach(s => s.classList.remove('active'));
            item.classList.add('active');
            const targetId = item.getAttribute('data-section');
            const target = document.getElementById(targetId);
            if (target) target.classList.add('active');
        });
    });
    if (items.length > 0) items[0].click();
}

// ===== CHART.JS HELPERS =====
function initWeeklyChart() {
    const ctx = document.getElementById('weeklyChart');
    if (!ctx || typeof Chart === 'undefined') return;
    new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            datasets: [{
                label: 'Water Usage (Liters)',
                data: [420, 380, 510, 450, 390, 580, 460],
                backgroundColor: 'rgba(0, 153, 255, 0.7)',
                borderColor: '#0099ff',
                borderWidth: 1,
                borderRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, grid: { color: 'rgba(0,153,255,0.05)' } },
                x: { grid: { display: false } }
            }
        }
    });
}

function initMonthlyChart() {
    const ctx = document.getElementById('monthlyChart');
    if (!ctx || typeof Chart === 'undefined') return;
    new Chart(ctx, {
        type: 'line',
        data: {
            labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
            datasets: [{
                label: 'Monthly Usage (kL)',
                data: [12.5, 11.8, 14.2, 15.1, 16.8, 13.5],
                borderColor: '#00c6ff',
                backgroundColor: 'rgba(0, 198, 255, 0.1)',
                fill: true,
                tension: 0.4,
                pointBackgroundColor: '#0099ff',
                pointBorderColor: '#004e92',
                pointRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, grid: { color: 'rgba(0,153,255,0.05)' } },
                x: { grid: { display: false } }
            }
        }
    });
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    ThemeManager.init();

    const themeToggle = document.querySelector('[data-theme-toggle]');
    if (themeToggle) themeToggle.addEventListener('click', ThemeManager.toggle);

    const themeCheckbox = document.getElementById('theme-checkbox');
    if (themeCheckbox) {
        themeCheckbox.checked = ThemeManager.getTheme() === 'dark';
        themeCheckbox.addEventListener('change', ThemeManager.toggle);
    }

    document.querySelectorAll('[data-logout]').forEach(btn => {
        btn.addEventListener('click', Auth.logout);
    });

    // Init water tank simulator on relevant pages
    if (document.getElementById('tank-water')) {
        WaterTankSimulator.init();
    }
});
