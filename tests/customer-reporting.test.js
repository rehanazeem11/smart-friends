'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');

// Ensure isolated test JWT secret (never touches .env or MongoDB)
process.env.JWT_SECRET = process.env.JWT_SECRET || 'isolated-test-secret-key-do-not-use-in-prod';

const reporting = require('../lib/customer-reporting');
const createReportsRouter = require('../routes/reports');
const SFStatementPDF = require('../public/shared/statement-pdf');
const SFDirectoryExport = require('../public/shared/directory-export');
const { signToken, COOKIE_NAME, requireAuth } = require('../middleware/auth');

/* ============================================================
   SYNTHETIC MOCK DATASET & IN-MEMORY MONGOOSE QUERY SHIM
   ============================================================ */
function makeMockDataset() {
    const customers = [
        { _id: '64a000000000000000000001', name: 'Zero Purchase Client', phone: '9000000001', email: 'zero@example.com', gst: '', archived: false },
        { _id: '64a000000000000000000002', name: 'Single Inv Paid', phone: '9000000002', email: '', gst: '36AAAAA0000A1Z5', archived: false },
        { _id: '64a000000000000000000003', name: 'Multi Inv Partial', phone: '9000000003', email: 'multi@example.com', gst: '', archived: false },
        { _id: '64a000000000000000000004', name: 'POS And MarkPaid Client', phone: '9000000004', archived: false },
        { _id: '64a000000000000000000005', name: 'Legacy Undated Client', phone: '9000000005', archived: false },
        { _id: '64a000000000000000000006', name: 'Same Name Client', phone: '9111111111', archived: false },
        { _id: '64a000000000000000000007', name: 'Same Name Client', phone: '9222222222', archived: false },
        { _id: '64a000000000000000000008', name: 'Archived GST Client', phone: '9000000008', gst: '36BBBBB1111B1Z2', archived: true },
        { _id: '64a000000000000000000009', name: '=CMD("calc") Formula Co', phone: '+91-9000000009', archived: false }
    ];

    const bills = [
        // Single Inv Paid (paid via Payment doc in same month)
        {
            _id: 'b1', inv: 'INV-101', date: '2026-10-10', customer: 'Single Inv Paid', phone: '9000000002',
            billTo: '12 MG Road, Hyderabad', type: 'Normal',
            items: [{ name: 'Flex Banner', qty: 2, unit: 'sqft', price: 250, amount: 500 }],
            subtotal: 500, gst: 0, total: 500, paid: 500, status: 'paid'
        },
        // Multi Inv Partial: Oct bill (1000), Nov bill (800), Dec bill (400)
        // Payment 1: 600 on 2026-10-20; Payment 2: 500 on 2026-11-15; Payment 3: 200 on 2026-12-05
        // Total billed = 2200, total bill.paid = 1300 (matches Payments 600+500+200 = 1300 -> NO double counting!)
        {
            _id: 'b2', inv: 'INV-201', date: '2026-10-05', customer: 'Multi Inv Partial', phone: '9000000003',
            billTo: 'Plot 7, Jubilee Hills', type: 'Counter',
            items: [{ name: '300 GSM Card', description: 'Matte finish both sides with extra UV coating and very long specification notes for wrapping test '.repeat(3), qty: 100, unit: 'sheet', price: 10, amount: 1000 }],
            subtotal: 1000, gst: 0, total: 1000, paid: 1000, status: 'paid'
        },
        {
            _id: 'b3', inv: 'INV-202', date: '2026-11-10', customer: 'Multi Inv Partial', phone: '9000000003',
            billTo: 'Plot 7, Jubilee Hills (Updated)', type: 'Normal',
            items: [{ name: 'Sticker Sheet', qty: 40, unit: 'sheet', price: 20, amount: 800 }],
            subtotal: 800, gst: 0, total: 800, paid: 300, status: 'partial'
        },
        {
            _id: 'b4', inv: 'INV-203', date: '2026-12-02', customer: 'Multi Inv Partial', phone: '9000000003',
            billTo: 'Plot 7, Jubilee Hills (Updated)', type: 'Normal',
            items: [{ name: 'Brochure', qty: 10, unit: 'pcs', price: 40, amount: 400 }],
            subtotal: 400, gst: 0, total: 400, paid: 0, status: 'outstanding'
        },
        // POS initial payment (300) + Mark-as-paid (500) with NO Payment doc on b5, plus recorded Payment (200) on b6
        {
            _id: 'b5', inv: 'INV-301', date: '2026-10-01', customer: 'POS And MarkPaid Client', phone: '9000000004',
            type: 'Normal', items: [{ name: 'Poster', qty: 10, unit: 'pcs', price: 80, amount: 800 }],
            total: 800, paid: 800, status: 'paid'
        },
        {
            _id: 'b6', inv: 'INV-302', date: '2026-11-05', customer: 'POS And MarkPaid Client', phone: '9000000004',
            type: 'Normal', items: [{ name: 'Flyer', qty: 100, unit: 'pcs', price: 5, amount: 500 }],
            total: 500, paid: 200, status: 'partial'
        },
        // Legacy undated payment client
        {
            _id: 'b7', inv: 'INV-401', date: '2026-11-01', customer: 'Legacy Undated Client', phone: '9000000005',
            type: 'Normal', items: [{ name: 'Signage', qty: 1, unit: 'job', price: 1000, amount: 1000 }],
            total: 1000, paid: 400, status: 'partial'
        },
        // Duplicate-name isolation
        {
            _id: 'b8', inv: 'INV-501', date: '2026-11-02', customer: 'Same Name Client', phone: '9111111111',
            billTo: 'Address One', type: 'Normal', items: [{ name: 'Item A', qty: 1, unit: 'pcs', price: 300, amount: 300 }],
            total: 300, paid: 0, status: 'outstanding'
        },
        {
            _id: 'b9', inv: 'INV-502', date: '2026-11-03', customer: 'Same Name Client', phone: '9222222222',
            billTo: 'Address Two', type: 'Normal', items: [{ name: 'Item B', qty: 1, unit: 'pcs', price: 900, amount: 900 }],
            total: 900, paid: 900, status: 'paid'
        },
        // Archived GST client (no customer.address, address pulled from buyerAddress)
        {
            _id: 'b10', inv: 'GST-001', date: '2026-11-12', customer: 'Archived GST Client', phone: '9000000008',
            buyerAddress: '88 Industrial Area', buyerCity: 'Hyderabad', buyerState: 'Telangana', buyerGSTIN: '36BBBBB1111B1Z2',
            type: 'GST',
            items: [{ name: 'Offset Catalog', qty: 100, unit: 'Nos', price: 50, discountPercent: 10, taxableValue: 4500, gstRate: 18, cgstAmount: 405, sgstAmount: 405, igstAmount: 0, amount: 5310 }],
            subtotal: 4500, gst: 810, total: 5310, paid: 0, status: 'outstanding'
        },
        // Formula injection client
        {
            _id: 'b11', inv: 'INV-601', date: '2026-11-20', customer: '=CMD("calc") Formula Co', phone: '+91-9000000009',
            billTo: '+SUM(A1:A2)', type: 'Normal', items: [{ name: 'Card', qty: 1, unit: 'box', price: 200, amount: 200 }],
            total: 200, paid: 0, status: 'outstanding'
        }
    ];

    const payments = [
        { _id: 'p1', customerName: 'Single Inv Paid', amount: 500, date: '2026-10-10', method: 'UPI', notes: 'Full payment' },
        { _id: 'p2', customerName: 'Multi Inv Partial', amount: 600, date: '2026-10-20', method: 'Cash', notes: 'Advance' },
        { _id: 'p3', customerName: 'Multi Inv Partial', amount: 500, date: '2026-11-15', method: 'UPI', notes: 'Part 2' },
        { _id: 'p4', customerName: 'Multi Inv Partial', amount: 200, date: '2026-12-05', method: 'Bank', notes: 'Part 3' },
        { _id: 'p5', customerName: 'POS And MarkPaid Client', amount: 200, date: '2026-11-08', method: 'Cash', notes: 'Recorded payment' },
        { _id: 'p6', customerName: 'Legacy Undated Client', amount: 400, date: '', method: 'Cash', notes: 'Legacy without date' },
        { _id: 'p7', customerName: 'Same Name Client', phone: '9222222222', amount: 900, date: '2026-11-03', method: 'Cash', notes: 'For 9222' }
    ];

    const storeSettings = {
        name: 'SMART FRIENDS',
        address: '11-5-449, opp. Shah function Hall, Hari Nagar, Red Hills',
        phone: '9398752735',
        email: 'smartfriends.info@gmail.com',
        gst: '36ACWFS4518D1ZS'
    };

    return { customers, bills, payments, storeSettings };
}

