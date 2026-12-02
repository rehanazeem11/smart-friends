'use strict';

/**
 * Read-only Customer Ledger, Statement Reconciliation & Directory Reporting Engine.
 *
 * Pure, database-agnostic functions so reporting math can be verified with
 * synthetic datasets without touching production MongoDB.
 */

const TIMEZONE = 'Asia/Kolkata';
const EPSILON = 0.01;

const kolkataDateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

const kolkataDisplayFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric'
});

const kolkataDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
});

function round2(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseNum(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (val === null || val === undefined || val === '') return 0;
    const cleaned = String(val).replace(/[^0-9.-]+/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
}

function normName(s) {
    return String(s || '').trim().toLowerCase();
}

function normPhone(s) {
    return String(s || '').replace(/\s+/g, '').trim();
}

function getTodayKolkata() {
    return kolkataDateFormatter.format(new Date());
}

function formatKolkataDateTimeNow() {
    return kolkataDateTimeFormatter.format(new Date()) + ' IST';
}

function parseValidYmd(str) {
    if (typeof str !== 'string') return null;
    const trimmed = str.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (
        dt.getUTCFullYear() !== y ||
        dt.getUTCMonth() !== mo - 1 ||
        dt.getUTCDate() !== d
    ) {
        return null;
    }
    return trimmed;
}

function formatDisplayDate(ymd) {
    if (!ymd) return '—';
    const valid = parseValidYmd(ymd);
    if (!valid) return String(ymd);
    const [y, mo, d] = valid.split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1, d, 6, 0, 0));
    return kolkataDisplayFormatter.format(dt);
}

/**
 * Normalizes a stored business date to YYYY-MM-DD in Asia/Kolkata.
 * Never fabricates a payment date when fallbackDoc is null.
 */
function toKolkataYmd(rawDate, fallbackDoc) {
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
        return { ymd: kolkataDateFormatter.format(rawDate), estimated: false };
    }
    if (typeof rawDate === 'string') {
        const trimmed = rawDate.trim();
        const exactYmd = parseValidYmd(trimmed);
        if (exactYmd) {
            return { ymd: exactYmd, estimated: false };
        }
        if (trimmed) {
            const parsed = new Date(trimmed);
            if (!isNaN(parsed.getTime())) {
                return { ymd: kolkataDateFormatter.format(parsed), estimated: false };
            }
        }
    }
    if (fallbackDoc) {
        if (fallbackDoc.createdAt instanceof Date && !isNaN(fallbackDoc.createdAt.getTime())) {
            return { ymd: kolkataDateFormatter.format(fallbackDoc.createdAt), estimated: true };
        }
        if (typeof fallbackDoc.createdAt === 'string') {
            const cYmd = parseValidYmd(fallbackDoc.createdAt.slice(0, 10));
            if (cYmd) return { ymd: cYmd, estimated: true };
        }
        if (fallbackDoc._id && typeof fallbackDoc._id.getTimestamp === 'function') {
            const ts = fallbackDoc._id.getTimestamp();
            if (!isNaN(ts.getTime())) {
                return { ymd: kolkataDateFormatter.format(ts), estimated: true };
            }
        }
    }
    return { ymd: null, estimated: false };
}

function validateDateRange(input = {}) {
    const { allTime } = input;
    const from = input.from !== undefined ? input.from : input.fromDate;
    const to = input.to !== undefined ? input.to : input.toDate;
    const isAllTime = allTime === true || allTime === 'true' || allTime === '1';
    if (isAllTime) {
        return { allTime: true, fromDate: null, toDate: null };
    }
    if (!from && !to) {
        return { allTime: true, fromDate: null, toDate: null };
    }
    const fromDate = from ? parseValidYmd(String(from)) : null;
    const toDate = to ? parseValidYmd(String(to)) : null;

    if (from && !fromDate) {
        const err = new Error('Invalid From Date. Expected YYYY-MM-DD.');
        err.statusCode = 400;
        throw err;
    }
    if (to && !toDate) {
        const err = new Error('Invalid To Date. Expected YYYY-MM-DD.');
        err.statusCode = 400;
        throw err;
    }
    if (!fromDate || !toDate) {
        const err = new Error('Both From Date and To Date are required unless All-Time History is selected.');
        err.statusCode = 400;
        throw err;
    }
    if (fromDate > toDate) {
        const err = new Error('From Date cannot be after To Date.');
        err.statusCode = 400;
        throw err;
    }
    return { allTime: false, fromDate, toDate };
}

