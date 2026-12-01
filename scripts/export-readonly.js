// READ-ONLY backup + health check. Writes files under backups/<timestamp>/ and
// prints a report. It never writes to the database: it does not load models/
// (that can trigger index builds) and only calls find() / countDocuments()
// through the raw driver.
//
//   node scripts/export-readonly.js              (needs MONGODB_URI in env)
//   node scripts/export-readonly.js --self-test  (no database, checks the CSV/report logic)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const mongoose = require('mongoose');
const { EJSON } = mongoose.mongo.BSON;

// Real collection names: Mongoose pluralizes model names 'Inventory' -> 'inventories', 'Staff' -> 'staffs'.
const COLLECTIONS = ['bills', 'customers', 'payments', 'expenses', 'inventories', 'staffs', 'settings', 'counters', 'activities'];
const VERCEL_LIMIT_BYTES = 4.5e6;
const SERIES = { INV: /^INV-(\d+)$/, GST: /^GST-(\d+)$/ }; // same patterns as server.js

const num = v => Number(v) || 0;
const r2 = v => Math.round(v * 100) / 100;

function cell(v) {
    if (v === null || v === undefined) return '';
    let s;
    if (v instanceof Date) s = v.toISOString();
    else if (typeof v === 'object' && typeof v.toHexString !== 'function') s = JSON.stringify(v);
    else s = String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCsv = (header, rows) => '﻿' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

// Returns null when items is a string that isn't valid JSON (reported, not hidden).
function parseItems(raw) {
    if (Array.isArray(raw)) return raw;
    if (raw === undefined || raw === null || raw === '') return [];
    if (typeof raw === 'string') {
        try { const p = JSON.parse(raw); return Array.isArray(p) ? p : null; } catch (e) { return null; }
    }
    return null;
}

function idTime(id) {
    return id && typeof id.getTimestamp === 'function' ? id.getTimestamp().toISOString() : '';
}

// data: { <collection>: [docs] }, counts: { <collection>: countDocuments() }
function build(data, counts) {
    const bills = data.bills, payments = data.payments;
    const report = [];
    const warn = msg => report.push('  WARNING: ' + msg);

    report.push('Counts (find / countDocuments):');
    for (const c of COLLECTIONS) {
        report.push(`  ${c.padEnd(12)} ${data[c].length} / ${counts[c]}`);
        if (data[c].length !== counts[c]) warn(`${c}: read ${data[c].length} docs but countDocuments says ${counts[c]} (writes during export?)`);
        if (counts[c] === 0) warn(`${c} is empty or missing`);
    }

    // --- bills.csv + bill-items.csv
    const sorted = [...bills].sort((a, b) =>
        String(a.customer || '').localeCompare(String(b.customer || '')) ||
        String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a._id).localeCompare(String(b._id)));
    const billRows = [], itemRows = [], badItems = [];
    for (const b of sorted) {
        const items = parseItems(b.items);
        if (items === null) badItems.push(b.inv || String(b._id));
        billRows.push([b.inv, b.type, b.date, b.customer, b.phone, b.buyerCompany, b.buyerGSTIN,
            items ? items.length : 'UNPARSEABLE', b.subtotal, b.discountAmount, b.gst, b.total, b.paid,
            r2(Math.max(0, num(b.total) - num(b.paid))), b.status, b.createdBy, b.createdAt, idTime(b._id), b._id]);
        (items || []).forEach((it, i) => itemRows.push([b.inv, b.customer, b.date, i + 1, it.name, it.description,
            it.hsn, it.qty, it.unit, it.price, it.discountPercent, it.taxableValue, it.gstRate,
            it.cgstAmount, it.sgstAmount, it.igstAmount, it.amount]));
    }

    // --- customers.csv (keyed by exact name, the way server.js matches bills/payments)
    const stats = new Map();
    const stat = name => {
        if (!stats.has(name)) stats.set(name, { bills: 0, billed: 0, paid: 0, outstanding: 0, payments: 0, last: '' });
        return stats.get(name);
    };
    for (const b of bills) {
        const s = stat(b.customer || '');
        s.bills++; s.billed += num(b.total); s.paid += num(b.paid);
        s.outstanding += Math.max(0, num(b.total) - num(b.paid));
        if (String(b.date || '') > s.last) s.last = String(b.date);
    }
    for (const p of payments) stat(p.customerName || '').payments += num(p.amount);

    const seen = new Set(), dupNames = new Set();
    const custRow = (c, name, inColl) => {
        const s = stats.get(name) || stat(name);
        return [name, c.phone, c.email, c.gst, s.bills, r2(s.billed), r2(s.paid), r2(s.outstanding), r2(s.payments), s.last, inColl ? 'yes' : 'NO'];
    };
    const custRows = data.customers.map(c => {
        if (seen.has(c.name)) dupNames.add(c.name);
        seen.add(c.name);
        return custRow(c, c.name, true);
    });
    const orphans = [...stats.keys()].filter(n => !seen.has(n));
    for (const n of orphans) custRows.push(custRow({}, n, false));
    custRows.sort((a, b) => String(a[0] || '').localeCompare(String(b[0] || '')));

    // --- payments.csv
    const payRows = [...payments]
        .sort((a, b) => String(a.customerName || '').localeCompare(String(b.customerName || '')) || String(a.date || '').localeCompare(String(b.date || '')))
        .map(p => [p.customerName, p.customerId, p.date, p.amount, p.method, p.notes, p.createdBy, p.createdAt, idTime(p._id), p._id]);

    // --- activities.csv (oldest first; _id order = insertion order)
    const actRows = [...data.activities]
        .sort((a, b) => String(a._id).localeCompare(String(b._id)))
        .map(a => [idTime(a._id), a.timestamp, a.user, a.role, a.action, a.details, a._id]);

    // --- health report: bills
    report.push('', 'Newest 5 bills by _id:');
    [...bills].sort((a, b) => String(b._id).localeCompare(String(a._id))).slice(0, 5)
        .forEach(b => report.push(`  ${String(b.inv).padEnd(10)} ${String(b.customer).slice(0, 30).padEnd(30)} date=${b.date}  created=${idTime(b._id)}`));

    report.push('', 'Invoice numbers vs counters:');
    for (const [series, re] of Object.entries(SERIES)) {
        const nums = bills.map(b => re.exec(b.inv || '')).filter(Boolean).map(m => parseInt(m[1], 10)).sort((a, b) => a - b);
        const max = nums.length ? nums[nums.length - 1] : 0;
        const counter = data.counters.find(c => c._id === series);
        const seq = counter ? counter.seq : undefined;
        const have = new Set(nums), gaps = [];
        for (let i = 1; i < max; i++) if (!have.has(i)) gaps.push(i);
        report.push(`  ${series}: ${nums.length} bills, highest ${series}-${max}, counter seq=${seq === undefined ? 'MISSING' : seq}, possible gaps=${gaps.length}${gaps.length ? ' (' + gaps.slice(0, 20).join(', ') + (gaps.length > 20 ? ', ...' : '') + ')' : ''}`);
        if (seq !== undefined && seq < max) warn(`${series} counter (${seq}) is below highest bill number (${max})`);
        if (seq !== undefined && seq > max) warn(`${series} counter (${seq}) is above highest bill number (${max}): possibly missing ${max + 1}..${seq} (could also be a deleted bill or a failed save)`);
    }
    report.push('  (gaps are possible, not definite: deleting a bill from the middle or a failed save also leaves one)');
    const other = bills.filter(b => !SERIES.INV.test(b.inv || '') && !SERIES.GST.test(b.inv || '')).length;
    if (other) report.push(`  ${other} bills have an invoice number outside INV-/GST-`);
    if (badItems.length) warn(`${badItems.length} bills have items that can't be parsed: ${badItems.slice(0, 10).join(', ')}`);
    if (orphans.length) warn(`${orphans.length} customer names appear on bills/payments but not in customers (rows marked NO in customers.csv)`);
    if (dupNames.size) warn(`duplicate customer names in customers (bill totals are shown on each): ${[...dupNames].slice(0, 10).join(', ')}`);

    const bytes = Buffer.byteLength(JSON.stringify(bills));
    report.push('', `All bills as JSON (what GET /api/bills sends): ${(bytes / 1e6).toFixed(2)} MB`);
    if (bytes > VERCEL_LIMIT_BYTES) warn('over 4.5 MB: Vercel will refuse the /api/bills response, so the website cannot load bills at all');

    const backup = { ...data, staffs: data.staffs.map(({ password, ...rest }) => rest) };
    return {
        report,
        files: {
            'full-backup.json': EJSON.stringify(backup, null, 2, { relaxed: true }),
            'customers.csv': toCsv(['name', 'phone', 'email', 'gstin', 'bills', 'total_billed', 'paid_on_bills', 'outstanding', 'payments_recorded', 'last_bill_date', 'in_customers_collection'], custRows),
            'bills.csv': toCsv(['invoice', 'type', 'date', 'customer', 'phone', 'buyer_company', 'buyer_gstin', 'item_count', 'subtotal', 'discount', 'gst', 'total', 'paid', 'outstanding', 'status', 'created_by', 'created_at_field', 'created_from_id', '_id'], billRows),
            'bill-items.csv': toCsv(['invoice', 'customer', 'date', 'line', 'name', 'description', 'hsn', 'qty', 'unit', 'price', 'discount_percent', 'taxable_value', 'gst_rate', 'cgst', 'sgst', 'igst', 'amount'], itemRows),
            'payments.csv': toCsv(['customer', 'customer_id', 'date', 'amount', 'method', 'notes', 'created_by', 'created_at_field', 'created_from_id', '_id'], payRows),
            'activities.csv': toCsv(['created_from_id', 'timestamp', 'user', 'role', 'action', 'details', '_id'], actRows)
        }
    };
}