function createMockModel(rows) {
    function matchDoc(doc, query) {
        if (!query || !Object.keys(query).length) return true;
        for (const [k, cond] of Object.entries(query)) {
            if (k === '$or') {
                if (!cond.some(sub => matchDoc(doc, sub))) return false;
                continue;
            }
            const val = doc[k];
            if (cond && typeof cond === 'object' && !(cond instanceof RegExp)) {
                if ('$ne' in cond && val === cond.$ne) return false;
                if ('$in' in cond) {
                    const matched = cond.$in.some(item => item instanceof RegExp ? item.test(String(val || '')) : String(item) === String(val));
                    if (!matched) return false;
                }
                if ('$regex' in cond) {
                    const re = new RegExp(cond.$regex, cond.$options || '');
                    if (!re.test(String(val || ''))) return false;
                }
            } else if (cond instanceof RegExp) {
                if (!cond.test(String(val || ''))) return false;
            } else {
                if (String(val) !== String(cond)) return false;
            }
        }
        return true;
    }

    function wrapCursor(list) {
        let arr = list.map(r => ({ ...r }));
        return {
            sort(spec) {
                const key = Object.keys(spec)[0];
                const dir = spec[key] || 1;
                arr.sort((a, b) => String(a[key] || '').localeCompare(String(b[key] || '')) * dir);
                return this;
            },
            lean() {
                return Promise.resolve(arr);
            }
        };
    }

    return {
        find(query = {}) {
            return wrapCursor(rows.filter(r => matchDoc(r, query)));
        },
        findById(id) {
            const found = rows.find(r => String(r._id) === String(id)) || null;
            return { lean: () => Promise.resolve(found ? { ...found } : null) };
        },
        findOne(query = {}) {
            const found = rows.find(r => matchDoc(r, query)) || null;
            return { lean: () => Promise.resolve(found ? { ...found } : null) };
        }
    };
}