function parseBillItems(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }
    return [];
}

function formatBuyerAddress(bill) {
    if (!bill) return '';
    const billTo = String(bill.billTo || '').trim();
    if (billTo) return billTo;

    const parts = [];
    const base = String(bill.buyerAddress || '').trim();
    if (base) parts.push(base);
    const city = String(bill.buyerCity || '').trim();
    if (city && !base.toLowerCase().includes(city.toLowerCase())) parts.push(city);
    const state = String(bill.buyerState || '').trim();
    if (state && !base.toLowerCase().includes(state.toLowerCase())) parts.push(state);
    if (parts.length) return parts.join(', ');

    const shipTo = String(bill.shipTo || '').trim();
    if (shipTo) return shipTo;
    const consignee = String(bill.consigneeAddress || '').trim();
    return consignee;
}

function resolveCustomerDetails(customer, sortedBills) {
    const id = customer._id ? String(customer._id) : (customer.id ? String(customer.id) : '');
    let address = String(customer.address || '').trim();
    let email = String(customer.email || '').trim();
    let gst = String(customer.gst || '').trim();
    let phone = String(customer.phone || '').trim();

    // Retrieve latest available billing details from invoices without fabricating
    for (let i = sortedBills.length - 1; i >= 0; i--) {
        const b = sortedBills[i];
        if (!address) address = formatBuyerAddress(b);
        if (!email && b.buyerEmail) email = String(b.buyerEmail).trim();
        if (!gst && b.buyerGSTIN) gst = String(b.buyerGSTIN).trim();
        if (!phone && b.phone) phone = String(b.phone).trim();
        if (address && email && gst && phone) break;
    }

    return {
        id,
        name: String(customer.name || '').trim(),
        phone,
        email,
        address,
        gst,
        archived: Boolean(customer.archived)
    };
}

/**
 * Matches bills and payments to customers cleanly without combining
 * unrelated customers with identical names or duplicating transactions.
 */