async function main() {
    if (!process.env.MONGODB_URI) { console.error('MONGODB_URI is not set.'); process.exit(1); }
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    try {
        const db = mongoose.connection.db;
        console.log('Connected to database: ' + db.databaseName);
        console.log('All collections in it:');
        const all = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).sort();
        for (const name of all) console.log(`  ${name.padEnd(20)} ${await db.collection(name).countDocuments({})}`);
        if (!all.length) console.log('  (none: wrong or empty database?)');
        console.log('');
        const data = {}, counts = {};
        for (const c of COLLECTIONS) {
            data[c] = await db.collection(c).find({}).toArray();
            counts[c] = await db.collection(c).countDocuments({});
        }
        const { report, files } = build(data, counts);
        const dir = path.join(__dirname, '..', 'backups', new Date().toISOString().replace(/[:.]/g, '-'));
        fs.mkdirSync(dir, { recursive: true });
        for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content, 'utf8');
        console.log(report.join('\n'));
        console.log('\nFiles written to ' + dir);
    } finally {
        await mongoose.connection.close();
    }
}

function selfTest() {
    const { ObjectId } = mongoose.Types;
    const id = () => new ObjectId();
    const data = {
        bills: [
            { _id: id(), inv: 'INV-001', date: '2026-01-02', customer: 'Ali, "A"', total: 100, paid: 40, items: '[{"name":"Card","qty":2,"amount":100}]' },
            { _id: id(), inv: 'INV-003', date: '2026-02-01', customer: 'Ali, "A"', total: 50, paid: 80, items: [{ name: 'Flex' }] },
            { _id: id(), inv: 'GST-001', date: '2026-03-01', customer: 'Ghost', total: 10, paid: 0, items: 'not json' }
        ],
        customers: [{ _id: id(), name: 'Ali, "A"', phone: '9', gst: 'X1' }],
        payments: [{ _id: id(), customerName: 'Ali, "A"', amount: 25, date: '2026-02-05' }],
        expenses: [], inventories: [],
        staffs: [{ _id: id(), name: 'S', password: 'secret-hash' }],
        settings: [], counters: [{ _id: 'INV', seq: 3 }, { _id: 'GST', seq: 2 }],
        activities: [{ _id: id(), user: 'S', action: 'Deleted bill', details: 'INV-002, "x"' }]
    };
    const counts = Object.fromEntries(COLLECTIONS.map(c => [c, data[c].length]));
    const { report, files } = build(data, counts);
    const text = report.join('\n');
    const cust = files['customers.csv'];

    assert(cust.startsWith('﻿name,'), 'BOM + header');
    // Ali: 2 bills, billed 150, paid 120, outstanding max(0,60)+max(0,-30)=60, payments 25
    assert(cust.includes('"Ali, ""A""",9,,X1,2,150,120,60,25,2026-02-01,yes'), 'customer totals + quoting');
    assert(cust.includes('Ghost,,,,1,10,0,10,0,2026-03-01,NO'), 'orphan customer row');
    assert(files['bill-items.csv'].includes('INV-001,"Ali, ""A""",2026-01-02,1,Card,,,2,,,,,,,,,100'), 'string items parsed');
    assert(files['bills.csv'].includes('UNPARSEABLE'), 'bad items flagged in bills.csv');
    assert(!files['full-backup.json'].includes('secret-hash'), 'staff password dropped');
    assert(files['full-backup.json'].includes('"$oid"'), 'backup keeps ObjectId types');
    assert(/INV: 2 bills, highest INV-3, counter seq=3, possible gaps=1 \(2\)/.test(text), 'INV gaps');
    assert(/GST counter \(2\) is above highest bill number \(1\): possibly missing 2\.\.2/.test(text), 'GST counter warning');
    assert(files['activities.csv'].includes(',S,,Deleted bill,"INV-002, ""x""",'), 'activities.csv');
    assert(/1 bills have items that can't be parsed: GST-001/.test(text), 'bad items warning');
    assert(/expenses is empty or missing/.test(text), 'empty collection warning');
    console.log('self-test passed');
}

if (process.argv.includes('--self-test')) selfTest();
else main().catch(e => { console.error('Export failed:', e.message); process.exit(1); });