function makeFakeJsPdf() {
    const calls = { pagesAdded: 0, textCalls: [], autoTables: [], setPageCalls: [] };
    class FakeJsPDF {
        constructor() {
            this.pages = 1;
            this.currentPage = 1;
            this.lastAutoTable = { finalY: 90 };
            this.internal = {
                pageSize: { getWidth: () => 210, getHeight: () => 297 },
                getNumberOfPages: () => this.pages
            };
        }
        addPage() { this.pages++; this.currentPage = this.pages; calls.pagesAdded++; }
        setPage(p) { this.currentPage = p; calls.setPageCalls.push(p); }
        setFont() {}
        setFontSize() {}
        setTextColor() {}
        setDrawColor() {}
        setFillColor() {}
        setLineWidth() {}
        line() {}
        rect() {}
        roundedRect() {}
        addImage() {}
        splitTextToSize(txt) { return String(txt || '').match(/.{1,45}/g) || ['']; }
        text(txt) { calls.textCalls.push(Array.isArray(txt) ? txt.join(' ') : String(txt)); }
        autoTable(opts) {
            calls.autoTables.push(opts);
            if ((opts.body || []).length > 8) {
                this.addPage();
                this.lastAutoTable = { finalY: 120 };
            } else {
                this.lastAutoTable = { finalY: Math.min(250, (opts.startY || 60) + 25) };
            }
        }
        output(type) {
            return type === 'arraybuffer' ? new Uint8Array([37, 80, 68, 70]).buffer : '';
        }
        save() {}
    }
    return { FakeJsPDF, calls };
}