function matchAndGroupCustomerData(customers, bills, payments) {
    const safeCustomers = Array.isArray(customers) ? customers : [];
    const safeBills = Array.isArray(bills) ? bills : [];
    const safePayments = Array.isArray(payments) ? payments : [];

    const byName = new Map();
    const byId = new Map();
    const buckets = new Map();

    safeCustomers.forEach((c, idx) => {
        const key = c._id ? String(c._id) : (c.id ? String(c.id) : `idx_${idx}`);
        const bucket = {
            key,
            customer: c,
            bills: [],
            payments: [],
            _billKeys: new Set(),
            _paymentKeys: new Set()
        };
        buckets.set(key, bucket);
        if (c._id) byId.set(String(c._id), bucket);
        if (c.id) byId.set(String(c.id), bucket);

        const n = normName(c.name);
        if (!byName.has(n)) byName.set(n, []);
        byName.get(n).push(bucket);
    });

    function addBillToBucket(bucket, bill) {
        const dedupKey = bill.inv
            ? 'inv:' + String(bill.inv).trim().toUpperCase()
            : (bill._id ? 'id:' + String(bill._id) : 'idx:' + bucket.bills.length);
        if (bucket._billKeys.has(dedupKey)) return;
        bucket._billKeys.add(dedupKey);
        bucket.bills.push(bill);
    }

    function addPaymentToBucket(bucket, payment) {
        const dedupKey = payment._id
            ? 'id:' + String(payment._id)
            : (payment.clientRequestId
                ? 'req:' + String(payment.clientRequestId)
                : `sig:${normName(payment.customerName)}|${payment.date || ''}|${round2(payment.amount)}|${payment.notes || ''}`);
        if (bucket._paymentKeys.has(dedupKey)) return;
        bucket._paymentKeys.add(dedupKey);
        bucket.payments.push(payment);
    }

    // Match bills (each bill assigned to at most one customer bucket)
    for (const bill of safeBills) {
        if (!bill) continue;
        if (bill.customerId && byId.has(String(bill.customerId))) {
            addBillToBucket(byId.get(String(bill.customerId)), bill);
            continue;
        }
        const candidates = byName.get(normName(bill.customer));
        if (!candidates || !candidates.length) continue;

        const billPhone = normPhone(bill.phone);
        if (candidates.length === 1) {
            const cPhone = normPhone(candidates[0].customer.phone);
            if (!cPhone || !billPhone || cPhone === billPhone) {
                addBillToBucket(candidates[0], bill);
            }
            continue;
        }

        // Multiple customers share the same name: match strictly by phone if present
        if (billPhone) {
            const exact = candidates.find(b => normPhone(b.customer.phone) === billPhone);
            if (exact) addBillToBucket(exact, bill);
        } else {
            // Phone-less bill with duplicate customer names: prefer phone-less record if unique
            const noPhone = candidates.find(b => !normPhone(b.customer.phone));
            if (noPhone) addBillToBucket(noPhone, bill);
        }
    }

    // Match payments (each payment assigned to at most one customer bucket)
    for (const payment of safePayments) {
        if (!payment) continue;
        if (payment.customerId && byId.has(String(payment.customerId))) {
            addPaymentToBucket(byId.get(String(payment.customerId)), payment);
            continue;
        }
        const candidates = byName.get(normName(payment.customerName));
        if (!candidates || !candidates.length) continue;

        if (candidates.length === 1) {
            addPaymentToBucket(candidates[0], payment);
            continue;
        }

        const payPhone = normPhone(payment.phone);
        if (payPhone) {
            const exact = candidates.find(b => normPhone(b.customer.phone) === payPhone);
            if (exact) {
                addPaymentToBucket(exact, payment);
                continue;
            }
        }
        // Fallback when multiple customers share a name and payment lacks customerId/phone:
        // assign to the customer bucket that has unpaid/matching bills if only one has bills,
        // otherwise first candidate (never duplicate across buckets).
        const withBills = candidates.filter(b => b.bills.length > 0);
        if (withBills.length === 1) {
            addPaymentToBucket(withBills[0], payment);
        } else {
            addPaymentToBucket(candidates[0], payment);
        }
    }

    return Array.from(buckets.values());
}

