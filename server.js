require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const compression = require('compression');

const Bill = require('./models/Bill');
const Customer = require('./models/Customer');
const Staff = require('./models/Staff');
const Expense = require('./models/Expense');
const Inventory = require('./models/Inventory');
const Activity = require('./models/Activity');
const Settings = require('./models/Settings');
const Counter = require('./models/Counter');
const Payment = require('./models/Payment');
const createReportsRouter = require('./routes/reports');
const { signToken, setAuthCookie, clearAuthCookie, requireAuth, requireAdmin } = require('./middleware/auth');

const app = express();

// Render (and most PaaS hosts) sit behind a reverse proxy, so trust its
// X-Forwarded-For to get the real client IP — needed for the login rate
// limiter below to key on the actual caller instead of the proxy.
app.set('trust proxy', 1);

// Same-origin (the desktop app and the website both load the API from its
// own origin) needs no CORS. Only cross-origin callers listed in
// ALLOWED_ORIGINS get access, with credentials so the auth cookie is sent.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
if (allowedOrigins.length) {
    app.use(cors({ origin: allowedOrigins, credentials: true }));
}

app.use(compression()); // gzip responses; /api/bills is large
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

const PUBLIC_DIR = path.join(__dirname, 'public');

// Serve frontend files (public/ only — never the server code or models)
app.use(express.static(PUBLIC_DIR, {
    setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (normalized.includes('/public/vendor/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(js|css|png|jpg|jpeg|svg|ico|woff2?)$/i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
        }
    }
}));

// Never cache dynamic API JSON responses in browser HTTP cache
app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

// Tells the page which hostname counts as "the website" so it can add the
// web-mode class client-side (see the inline detector at the top of
// friends_printing_mobile_new_1.html's <body>). Not under /api — must be
// reachable before login.
app.get('/config.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('application/javascript').send(`window.SF_WEB_DOMAIN = ${JSON.stringify(process.env.WEB_DOMAIN || '')};`);
});

// Web mode is just the same app HTML with fewer pages shown (CSS + a
// web-mode class), so both routes serve the identical file — no separate
// frontend to maintain. GET /web exists purely so web mode can be reached
// locally without a WEB_DOMAIN hostname match.
const APP_HTML_FILE = 'friends_printing_mobile_new_1.html';
app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(APP_HTML_FILE, { root: PUBLIC_DIR });
});
app.get('/web', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(APP_HTML_FILE, { root: PUBLIC_DIR });
});

// Lightweight short-TTL cache for rarely changing Settings documents (instantly
// invalidated on PUT /api/settings/:key on the local/Render process, with a short
// TTL bound for multi-instance safety).
const SETTINGS_CACHE_TTL_MS = 15000;
const settingsCache = new Map();
async function getCachedSetting(key) {
    const cached = settingsCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.value;
    }
    const doc = await Settings.findOne({ key }).lean();
    const val = doc ? doc.value : null;
    settingsCache.set(key, { value: val, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
    return val;
}

// ============ AUTH ============
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$/;

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' }
});

