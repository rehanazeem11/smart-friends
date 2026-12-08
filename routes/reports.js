'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const reporting = require('../lib/customer-reporting');

function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function setNoCacheHeaders(res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
}

function normalizeQueryString(val, maxLen = 200) {
    if (typeof val !== 'string') return '';
    return val.trim().slice(0, maxLen);
}

/**
 * Creates the admin-only, strictly read-only customer reporting router.
 * Dependencies are injectable so tests can run against synthetic mock models
 * without connecting to MongoDB.
 */
function createReportsRouter(deps = {}) {
    const mongooseLib = deps.mongoose || require('mongoose');
    const Customer = deps.Customer || require('../models/Customer');
    const Bill = deps.Bill || require('../models/Bill');
    const Payment = deps.Payment || require('../models/Payment');
    const Settings = deps.Settings || require('../models/Settings');

    const router = express.Router();
    let storeSettingsCache = null;

    router.invalidateSettingsCache = () => {
        storeSettingsCache = null;
    };

    router.use(requireAdmin);
    router.use((req, res, next) => {
        setNoCacheHeaders(res);
        next();
    });

    async function loadStoreSettings() {
        if (!deps.Settings && storeSettingsCache && storeSettingsCache.expiresAt > Date.now()) {
            return storeSettingsCache.value;
        }
        const doc = await Settings.findOne({ key: 'store_settings' }).lean();
        const val = (doc && doc.value) ? doc.value : {};
        if (!deps.Settings) {
            storeSettingsCache = { value: val, expiresAt: Date.now() + 15000 };
        }
        return val;
    }

    function buildNameRegexFilter(field, names) {
        const unique = Array.from(new Set(
            names.map(n => String(n || '').trim()).filter(Boolean)
        ));
        if (!unique.length) return null;
        return {
            [field]: {
                $in: unique.map(n => new RegExp('^' + escapeRegex(n) + '$', 'i'))
            }
        };
    }

    /**
     * GET /api/reports/customer-statement
     * Query: customerId (or name), from, to, allTime
     */
    router.get('/customer-statement', async (req, res) => {
        try {
            const customerId = normalizeQueryString(req.query.customerId, 80);
            const nameParam = normalizeQueryString(req.query.name, 160);
            if (!customerId && !nameParam) {
                return res.status(400).json({ error: 'customerId or name is required.' });
            }

            const dateRange = reporting.validateDateRange({
                from: normalizeQueryString(req.query.from, 20),
                to: normalizeQueryString(req.query.to, 20),
                allTime: req.query.allTime
            });

            let targetCustomer = null;
            if (customerId) {
                if (mongooseLib.Types && mongooseLib.Types.ObjectId && mongooseLib.Types.ObjectId.isValid(customerId)) {
                    targetCustomer = await Customer.findById(customerId).lean();
                } else {
                    targetCustomer = await Customer.findOne({ id: customerId }).lean();
                }
            }
            if (!targetCustomer && nameParam) {
                targetCustomer = await Customer.findOne({
                    name: new RegExp('^' + escapeRegex(nameParam) + '$', 'i')
                }).lean();
            }

            if (!targetCustomer) {
                return res.status(404).json({ error: 'Customer not found.' });
            }

            // Include any same-name customer records so duplicate-name disambiguation
            // never combines bills/payments from another customer with the same name.
            const sameNameCustomers = await Customer.find({
                name: new RegExp('^' + escapeRegex(targetCustomer.name) + '$', 'i')
            }).lean();

            const customerGroup = sameNameCustomers.length ? sameNameCustomers : [targetCustomer];
            const billFilter = buildNameRegexFilter('customer', [targetCustomer.name]);
            const paymentFilter = buildNameRegexFilter('customerName', [targetCustomer.name]);

            const [bills, payments, storeSettings] = await Promise.all([
                billFilter ? Bill.find(billFilter).lean() : Promise.resolve([]),
                paymentFilter ? Payment.find(paymentFilter).lean() : Promise.resolve([]),
                loadStoreSettings()
            ]);

            const buckets = reporting.matchAndGroupCustomerData(customerGroup, bills, payments);
            const targetId = targetCustomer._id ? String(targetCustomer._id) : String(targetCustomer.id || '');
            const bucket = buckets.find(b => {
                const bid = b.customer._id ? String(b.customer._id) : String(b.customer.id || '');
                return bid === targetId;
            }) || buckets[0];

            const statement = reporting.buildCustomerStatement(bucket, dateRange);
            res.json({ storeSettings, statement });
        } catch (err) {
            const status = err.statusCode || 500;
            res.status(status).json({
                error: status === 400 ? err.message : 'Failed to generate customer statement.'
            });
        }
    });

    /**
     * GET /api/reports/customer-statements-batch
     * Query: from, to, allTime, page, limit, q, filterStatus, includeArchived, customerIds
     */
    router.get('/customer-statements-batch', async (req, res) => {
        try {
            const dateRange = reporting.validateDateRange({
                from: normalizeQueryString(req.query.from, 20),
                to: normalizeQueryString(req.query.to, 20),
                allTime: req.query.allTime
            });

            const page = Math.max(1, parseInt(req.query.page, 10) || 1);
            const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
            const q = normalizeQueryString(req.query.q, 120);
            const filterStatus = normalizeQueryString(req.query.filterStatus, 30).toLowerCase() || 'all';
            if (!['all', 'outstanding', 'paid'].includes(filterStatus)) {
                return res.status(400).json({ error: 'Invalid filterStatus.' });
            }
            const includeArchived = req.query.includeArchived !== 'false';

            const rawIds = normalizeQueryString(req.query.customerIds, 15000);
            const customerIds = rawIds
                ? rawIds.split(',').map(s => s.trim()).filter(Boolean)
                : [];

            const custFilter = {};
            if (!includeArchived) {
                custFilter.archived = { $ne: true };
            }
            if (q) {
                const escaped = escapeRegex(q);
                custFilter.$or = [
                    { name: { $regex: escaped, $options: 'i' } },
                    { phone: { $regex: escaped, $options: 'i' } },
                    { gst: { $regex: escaped, $options: 'i' } }
                ];
            }
            if (customerIds.length) {
                const validObjIds = customerIds.filter(id =>
                    mongooseLib.Types && mongooseLib.Types.ObjectId && mongooseLib.Types.ObjectId.isValid(id)
                );
                if (validObjIds.length) {
                    custFilter._id = { $in: validObjIds };
                } else {
                    custFilter.id = { $in: customerIds };
                }
            }

            let matchingCustomers = await Customer.find(custFilter).sort({ name: 1 }).lean();

            // If filtering by outstanding/paid status, evaluate lightweight bill projections
            // first so we only fetch full bills/payments for the current batch page.
            if (filterStatus !== 'all' && matchingCustomers.length) {
                const nameFilter = buildNameRegexFilter('customer', matchingCustomers.map(c => c.name));
                const lightBills = nameFilter
                    ? await Bill.find(nameFilter, 'inv customer phone total paid customerId').lean()
                    : [];
                const dir = reporting.buildCustomerDirectory(matchingCustomers, lightBills, [], {
                    filterStatus,
                    includeArchived
                });
                const keepIds = new Set(dir.customers.map(c => c.customerId));
                matchingCustomers = matchingCustomers.filter(c => {
                    const cid = c._id ? String(c._id) : String(c.id || '');
                    return keepIds.has(cid);
                });
            }

            const totalCustomers = matchingCustomers.length;
            const totalPages = Math.max(1, Math.ceil(totalCustomers / limit));
            const startIdx = (page - 1) * limit;
            const pageCustomers = matchingCustomers.slice(startIdx, startIdx + limit);

            if (!pageCustomers.length) {
                const storeSettings = await loadStoreSettings();
                return res.json({
                    page,
                    limit,
                    totalCustomers,
                    totalPages,
                    hasMore: false,
                    storeSettings,
                    statements: []
                });
            }

            // Include any same-name siblings during matching so duplicate-name customers stay isolated
            const pageNames = Array.from(new Set(pageCustomers.map(c => c.name).filter(Boolean)));
            const allSameNameCustomers = await Customer.find(
                buildNameRegexFilter('name', pageNames) || {}
            ).lean();

            const billFilter = buildNameRegexFilter('customer', pageNames);
            const paymentFilter = buildNameRegexFilter('customerName', pageNames);

            const [bills, payments, storeSettings] = await Promise.all([
                billFilter ? Bill.find(billFilter).lean() : Promise.resolve([]),
                paymentFilter ? Payment.find(paymentFilter).lean() : Promise.resolve([]),
                loadStoreSettings()
            ]);

            const buckets = reporting.matchAndGroupCustomerData(
                allSameNameCustomers.length ? allSameNameCustomers : pageCustomers,
                bills,
                payments
            );
            const pageIdSet = new Set(
                pageCustomers.map(c => (c._id ? String(c._id) : String(c.id || '')))
            );
            const statements = buckets
                .filter(b => {
                    const bid = b.customer._id ? String(b.customer._id) : String(b.customer.id || '');
                    return pageIdSet.has(bid);
                })
                .map(b => reporting.buildCustomerStatement(b, dateRange))
                .sort((a, b) => a.customer.name.localeCompare(b.customer.name));

            res.json({
                page,
                limit,
                totalCustomers,
                totalPages,
                hasMore: page < totalPages,
                storeSettings,
                statements
            });
        } catch (err) {
            const status = err.statusCode || 500;
            res.status(status).json({
                error: status === 400 ? err.message : 'Failed to generate bulk customer statements.'
            });
        }
    });

    /**
     * GET /api/reports/customer-directory
     * Query: q, filterStatus, includeArchived
     */
    router.get('/customer-directory', async (req, res) => {
        try {
            const q = normalizeQueryString(req.query.q, 120);
            const filterStatus = normalizeQueryString(req.query.filterStatus, 30).toLowerCase() || 'all';
            if (!['all', 'outstanding', 'paid'].includes(filterStatus)) {
                return res.status(400).json({ error: 'Invalid filterStatus.' });
            }
            const includeArchived = req.query.includeArchived !== 'false';

            const [customers, bills, payments] = await Promise.all([
                Customer.find({}, 'id name phone email address gst archived').sort({ name: 1 }).lean(),
                Bill.find({}, 'inv date customer phone total paid status billTo shipTo buyerAddress buyerCity buyerState consigneeAddress buyerEmail buyerGSTIN customerId createdAt').lean(),
                Payment.find({}, 'customerName customerId phone amount date clientRequestId').lean()
            ]);

            const directory = reporting.buildCustomerDirectory(customers, bills, payments, {
                q,
                filterStatus,
                includeArchived
            });

            res.json(directory);
        } catch (err) {
            res.status(500).json({ error: 'Failed to generate customer directory report.' });
        }
    });

    return router;
}

module.exports = createReportsRouter;