function normalizeBillRecord(b) {
    const { ymd, estimated } = toKolkataYmd(b.date, b);
    const total = round2(parseNum(b.total));
    const paid = round2(parseNum(b.paid));
    const due = round2(Math.max(0, total - paid));
    const overpaid = round2(Math.max(0, paid - total));
    const rawItems = parseBillItems(b.items);

    const items = rawItems.map(it => ({
        name: String(it.name || '').trim() || 'Item',
        description: String(it.description || '').trim(),
        hsn: String(it.hsn || '').trim(),
        qty: parseNum(it.qty),
        unit: String(it.unit || '').trim(),
        rate: round2(parseNum(it.price)),
        discountPercent: round2(parseNum(it.discountPercent)),
        taxableValue: round2(parseNum(it.taxableValue)),
        gstRate: round2(parseNum(it.gstRate)),
        cgstAmount: round2(parseNum(it.cgstAmount)),
        sgstAmount: round2(parseNum(it.sgstAmount)),
        igstAmount: round2(parseNum(it.igstAmount)),
        amount: round2(parseNum(it.amount))
    }));

    const statusRaw = String(b.status || '').trim().toLowerCase();
    const status = statusRaw || (due <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding');

    return {
        _id: b._id ? String(b._id) : '',
        inv: String(b.inv || '').trim() || '—',
        date: ymd,
        dateDisplay: ymd ? formatDisplayDate(ymd) : (b.date ? String(b.date) : 'Undated'),
        dateEstimated: estimated,
        type: String(b.type || 'Normal'),
        subtotal: round2(parseNum(b.subtotal)),
        discountAmount: round2(parseNum(b.discountAmount)),
        gst: round2(parseNum(b.gst)),
        gstPercent: round2(parseNum(b.gstPercent)),
        total,
        paid,
        due,
        overpaid,
        status,
        items,
        hasMissingItems: items.length === 0,
        billTo: b.billTo || '',
        shipTo: b.shipTo || '',
        buyerAddress: b.buyerAddress || '',
        buyerCity: b.buyerCity || '',
        buyerState: b.buyerState || '',
        consigneeAddress: b.consigneeAddress || '',
        buyerEmail: b.buyerEmail || '',
        buyerGSTIN: b.buyerGSTIN || '',
        phone: b.phone || '',
        directPaid: 0 // populated during reconciliation
    };
}

function normalizePaymentRecord(p) {
    // Strictly never fabricate a payment date from createdAt or invoice dates
    const { ymd } = toKolkataYmd(p.date, null);
    return {
        _id: p._id ? String(p._id) : '',
        date: ymd,
        dateDisplay: ymd ? formatDisplayDate(ymd) : 'Undated',
        isDated: Boolean(ymd),
        amount: round2(parseNum(p.amount)),
        method: String(p.method || 'Cash').trim(),
        notes: String(p.notes || '').trim(),
        source: 'payment_record',
        runningBalance: null
    };
}

function buildProductPurchaseSummary(bills) {
    const map = new Map();
    for (const bill of (bills || [])) {
        for (const it of (bill.items || [])) {
            const name = String(it.name || 'Item').trim();
            const desc = String(it.description || '').trim();
            const unit = String(it.unit || '').trim();
            const hsn = String(it.hsn || '').trim();
            const key = `${name.toLowerCase()}|${desc.toLowerCase()}|${unit.toLowerCase()}|${hsn.toLowerCase()}`;
            if (!map.has(key)) {
                map.set(key, {
                    name,
                    description: desc,
                    hsn,
                    unit,
                    totalQty: 0,
                    rates: new Set(),
                    invoices: new Set(),
                    totalAmount: 0
                });
            }
            const entry = map.get(key);
            entry.totalQty = round2(entry.totalQty + (Number(it.qty) || 0));
            if (Number(it.rate) > 0) entry.rates.add(round2(it.rate));
            if (bill.inv) entry.invoices.add(bill.inv);
            entry.totalAmount = round2(entry.totalAmount + (Number(it.amount) || 0));
        }
    }
    return Array.from(map.values())
        .map(e => ({
            name: e.name,
            description: e.description,
            hsn: e.hsn,
            unit: e.unit,
            totalQty: e.totalQty,
            rates: Array.from(e.rates).sort((a, b) => a - b),
            invoices: Array.from(e.invoices),
            invoiceCount: e.invoices.size,
            totalAmount: e.totalAmount
        }))
        .sort((a, b) => b.totalAmount - a.totalAmount);
}

/**
 * Builds a complete, reconciled Customer Statement for a single customer bucket.
 */
function buildCustomerStatement(bucket, dateRange) {
    const range = validateDateRange(dateRange);
    const bills = bucket.bills.map(normalizeBillRecord);
    const payments = bucket.payments.map(normalizePaymentRecord);

    // Sort chronologically: dated records ascending, then invoice/payment ID
    bills.sort((a, b) => {
        const da = a.date || '9999-99-99';
        const db = b.date || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return a.inv.localeCompare(b.inv);
    });
    payments.sort((a, b) => {
        const da = a.date || '9999-99-99';
        const db = b.date || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return a._id.localeCompare(b._id);
    });

    const customerInfo = resolveCustomerDetails(bucket.customer, bills);

    // Lifetime totals preserve the existing application's exact source-of-truth logic
    const lifetimeTotalBilled = round2(bills.reduce((s, b) => s + b.total, 0));
    const lifetimeTotalPaid = round2(bills.reduce((s, b) => s + b.paid, 0));
    const lifetimeOutstanding = round2(bills.reduce((s, b) => s + b.due, 0));
    const lifetimeOverpaymentCredit = round2(bills.reduce((s, b) => s + b.overpaid, 0));
    const recordedPaymentsTotal = round2(payments.reduce((s, p) => s + p.amount, 0));

    // Reconcile Payment documents against bill.paid without double counting.
    // First match exact-amount Payment docs against bills dated on/before the
    // payment date (most recent matching bill first); then allocate any remaining
    // recorded payments oldest-first (mirroring confirmPayment()). Any leftover
    // bill.paid came from direct/POS/mark-paid updates.
    bills.forEach(b => { b.directPaid = round2(Math.max(0, b.paid)); });
    const unmatchedPayments = [];
    for (const p of payments) {
        const amt = Math.max(0, p.amount);
        if (amt <= EPSILON) continue;
        let matchedBill = null;
        if (p.isDated) {
            for (let i = bills.length - 1; i >= 0; i--) {
                const b = bills[i];
                if (b.date && b.date <= p.date && Math.abs(b.directPaid - amt) <= EPSILON) {
                    matchedBill = b;
                    break;
                }
            }
        }
        if (matchedBill) {
            matchedBill.directPaid = round2(Math.max(0, matchedBill.directPaid - amt));
        } else {
            unmatchedPayments.push(amt);
        }
    }
    let remainingRecorded = round2(unmatchedPayments.reduce((s, a) => s + a, 0));
    for (const b of bills) {
        if (remainingRecorded <= EPSILON) break;
        const backedByRecorded = Math.min(remainingRecorded, b.directPaid);
        b.directPaid = round2(b.directPaid - backedByRecorded);
        remainingRecorded = round2(remainingRecorded - backedByRecorded);
    }
    const unallocatedRecordedPayments = round2(Math.max(0, remainingRecorded));

    const directBillPaymentsAll = bills
        .filter(b => b.directPaid > EPSILON)
        .map(b => ({
            inv: b.inv,
            billDate: b.date,
            billDateDisplay: b.dateDisplay,
            amount: b.directPaid,
            source: 'direct_bill_paid',
            note: 'Direct invoice-level payment (POS / Mark-as-Paid) without separate payment record'
        }));

    const undatedPayments = payments.filter(p => !p.isDated);
    const undatedBills = bills.filter(b => !b.date);
    const hasUndatedTransactions = undatedPayments.length > 0 || undatedBills.length > 0;
    const hasDirectBillPayments = directBillPaymentsAll.length > 0;
    const hasUnallocatedPayments = unallocatedRecordedPayments > EPSILON;

    let openingBalance = 0;
    let periodBills = [];
    let periodPayments = [];
    let periodDirectBillPayments = [];
    let periodBilled = 0;
    let periodVerifiedPaymentsTotal = 0;
    let periodDirectBillPaymentsTotal = 0;
    let periodUndatedPaymentsTotal = 0;

    if (range.allTime) {
        openingBalance = 0;
        periodBills = bills;
        periodPayments = payments.filter(p => p.isDated);
        periodDirectBillPayments = directBillPaymentsAll;
        periodBilled = lifetimeTotalBilled;
        periodVerifiedPaymentsTotal = round2(periodPayments.reduce((s, p) => s + p.amount, 0));
        periodUndatedPaymentsTotal = round2(undatedPayments.reduce((s, p) => s + p.amount, 0));
        periodDirectBillPaymentsTotal = round2(periodDirectBillPayments.reduce((s, d) => s + d.amount, 0));
    } else {
        const { fromDate, toDate } = range;

        const billsBefore = bills.filter(b => b.date && b.date < fromDate);
        periodBills = bills.filter(b => b.date && b.date >= fromDate && b.date <= toDate);

        const paymentsBefore = payments.filter(p => p.isDated && p.date < fromDate);
        periodPayments = payments.filter(p => p.isDated && p.date >= fromDate && p.date <= toDate);

        const directBefore = directBillPaymentsAll.filter(d => d.billDate && d.billDate < fromDate);
        periodDirectBillPayments = directBillPaymentsAll.filter(
            d => d.billDate && d.billDate >= fromDate && d.billDate <= toDate
        );

        const billedBefore = round2(billsBefore.reduce((s, b) => s + b.total, 0));
        const verifiedPaidBefore = round2(paymentsBefore.reduce((s, p) => s + p.amount, 0));
        const directPaidBefore = round2(directBefore.reduce((s, d) => s + d.amount, 0));

        openingBalance = round2(billedBefore - verifiedPaidBefore - directPaidBefore);

        periodBilled = round2(periodBills.reduce((s, b) => s + b.total, 0));
        periodVerifiedPaymentsTotal = round2(periodPayments.reduce((s, p) => s + p.amount, 0));
        periodDirectBillPaymentsTotal = round2(periodDirectBillPayments.reduce((s, d) => s + d.amount, 0));
    }

    const periodTotalPayments = round2(
        periodVerifiedPaymentsTotal + periodDirectBillPaymentsTotal + periodUndatedPaymentsTotal
    );

    const periodCreditsOrAdjustments = round2(
        periodBills.reduce((s, b) => s + b.overpaid, 0)
    );

    const closingBalanceNet = round2(openingBalance + periodBilled - periodTotalPayments);
    const closingOutstandingBalance = round2(Math.max(0, closingBalanceNet));
    const closingAdvanceOrCredit = round2(Math.max(0, -closingBalanceNet));

    // Determine reliability/verification level of historical balances
    const limitations = [];
    if (hasDirectBillPayments && !range.allTime) {
        limitations.push(
            'Some payments were recorded directly on invoices (POS initial payment or Mark-as-Paid) without separate dated Payment documents; these are attributed to their invoice dates and shown separately as Direct Invoice Payments.'
        );
    } else if (hasDirectBillPayments && range.allTime) {
        limitations.push(
            'Includes direct invoice-level payments (POS initial payment or Mark-as-Paid) that do not have separate Payment ledger records.'
        );
    }
    if (hasUndatedTransactions) {
        limitations.push(
            `Found ${undatedPayments.length} undated payment(s) and ${undatedBills.length} undated bill(s). Dates were not fabricated; undated records are excluded from date-filtered Opening/Period calculations and listed separately.`
        );
    }
    if (hasUnallocatedPayments) {
        limitations.push(
            `Recorded Payment documents exceed bill.paid totals by Rs. ${unallocatedRecordedPayments.toFixed(2)}. Lifetime Outstanding follows existing bill balances (bill.total - bill.paid).`
        );
    }

    const isHistoricalEstimated = (!range.allTime && hasDirectBillPayments) || hasUndatedTransactions || hasUnallocatedPayments;
    const balanceStatus = isHistoricalEstimated ? 'estimated_historical' : 'verified';

    // Compute running balance on verified dated payments only when reliably calculable
    const canComputeRunningBalance = !hasUndatedTransactions && !hasUnallocatedPayments && (!hasDirectBillPayments || range.allTime);
    if (canComputeRunningBalance && periodPayments.length > 0) {
        const events = [
            ...periodBills.map(b => ({ kind: 'bill', date: b.date, delta: b.total, order: 0, ref: b })),
            ...periodDirectBillPayments.map(d => ({ kind: 'direct', date: d.billDate, delta: -d.amount, order: 1, ref: d })),
            ...periodPayments.map(p => ({ kind: 'payment', date: p.date, delta: -p.amount, order: 2, ref: p }))
        ].sort((a, b) => {
            const da = a.date || '9999-99-99';
            const db = b.date || '9999-99-99';
            if (da !== db) return da.localeCompare(db);
            return a.order - b.order;
        });
        let running = openingBalance;
        for (const ev of events) {
            running = round2(running + ev.delta);
            if (ev.kind === 'payment') {
                ev.ref.runningBalance = running;
            }
        }
    }

    return {
        customer: customerInfo,
        period: {
            allTime: range.allTime,
            fromDate: range.fromDate,
            toDate: range.toDate,
            fromDisplay: range.fromDate ? formatDisplayDate(range.fromDate) : 'Beginning',
            toDisplay: range.toDate ? formatDisplayDate(range.toDate) : 'All Time',
            generatedAt: formatKolkataDateTimeNow(),
            timezone: TIMEZONE
        },
        summary: {
            openingBalance,
            periodBilled,
            periodVerifiedPayments: periodVerifiedPaymentsTotal,
            periodDirectBillPayments: periodDirectBillPaymentsTotal,
            periodUndatedPayments: periodUndatedPaymentsTotal,
            periodTotalPayments,
            periodCreditsOrAdjustments,
            closingBalanceNet,
            closingOutstandingBalance,
            closingAdvanceOrCredit,
            lifetimeTotalBilled,
            lifetimeTotalPaid,
            lifetimeOutstanding,
            lifetimeOverpaymentCredit,
            recordedPaymentsTotal,
            unallocatedRecordedPayments,
            totalInvoicesInPeriod: periodBills.length,
            totalInvoicesLifetime: bills.length
        },
        reconciliation: {
            balanceStatus,
            canComputeRunningBalance,
            hasDirectBillPayments,
            hasUndatedTransactions,
            hasUnallocatedPayments,
            limitations
        },
        bills: periodBills,
        productsSummary: buildProductPurchaseSummary(periodBills),
        payments: periodPayments,
        directBillPayments: periodDirectBillPayments,
        undatedPayments,
        undatedBills
    };
}

function buildCustomerDirectory(customers, bills, payments, filters = {}) {
    const buckets = matchAndGroupCustomerData(customers, bills, payments);
    const q = String(filters.q || '').trim().toLowerCase();
    const filterStatus = String(filters.filterStatus || 'all').toLowerCase();
    const includeArchived = filters.includeArchived !== false && filters.includeArchived !== 'false';

    const rows = [];
    for (const bucket of buckets) {
        const normBills = bucket.bills.map(normalizeBillRecord);
        const normPayments = bucket.payments.map(normalizePaymentRecord);
        const details = resolveCustomerDetails(bucket.customer, normBills);

        if (!includeArchived && details.archived) continue;

        const totalInvoices = normBills.length;
        const lifetimeTotalBilled = round2(normBills.reduce((s, b) => s + b.total, 0));
        const lifetimeTotalPaid = round2(normBills.reduce((s, b) => s + b.paid, 0));
        const lifetimeOutstandingBalance = round2(normBills.reduce((s, b) => s + b.due, 0));

        const purchaseDates = normBills.map(b => b.date).filter(Boolean).sort();
        const paymentDates = normPayments.map(p => p.date).filter(Boolean).sort();
        const lastPurchaseDate = purchaseDates.length ? purchaseDates[purchaseDates.length - 1] : '';
        const lastRecordedPaymentDate = paymentDates.length ? paymentDates[paymentDates.length - 1] : '';

        if (q) {
            const hay = `${details.name} ${details.phone} ${details.gst} ${details.email}`.toLowerCase();
            if (!hay.includes(q)) continue;
        }
        if (filterStatus === 'outstanding' && lifetimeOutstandingBalance <= EPSILON) continue;
        if (filterStatus === 'paid' && lifetimeOutstandingBalance > EPSILON) continue;

        rows.push({
            customerId: details.id,
            name: details.name,
            phone: details.phone,
            email: details.email,
            address: details.address,
            gst: details.gst,
            totalInvoices,
            lifetimeTotalBilled,
            lifetimeTotalPaid,
            lifetimeOutstandingBalance,
            lastPurchaseDate,
            lastRecordedPaymentDate,
            status: details.archived ? 'Archived' : 'Active'
        });
    }

    rows.sort((a, b) => a.name.localeCompare(b.name));

    const summary = rows.reduce(
        (acc, r) => {
            acc.totalInvoices += r.totalInvoices;
            acc.lifetimeTotalBilled = round2(acc.lifetimeTotalBilled + r.lifetimeTotalBilled);
            acc.lifetimeTotalPaid = round2(acc.lifetimeTotalPaid + r.lifetimeTotalPaid);
            acc.lifetimeOutstandingBalance = round2(acc.lifetimeOutstandingBalance + r.lifetimeOutstandingBalance);
            return acc;
        },
        { totalInvoices: 0, lifetimeTotalBilled: 0, lifetimeTotalPaid: 0, lifetimeOutstandingBalance: 0 }
    );

    return {
        generatedAt: formatKolkataDateTimeNow(),
        timezone: TIMEZONE,
        totalCount: rows.length,
        summary,
        customers: rows
    };
}

function buildCustomerStatementsBatch(customers, bills, payments, dateRange, options = {}) {
    const range = validateDateRange(dateRange);
    const buckets = matchAndGroupCustomerData(customers, bills, payments);
    const q = String(options.q || '').trim().toLowerCase();
    const filterStatus = String(options.filterStatus || 'all').toLowerCase();
    const includeArchived = options.includeArchived !== false && options.includeArchived !== 'false';
    const customerIds = Array.isArray(options.customerIds) && options.customerIds.length
        ? new Set(options.customerIds.map(id => String(id).trim()).filter(Boolean))
        : null;

    const matchingStatements = [];
    for (const bucket of buckets) {
        const custId = bucket.customer._id ? String(bucket.customer._id) : (bucket.customer.id ? String(bucket.customer.id) : '');
        if (customerIds && !customerIds.has(custId)) continue;
        if (!includeArchived && bucket.customer.archived) continue;

        if (q) {
            const hay = `${bucket.customer.name || ''} ${bucket.customer.phone || ''} ${bucket.customer.gst || ''}`.toLowerCase();
            if (!hay.includes(q)) continue;
        }

        const stmt = buildCustomerStatement(bucket, range);
        if (filterStatus === 'outstanding' && stmt.summary.lifetimeOutstanding <= EPSILON) continue;
        if (filterStatus === 'paid' && stmt.summary.lifetimeOutstanding > EPSILON) continue;

        matchingStatements.push(stmt);
    }

    matchingStatements.sort((a, b) => a.customer.name.localeCompare(b.customer.name));

    const page = Math.max(1, parseInt(options.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 20));
    const totalCustomers = matchingStatements.length;
    const totalPages = Math.max(1, Math.ceil(totalCustomers / limit));
    const startIdx = (page - 1) * limit;
    const statements = matchingStatements.slice(startIdx, startIdx + limit);

    return {
        page,
        limit,
        totalCustomers,
        totalPages,
        hasMore: page < totalPages,
        statements
    };
}

module.exports = {
    TIMEZONE,
    EPSILON,
    round2,
    parseNum,
    normName,
    normPhone,
    getTodayKolkata,
    parseValidYmd,
    formatDisplayDate,
    toKolkataYmd,
    validateDateRange,
    parseBillItems,
    resolveCustomerDetails,
    matchAndGroupCustomerData,
    buildCustomerStatement,
    buildCustomerDirectory,
    buildCustomerStatementsBatch
};