app.post('/api/login', loginLimiter, async (req, res) => {
    try {
        const email = (req.body.email || '').trim().toLowerCase();
        const password = req.body.password || '';
        if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

        const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase();
        if (adminEmail && email === adminEmail) {
            // ADMIN_PASSWORD_HASH (a bcrypt hash, generated via
            // scripts/hash-admin-password.js) is the documented, secure way to
            // set this. ADMIN_PASSWORD (plain text) is accepted as a fallback
            // so a freshly-configured .env still works before that script has
            // been run — prefer ADMIN_PASSWORD_HASH in any real deployment.
            let match;
            if (process.env.ADMIN_PASSWORD_HASH) {
                match = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
            } else if (process.env.ADMIN_PASSWORD) {
                match = password === process.env.ADMIN_PASSWORD;
            } else {
                match = false;
            }
            if (!match) return res.status(401).json({ error: 'Invalid credentials' });
            const user = { id: 'admin', name: 'Admin', email: process.env.ADMIN_EMAIL, role: 'admin' };
            setAuthCookie(res, signToken(user));
            return res.json(user);
        }

        const staff = await Staff.findOne({ email: { $regex: '^' + email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', $options: 'i' } });
        if (!staff || staff.active === false || !staff.password) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        let match;
        if (BCRYPT_RE.test(staff.password)) {
            match = await bcrypt.compare(password, staff.password);
        } else {
            // Lazy migration: this account still has its old plain-text password
            // (the hash script hasn't run for it yet, or hasn't run at all).
            // Accept a matching plain-text password once, then hash it in place
            // so every login after this one goes through bcrypt.
            match = password === staff.password;
            if (match) {
                staff.password = await bcrypt.hash(password, 10);
                await staff.save();
            }
        }
        if (!match) return res.status(401).json({ error: 'Invalid credentials' });

        const user = { id: staff._id, name: staff.name, email: staff.email, role: staff.role === 'admin' ? 'admin' : 'staff' };
        setAuthCookie(res, signToken(user));
        res.json(user);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/logout', requireAuth, (req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
    res.json(req.user);
});

// Every other /api route requires a valid session.
app.use('/api', requireAuth);

// ============ INVOICE NUMBERING ============
// Atomically issues the next number in a series ('INV' or 'GST'). $inc under
// upsert is atomic in MongoDB, so two requests arriving at the same instant
// (from the desktop app and the website, say) can never receive the same
// number — unlike the old approach of scanning existing bills client-side.
async function nextInvoiceNumber(series) {
    const counter = await Counter.findByIdAndUpdate(
        series,
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
    );
    return series + '-' + String(counter.seq).padStart(3, '0');
}

const SERIES_PATTERNS = {
    INV: /^INV-(\d+)$/,
    GST: /^GST-(\d+)$/
};

// Re-seeds one series' counter to the highest number currently in use in the
// bills collection. $max only ever raises the stored seq, so this is safe to
// call any time — at boot, or defensively after an unexpected duplicate-key
// error — without ever reissuing (or rewinding past) a number already in use.
async function reseedCounter(series) {
    const re = SERIES_PATTERNS[series];
    const bills = await Bill.find({ inv: { $regex: '^' + series + '-' } }, { inv: 1 }).lean();
    let maxNum = 0;
    bills.forEach(b => {
        const m = re.exec(b.inv || '');
        if (m) {
            const n = parseInt(m[1], 10);
            if (!isNaN(n) && n > maxNum) maxNum = n;
        }
    });
    await Counter.findByIdAndUpdate(series, { $max: { seq: maxNum } }, { upsert: true });
}

// Seeds each series' counter at startup, so a fresh/redeployed server never
// reissues a number that's already on a bill.
async function seedCounters() {
    for (const series of Object.keys(SERIES_PATTERNS)) {
        await reseedCounter(series);
    }
}

// After deleting a bill, rolls its series' counter back by one — but only if
// this was the latest number issued (seq still equals this bill's number).
// That equality check makes it safe under concurrency: if another bill was
// created in that series since, seq has already moved on and this simply
// matches nothing, leaving the counter alone. Deleting several bills
// newest-first rolls each one back in turn; deleting from the middle never
// touches the counter.
async function maybeRollbackCounter(inv) {
    for (const series of Object.keys(SERIES_PATTERNS)) {
        const m = SERIES_PATTERNS[series].exec(inv || '');
        if (!m) continue;
        const num = parseInt(m[1], 10);
        if (isNaN(num)) return;
        await Counter.findOneAndUpdate({ _id: series, seq: num }, { $inc: { seq: -1 } });
        return;
    }
}

function hashDigestList(rows, mapFn) {
    const h = crypto.createHash('sha1');
    for (let i = 0; i < rows.length; i++) {
        h.update(mapFn(rows[i]));
        h.update('\n');
    }
    return `${rows.length}:${h.digest('hex').slice(0, 16)}`;
}

async function computeSyncState({ webMode = false, isAdmin = true } = {}) {
    const tasks = [
        Bill.find({}, { _id: 1, updatedAt: 1, lastUpdatedAt: 1, total: 1, paid: 1, status: 1 }).sort({ _id: 1 }).lean(),
        Customer.find({}, { _id: 1, updatedAt: 1, name: 1, phone: 1, archived: 1 }).sort({ _id: 1 }).lean(),
        Payment.find({}, { _id: 1, updatedAt: 1, amount: 1, date: 1, customerName: 1 }).sort({ _id: 1 }).lean(),
        Settings.find({ key: { $in: ['store_settings', 'pricing_db'] } }, { key: 1, updatedAt: 1, value: 1 }).lean(),
        (!webMode && isAdmin)
            ? Staff.find({}, { _id: 1, updatedAt: 1, active: 1, role: 1, stats: 1 }).sort({ _id: 1 }).lean()
            : Promise.resolve(null),
        !webMode
            ? Expense.find({}, { _id: 1, updatedAt: 1, amount: 1, date: 1 }).sort({ _id: 1 }).lean()
            : Promise.resolve(null),
        !webMode
            ? Inventory.find({}, { _id: 1, updatedAt: 1, qty: 1, cost: 1, name: 1 }).sort({ _id: 1 }).lean()
            : Promise.resolve(null),
        !webMode
            ? Activity.find({}, { _id: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(200).lean()
            : Promise.resolve(null)
    ];

    const [bills, customers, payments, settingsDocs, staff, expenses, inventory, activity] = await Promise.all(tasks);

    const storeDoc = settingsDocs.find(d => d.key === 'store_settings');
    const pricingDoc = settingsDocs.find(d => d.key === 'pricing_db');
    const hashSetting = (doc) => {
        if (!doc) return 'none';
        return crypto.createHash('sha1')
            .update(String(doc.updatedAt || ''))
            .update(JSON.stringify(doc.value || null))
            .digest('hex').slice(0, 16);
    };

    const state = {
        bills: hashDigestList(bills, b => `${b._id}|${b.updatedAt ? new Date(b.updatedAt).getTime() : ''}|${b.lastUpdatedAt || ''}|${b.total || 0}|${b.paid || 0}|${b.status || ''}`),
        customers: hashDigestList(customers, c => `${c._id}|${c.updatedAt ? new Date(c.updatedAt).getTime() : ''}|${c.name || ''}|${c.phone || ''}|${c.archived ? 1 : 0}`),
        payments: hashDigestList(payments, p => `${p._id}|${p.updatedAt ? new Date(p.updatedAt).getTime() : ''}|${p.amount || 0}|${p.date || ''}|${p.customerName || ''}`),
        storeSettings: hashSetting(storeDoc),
        pricing: hashSetting(pricingDoc)
    };
    if (staff !== null) {
        state.staff = hashDigestList(staff, s => `${s._id}|${s.updatedAt ? new Date(s.updatedAt).getTime() : ''}|${s.active !== false ? 1 : 0}|${s.role || ''}|${JSON.stringify(s.stats || {})}`);
    }
    if (expenses !== null) {
        state.expenses = hashDigestList(expenses, e => `${e._id}|${e.updatedAt ? new Date(e.updatedAt).getTime() : ''}|${e.amount || 0}|${e.date || ''}`);
    }
    if (inventory !== null) {
        state.inventory = hashDigestList(inventory, i => `${i._id}|${i.updatedAt ? new Date(i.updatedAt).getTime() : ''}|${i.qty || 0}|${i.cost || 0}|${i.name || ''}`);
    }
    if (activity !== null) {
        state.activity = hashDigestList(activity, a => `${a._id}|${a.createdAt ? new Date(a.createdAt).getTime() : ''}`);
    }
    return state;
}

app.get('/api/sync/state', async (req, res) => {
    try {
        const webMode = req.query.webMode === '1' || req.query.webMode === 'true';
        const isAdmin = Boolean(req.user && req.user.role === 'admin');
        const state = await computeSyncState({ webMode, isAdmin });
        res.json(state);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ BILLS ============
app.get('/api/bills', async (req, res) => {
    try {
        // 30s back from the request start so writes that were in flight aren't missed.
        const nextSince = new Date(Date.now() - 30000).toISOString();
        if (req.query.since !== undefined) {
            const since = new Date(req.query.since);
            if (typeof req.query.since !== 'string' || isNaN(since)) return res.status(400).json({ error: 'Invalid since' });
            // _id (server clock) also catches new bills: on create, Mongoose copies updatedAt
            // from the client's createdAt string, which can be hours old for outbox replays.
            const sinceId = mongoose.Types.ObjectId.createFromTime(Math.floor(since.getTime() / 1000));
            const [bills, ids] = await Promise.all([
                Bill.find({ $or: [{ updatedAt: { $gte: since } }, { _id: { $gte: sinceId } }] }).lean(),
                Bill.find({}, { _id: 1 }).lean()
            ]);
            return res.json({ bills, ids: ids.map(b => String(b._id)), nextSince });
        }
        const billsPromise = Bill.find().sort({ createdAt: -1 }).lean();
        if (req.query.includeSyncState === '1') {
            const webMode = req.query.webMode === '1' || req.query.webMode === 'true';
            const isAdmin = Boolean(req.user && req.user.role === 'admin');
            const [bills, syncState] = await Promise.all([billsPromise, computeSyncState({ webMode, isAdmin })]);
            return res.json({ bills, nextSince, syncState });
        }
        const bills = await billsPromise;
        res.json(req.query.withCursor ? { bills, nextSince } : bills);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/bills', async (req, res) => {
    try {
        const clientRequestId = req.body.clientRequestId;
        if (clientRequestId) {
            const existing = await Bill.findOne({ clientRequestId });
            if (existing) return res.json(existing);
        }

        const series = req.body.type === 'GST' ? 'GST' : 'INV';
        let inv = await nextInvoiceNumber(series);
        let data = { ...req.body, inv };

        let bill;
        try {
            bill = await Bill.create(data);
        } catch (err) {
            // A retried POST with the same clientRequestId lands here on the
            // sparse unique index instead of creating a duplicate bill.
            if (err.code === 11000 && err.keyPattern && err.keyPattern.clientRequestId && clientRequestId) {
                const existing = await Bill.findOne({ clientRequestId });
                if (existing) return res.json(existing);
            }
            // The counter shouldn't be able to hand out a number that's
            // already on a bill, but if it somehow does (a bill inserted
            // outside this path, the counter never having been seeded, etc.),
            // re-sync it to the collection's actual current max and retry once.
            if (err.code === 11000 && err.keyPattern && err.keyPattern.inv) {
                await reseedCounter(series);
                inv = await nextInvoiceNumber(series);
                data = { ...req.body, inv };
                bill = await Bill.create(data);
            } else {
                throw err;
            }
        }
        res.status(201).json(bill);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/bills/:inv', async (req, res) => {
    try {
        const bill = await Bill.findOneAndUpdate({ inv: req.params.inv }, req.body, { returnDocument: 'after' });
        if (!bill) return res.status(404).json({ error: 'Bill not found' });
        res.json(bill);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/bills/:inv', requireAdmin, async (req, res) => {
    try {
        const deleted = await Bill.findOneAndDelete({ inv: req.params.inv });
        if (deleted) await maybeRollbackCounter(deleted.inv);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ CUSTOMERS ============
app.get('/api/customers', async (req, res) => {
    try {
        const customers = await Customer.find().sort({ name: 1 }).lean();
        res.json(customers);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/customers', async (req, res) => {
    try {
        const existing = await Customer.findOne({
            name: { $regex: new RegExp('^' + (req.body.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') },
            ...(req.body.phone ? { phone: req.body.phone } : {})
        });
        if (existing) return res.json(existing);
        const customer = await Customer.create(req.body);
        res.status(201).json(customer);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/customers/:id', async (req, res) => {
    try {
        const customer = await Customer.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
        res.json(customer);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/customers/:id', async (req, res) => {
    try {
        const id = req.params.id;
        if (mongoose.Types.ObjectId.isValid(id)) {
            await Customer.findByIdAndDelete(id);
        } else {
            await Customer.findOneAndDelete({
                $or: [
                    { name: id },
                    { phone: id }
                ]
            });
        }
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ V2 API (website: paginated / filtered / list-shaped) ============
// Additive only — GET /api/bills and GET /api/customers above still return
// full unpaginated arrays exactly as before, because the desktop app depends
// on that shape.
const BILL_LIST_FIELDS = 'inv date customer phone type total paid status createdBy updatedAt';

function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

app.get('/api/v2/bills', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const filter = {};
        const q = (req.query.q || '').trim();
        if (q) {
            const escaped = escapeRegex(q);
            filter.$or = [
                { inv: { $regex: escaped, $options: 'i' } },
                { customer: { $regex: escaped, $options: 'i' } }
            ];
        }
        if (req.query.type) filter.type = req.query.type;
        if (req.query.status) filter.status = req.query.status;
        if (req.query.from || req.query.to) {
            filter.date = {};
            if (req.query.from) filter.date.$gte = req.query.from;
            if (req.query.to) filter.date.$lte = req.query.to;
        }

        // createdAt is a display string ("24 Sep · 07:12 PM"), not sortable —
        // _id encodes insertion order (and time) reliably instead.
        const isUnfiltered = Object.keys(filter).length === 0;
        const [items, total] = await Promise.all([
            Bill.find(filter, BILL_LIST_FIELDS).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            isUnfiltered ? Bill.estimatedDocumentCount() : Bill.countDocuments(filter)
        ]);
        res.json({ items, total });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/v2/bills/:inv', async (req, res) => {
    try {
        const bill = await Bill.findOne({ inv: req.params.inv }).lean();
        if (!bill) return res.status(404).json({ error: 'Bill not found' });
        res.json(bill);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/v2/customers', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const filter = {};
        const q = (req.query.q || '').trim();
        if (q) {
            const escaped = escapeRegex(q);
            filter.$or = [
                { name: { $regex: escaped, $options: 'i' } },
                { phone: { $regex: escaped, $options: 'i' } }
            ];
        }

        const [items, total] = await Promise.all([
            Customer.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
            Customer.countDocuments(filter)
        ]);
        res.json({ items, total });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/v2/customers/:id', async (req, res) => {
    try {
        const id = req.params.id;
        let customer = mongoose.Types.ObjectId.isValid(id) ? await Customer.findById(id).lean() : null;
        if (!customer) {
            customer = await Customer.findOne({ $or: [{ name: id }, { phone: id }] }).lean();
        }
        if (!customer) return res.status(404).json({ error: 'Customer not found' });

        const [bills, payments] = await Promise.all([
            Bill.find({ customer: customer.name }, BILL_LIST_FIELDS).sort({ _id: -1 }).lean(),
            Payment.find({ customerName: customer.name }).sort({ date: 1, createdAt: 1 }).lean()
        ]);
        res.json({ ...customer, bills, payments });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ STAFF ============
app.get('/api/staff', requireAdmin, async (req, res) => {
    try {
        const staff = await Staff.find().select('-password').lean();
        res.json(staff);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/staff', requireAdmin, async (req, res) => {
    try {
        const data = { ...req.body };
        if (data.password) data.password = await bcrypt.hash(data.password, 10);
        const staff = await Staff.create(data);
        const obj = staff.toObject();
        delete obj.password;
        res.status(201).json(obj);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/staff/:id', requireAdmin, async (req, res) => {
    try {
        const data = { ...req.body };
        if (data.password) data.password = await bcrypt.hash(data.password, 10);
        else delete data.password;
        const staff = await Staff.findByIdAndUpdate(req.params.id, data, { returnDocument: 'after' }).select('-password');
        res.json(staff);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/staff/:id', requireAdmin, async (req, res) => {
    try {
        await Staff.findByIdAndDelete(req.params.id);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ EXPENSES ============
app.get('/api/expenses', async (req, res) => {
    try {
        const expenses = await Expense.find().sort({ date: -1 }).lean();
        res.json(expenses);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/expenses', requireAdmin, async (req, res) => {
    try {
        const expense = await Expense.create(req.body);
        res.status(201).json(expense);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/expenses/:id', requireAdmin, async (req, res) => {
    try {
        await Expense.findByIdAndDelete(req.params.id);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ INVENTORY ============
app.get('/api/inventory', async (req, res) => {
    try {
        const items = await Inventory.find().lean();
        items.forEach(i => { i.id = i._id; });
        res.json(items);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/inventory', requireAdmin, async (req, res) => {
    try {
        const item = await Inventory.create(req.body);
        const obj = item.toObject();
        obj.id = obj._id;
        res.status(201).json(obj);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/inventory/:id', async (req, res) => {
    try {
        const item = await Inventory.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
        if (!item) return res.status(404).json({ error: 'Not found' });
        const obj = item.toObject();
        obj.id = obj._id;
        res.json(obj);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/inventory/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        if (mongoose.Types.ObjectId.isValid(id)) {
            await Inventory.findByIdAndDelete(id);
        } else {
            await Inventory.findOneAndDelete({ name: id });
        }
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ ACTIVITY LOG ============
app.get('/api/activity', async (req, res) => {
    try {
        const logs = await Activity.find().sort({ createdAt: -1 }).limit(200).lean();
        res.json(logs);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/activity', async (req, res) => {
    try {
        const log = await Activity.create(req.body);
        res.status(201).json(log);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ PAYMENTS ============
app.get('/api/payments', async (req, res) => {
    try {
        const filter = {};
        if (req.query.customer) filter.customerName = req.query.customer;
        const payments = await Payment.find(filter).sort({ date: 1, createdAt: 1 }).lean();
        res.json(payments);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/payments', async (req, res) => {
    try {
        let payment;
        try {
            payment = await Payment.create(req.body);
        } catch (err) {
            // A retried POST with the same clientRequestId lands here on the
            // sparse unique index instead of creating a duplicate payment.
            if (err.code === 11000 && err.keyPattern && err.keyPattern.clientRequestId && req.body.clientRequestId) {
                const existing = await Payment.findOne({ clientRequestId: req.body.clientRequestId });
                if (existing) return res.json(existing);
            }
            throw err;
        }
        res.status(201).json(payment);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/payments/:id', async (req, res) => {
    try {
        const payment = await Payment.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
        if (!payment) return res.status(404).json({ error: 'Payment not found' });
        res.json(payment);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/payments/:id', async (req, res) => {
    try {
        await Payment.findByIdAndDelete(req.params.id);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ SETTINGS (dropdown settings, shortcut items) ============
app.get('/api/settings/:key', async (req, res) => {
    try {
        const val = await getCachedSetting(req.params.key);
        res.json(val);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/settings/:key', async (req, res) => {
    if (req.params.key === 'pricing_db' && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    try {
        const doc = await Settings.findOneAndUpdate(
            { key: req.params.key },
            { key: req.params.key, value: req.body.value },
            { upsert: true, returnDocument: 'after' }
        );
        settingsCache.set(req.params.key, { value: doc.value, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS });
        if (reportsRouter && typeof reportsRouter.invalidateSettingsCache === 'function') {
            reportsRouter.invalidateSettingsCache();
        }
        res.json(doc.value);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ CUSTOMER STATEMENTS & REPORTING (admin-only, read-only) ============
const reportsRouter = createReportsRouter();
app.use('/api/reports', reportsRouter);

// ============ CONNECT & START ============
const PORT = process.env.PORT || 5000;

// Connect to MongoDB and (outside Vercel) start the HTTP server.
// On Vercel the platform calls the exported `app` directly as a serverless
// function — no listen() needed (and calling it would cause a timeout).
mongoose.connect(process.env.MONGODB_URI, {
    maxPoolSize: 10,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000
})
    .then(async () => {
        console.log('Connected to MongoDB Atlas');
        await seedCounters();
        if (!process.env.VERCEL) {
            app.listen(PORT, () => {
                console.log(`Server running at http://localhost:${PORT}`);
            });
        }
    })
    .catch(err => {
        console.error('MongoDB connection failed:', err.message);
        console.error('Check your MONGODB_URI in .env file');
        process.exit(1);
    });

module.exports = app;