function requestJson(baseUrl, path, cookie) {
    return new Promise((resolve, reject) => {
        const req = http.request(baseUrl + path, {
            method: 'GET',
            headers: cookie ? { Cookie: cookie } : {}
        }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                let parsed = null;
                try { parsed = JSON.parse(body); } catch (e) {}
                resolve({ status: res.statusCode, headers: res.headers, body: parsed });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function runTests() {
    const data = makeMockDataset();
    const buckets = reporting.matchAndGroupCustomerData(data.customers, data.bills, data.payments);
    const byId = id => buckets.find(b => b.customer._id === id);

    // 1. Customer with no purchases
    const stmtZero = reporting.buildCustomerStatement(byId('64a000000000000000000001'), { allTime: true });
    assert.strictEqual(stmtZero.summary.openingBalance, 0);
    assert.strictEqual(stmtZero.summary.closingOutstandingBalance, 0);
    assert.strictEqual(stmtZero.bills.length, 0);

    // 2 & 4. Customer with one invoice, fully paid (no double counting!)
    const stmtSingle = reporting.buildCustomerStatement(byId('64a000000000000000000002'), { allTime: true });
    assert.strictEqual(stmtSingle.summary.lifetimeTotalBilled, 500);
    assert.strictEqual(stmtSingle.summary.lifetimeTotalPaid, 500);
    assert.strictEqual(stmtSingle.summary.lifetimeOutstanding, 0);
    assert.strictEqual(stmtSingle.summary.periodDirectBillPayments, 0, 'Must NOT double count Payment + bill.paid');
    assert.strictEqual(stmtSingle.reconciliation.balanceStatus, 'verified');

    // 3, 5, 6, 8, 11, 12, 13, 14, 15. Multi-invoice partial customer with period boundary
    // Period: 2026-11-01 to 2026-11-30
    // Before Nov: INV-201 (1000) - p2 (600) => Opening Balance = 400
    // In Nov: INV-202 (800) - p3 (500) => Closing Balance = 400 + 800 - 500 = 700
    // Outside Nov: INV-203 (400 on Dec 2), p4 (200 on Dec 5)
    const stmtNov = reporting.buildCustomerStatement(byId('64a000000000000000000003'), {
        from: '2026-11-01', to: '2026-11-30'
    });
    assert.strictEqual(stmtNov.summary.openingBalance, 400);
    assert.strictEqual(stmtNov.summary.periodBilled, 800);
    assert.strictEqual(stmtNov.summary.periodTotalPayments, 500);
    assert.strictEqual(stmtNov.summary.closingOutstandingBalance, 700);
    assert.strictEqual(stmtNov.summary.lifetimeTotalBilled, 2200);
    assert.strictEqual(stmtNov.summary.lifetimeTotalPaid, 1300);
    assert.strictEqual(stmtNov.summary.lifetimeOutstanding, 900);
    assert.strictEqual(stmtNov.bills.length, 1);
    assert.strictEqual(stmtNov.bills[0].inv, 'INV-202');
    assert.strictEqual(stmtNov.payments.length, 1);
    assert.strictEqual(stmtNov.payments[0].amount, 500);
    assert.strictEqual(stmtNov.payments[0].runningBalance, 700);

    // All-time for Multi Inv Partial
    const stmtAll = reporting.buildCustomerStatement(byId('64a000000000000000000003'), { allTime: true });
    assert.strictEqual(stmtAll.summary.closingOutstandingBalance, 900);
    assert.strictEqual(stmtAll.bills.length, 3);
    assert.strictEqual(stmtAll.payments.length, 3);

    // 7 & 9. Initial POS payment / direct Mark-as-Paid (no Payment doc) + recorded Payment
    // Total billed = 1300, bill.paid = 1000 (800 direct on b5 + 200 recorded p5)
    const stmtPos = reporting.buildCustomerStatement(byId('64a000000000000000000004'), {
        from: '2026-11-01', to: '2026-11-30'
    });
    assert.strictEqual(stmtPos.summary.openingBalance, 0, 'Oct paid bill settled before Nov');
    assert.strictEqual(stmtPos.summary.periodBilled, 500);
    assert.strictEqual(stmtPos.summary.periodVerifiedPayments, 200);
    assert.strictEqual(stmtPos.summary.closingOutstandingBalance, 300);
    assert.strictEqual(stmtPos.reconciliation.balanceStatus, 'estimated_historical');
    assert.ok(stmtPos.reconciliation.limitations.length > 0);

    // 10. Legacy payment without reliable date (never fabricate date!)
    const stmtLegacy = reporting.buildCustomerStatement(byId('64a000000000000000000005'), {
        from: '2026-11-01', to: '2026-11-30'
    });
    assert.strictEqual(stmtLegacy.payments.length, 0, 'Undated payment must NOT be forced into Nov');
    assert.strictEqual(stmtLegacy.undatedPayments.length, 1);
    assert.strictEqual(stmtLegacy.reconciliation.hasUndatedTransactions, true);
    assert.strictEqual(stmtLegacy.reconciliation.canComputeRunningBalance, false);

    // 17. Customers with identical names must remain isolated
    const stmtSame1 = reporting.buildCustomerStatement(byId('64a000000000000000000006'), { allTime: true });
    const stmtSame2 = reporting.buildCustomerStatement(byId('64a000000000000000000007'), { allTime: true });
    assert.strictEqual(stmtSame1.summary.lifetimeOutstanding, 300);
    assert.strictEqual(stmtSame1.customer.address, 'Address One');
    assert.strictEqual(stmtSame2.summary.lifetimeOutstanding, 0);
    assert.strictEqual(stmtSame2.customer.address, 'Address Two');

    // 16, 18, 19. Archived GST customer with address resolved from buyerAddress
    const stmtGst = reporting.buildCustomerStatement(byId('64a000000000000000000008'), { allTime: true });
    assert.strictEqual(stmtGst.customer.archived, true);
    assert.strictEqual(stmtGst.customer.address, '88 Industrial Area, Hyderabad, Telangana');
    assert.strictEqual(stmtGst.bills[0].type, 'GST');
    assert.strictEqual(stmtGst.summary.lifetimeOutstanding, 5310);

    // 20 & 21. PDF generator (long descriptions, multi-page, page footers, unique filenames)
    const { FakeJsPDF, calls } = makeFakeJsPdf();
    global.jspdf = { jsPDF: FakeJsPDF };
    // Add 10 bills to test multi-page PDF
    const multiPageBucket = {
        customer: data.customers[2],
        bills: Array.from({ length: 12 }, (_, i) => ({
            ...data.bills[1],
            _id: 'mp_' + i,
            inv: 'INV-MP-' + (i + 1),
            date: '2026-11-' + String((i % 28) + 1).padStart(2, '0')
        })),
        payments: data.payments.filter(p => p.customerName === 'Multi Inv Partial')
    };
    const mpStmt = reporting.buildCustomerStatement(multiPageBucket, { allTime: true });
    assert.ok(Array.isArray(mpStmt.productsSummary) && mpStmt.productsSummary.length === 1);
    assert.strictEqual(mpStmt.productsSummary[0].totalQty, 1200);
    assert.strictEqual(mpStmt.productsSummary[0].totalAmount, 12000);
    const pdfDoc = SFStatementPDF.createStatementPdfDoc(mpStmt, data.storeSettings, '');
    assert.ok(pdfDoc.internal.getNumberOfPages() >= 2, 'Should span multiple pages for many invoices');
    assert.ok(calls.setPageCalls.length >= 2, 'Should stamp footers on every page');
    assert.ok(calls.autoTables.every(t => t.showHead === 'everyPage'));

    const combinedDoc = SFStatementPDF.createCombinedStatementsPdfDoc([stmtSingle, stmtAll], data.storeSettings, '');
    assert.ok(combinedDoc.internal.getNumberOfPages() >= 2, 'Combined bulk PDF must include multiple customers');

    const dir = reporting.buildCustomerDirectory(data.customers, data.bills, data.payments, {});
    const dirPdf = SFStatementPDF.createDirectoryPdfDoc(dir.customers, data.storeSettings, '');
    assert.ok(dirPdf.internal.getNumberOfPages() >= 1, 'Directory PDF should render cleanly');

    const usedNames = new Set();
    const fn1 = SFStatementPDF.buildStatementFilename({ id: '111111', name: 'Same Name Client' }, { allTime: true }, usedNames);
    const fn2 = SFStatementPDF.buildStatementFilename({ id: '222222', name: 'Same Name Client' }, { allTime: true }, usedNames);
    assert.notStrictEqual(fn1, fn2, 'Duplicate customer names must yield unique sanitized PDF filenames');

    // 22. Bulk export of 60 synthetic customers in batches of 20
    const bulk60Custs = Array.from({ length: 60 }, (_, i) => ({
        _id: `64b00000000000000000${String(i + 1).padStart(4, '0')}`,
        name: `Bulk Customer ${String(i + 1).padStart(2, '0')}`,
        phone: `980000${String(i + 1).padStart(4, '0')}`
    }));
    const bulk60Bills = bulk60Custs.map((c, i) => ({
        _id: 'bb_' + i, inv: 'INV-B-' + (i + 1), date: '2026-11-15',
        customer: c.name, phone: c.phone, total: 100 * (i + 1), paid: i % 2 === 0 ? 100 * (i + 1) : 0
    }));
    const b1 = reporting.buildCustomerStatementsBatch(bulk60Custs, bulk60Bills, [], { allTime: true }, { page: 1, limit: 20 });
    const b2 = reporting.buildCustomerStatementsBatch(bulk60Custs, bulk60Bills, [], { allTime: true }, { page: 2, limit: 20 });
    const b3 = reporting.buildCustomerStatementsBatch(bulk60Custs, bulk60Bills, [], { allTime: true }, { page: 3, limit: 20 });
    assert.strictEqual(b1.totalCustomers, 60);
    assert.strictEqual(b1.totalPages, 3);
    assert.strictEqual(b1.statements.length, 20);
    assert.strictEqual(b2.statements.length, 20);
    assert.strictEqual(b3.statements.length, 20);
    assert.strictEqual(b3.hasMore, false);

    // 23. Directory CSV, Excel workbook & formula injection sanitization
    assert.strictEqual(dir.totalCount, 9);
    const csv = SFDirectoryExport.buildDirectoryCsvString(dir.customers);
    assert.ok(csv.includes("'=CMD(\"\"calc\"\") Formula Co"), 'Formula injection starting with = must be neutralized');
    assert.ok(csv.includes("'+91-9000000009"), 'Leading + must be neutralized');
    assert.ok(csv.includes("'+SUM(A1:A2)"), 'Formula in address must be neutralized');

    const addedRows = [];
    const FakeExcelJS = {
        Workbook: class {
            constructor() {
                this.xlsx = { writeBuffer: async () => Buffer.from('XLSX_OK') };
            }
            addWorksheet(name, opts) {
                assert.strictEqual(name, 'Customer Directory');
                assert.strictEqual(opts.views[0].state, 'frozen');
                assert.strictEqual(opts.views[0].ySplit, 1);
                return {
                    columns: [],
                    autoFilter: null,
                    getRow() { return { font: null, fill: null, alignment: null, height: 0 }; },
                    addRow(obj) {
                        const cells = {};
                        const rowProxy = {
                            font: null,
                            fill: null,
                            getCell(key) {
                                if (!cells[key]) cells[key] = {};
                                return cells[key];
                            }
                        };
                        addedRows.push({ obj, cells });
                        return rowProxy;
                    }
                };
            }
        }
    };
    const xlsxBuf = await SFDirectoryExport.buildDirectoryWorkbookBuffer(dir.customers, FakeExcelJS);
    assert.ok(Buffer.isBuffer(xlsxBuf));
    assert.strictEqual(addedRows.length, dir.customers.length + 1, 'Includes total summary row');
    assert.strictEqual(addedRows[0].cells.phone.numFmt, '@', 'Phone formatted as text');
    assert.strictEqual(addedRows[0].cells.gst.numFmt, '@', 'GST formatted as text');
    assert.strictEqual(addedRows[0].cells.lifetimeOutstandingBalance.numFmt, '"₹"#,##0.00');

    // 24, 25, 26. Express API Integration + Auth + Date Validation + NoSQL Injection Safety (Zero MongoDB)
    const app = express();
    app.use(cookieParser());
    app.use('/api', requireAuth);
    app.use('/api/reports', createReportsRouter({
        Customer: createMockModel(data.customers),
        Bill: createMockModel(data.bills),
        Payment: createMockModel(data.payments),
        Settings: createMockModel([{ key: 'store_settings', value: data.storeSettings }]),
        mongoose: { Types: { ObjectId: { isValid: id => /^[0-9a-fA-F]{24}$/.test(String(id)) } } }
    }));

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const staffCookie = `${COOKIE_NAME}=${signToken({ id: 'staff1', name: 'Staff', role: 'staff' })}`;
    const adminCookie = `${COOKIE_NAME}=${signToken({ id: 'admin', name: 'Admin', role: 'admin' })}`;

    try {
        // Unauthenticated -> 401
        const r401 = await requestJson(baseUrl, '/api/reports/customer-directory');
        assert.strictEqual(r401.status, 401);

        // Staff -> 403
        const r403a = await requestJson(baseUrl, '/api/reports/customer-directory', staffCookie);
        const r403b = await requestJson(baseUrl, '/api/reports/customer-statement?customerId=64a000000000000000000003&allTime=true', staffCookie);
        const r403c = await requestJson(baseUrl, '/api/reports/customer-statements-batch?allTime=true', staffCookie);
        assert.strictEqual(r403a.status, 403);
        assert.strictEqual(r403b.status, 403);
        assert.strictEqual(r403c.status, 403);

        // Invalid date range & NoSQL injection object query -> 400 / safely neutralized
        const rBadDate1 = await requestJson(baseUrl, '/api/reports/customer-statement?customerId=64a000000000000000000003&from=2026-12-10&to=2026-11-01', adminCookie);
        const rBadDate2 = await requestJson(baseUrl, '/api/reports/customer-statement?customerId=64a000000000000000000003&from=2026-02-30&to=2026-03-01', adminCookie);
        const rNoSql = await requestJson(baseUrl, '/api/reports/customer-statement?customerId[$ne]=1&allTime=true', adminCookie);
        assert.strictEqual(rBadDate1.status, 400);
        assert.strictEqual(rBadDate2.status, 400);
        assert.strictEqual(rNoSql.status, 400);

        // Missing customer -> 404
        const r404 = await requestJson(baseUrl, '/api/reports/customer-statement?customerId=64a000000000000000000999&allTime=true', adminCookie);
        assert.strictEqual(r404.status, 404);

        // Admin valid request -> 200 + no-store cache header
        const rOk = await requestJson(baseUrl, '/api/reports/customer-statement?customerId=64a000000000000000000003&from=2026-11-01&to=2026-11-30', adminCookie);
        assert.strictEqual(rOk.status, 200);
        assert.ok(String(rOk.headers['cache-control']).includes('no-store'));
        assert.strictEqual(rOk.body.statement.summary.closingOutstandingBalance, 700);

        // Batch endpoint
        const rBatch = await requestJson(baseUrl, '/api/reports/customer-statements-batch?allTime=true&page=1&limit=5&filterStatus=outstanding', adminCookie);
        assert.strictEqual(rBatch.status, 200);
        assert.ok(rBatch.body.statements.every(s => s.summary.lifetimeOutstanding > 0));
    } finally {
        await new Promise(resolve => server.close(resolve));
    }

    console.log('ALL CUSTOMER REPORTING & SECURITY TESTS PASSED');
}

runTests().catch(err => {
    console.error('TEST FAILURE:', err);
    process.exit(1);
});
