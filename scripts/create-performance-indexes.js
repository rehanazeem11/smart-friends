'use strict';

/**
 * Explicit, non-automatic MongoDB Performance Index Migration Script.
 *
 * SAFETY:
 * - Never imported or executed automatically by server.js or Mongoose schemas.
 * - Defaults to DRY-RUN mode; pass --apply explicitly to create indexes.
 * - All indexes below are purely additive (no unique constraints, no schema/data edits).
 *
 * Usage:
 *   node scripts/create-performance-indexes.js           # Dry run (prints planned indexes)
 *   node scripts/create-performance-indexes.js --apply   # Creates additive indexes on MONGODB_URI
 */

require('dotenv').config();
const mongoose = require('mongoose');

const PLANNED_INDEXES = [
    {
        collection: 'activities',
        keys: { createdAt: -1 },
        options: { name: 'idx_activities_createdAt_desc', background: true },
        rationale: 'Eliminates full collection scan + in-memory sort on GET /api/activity (.sort({ createdAt: -1 }).limit(200))'
    },
    {
        collection: 'bills',
        keys: { updatedAt: 1 },
        options: { name: 'idx_bills_updatedAt_asc', background: true },
        rationale: 'Accelerates incremental sync query GET /api/bills?since= ($or updatedAt >= since)'
    },
    {
        collection: 'bills',
        keys: { date: -1, _id: -1 },
        options: { name: 'idx_bills_date_desc_id_desc', background: true },
        rationale: 'Accelerates date-range filtering + newest-first pagination on GET /api/v2/bills'
    },
    {
        collection: 'bills',
        keys: { customerId: 1, _id: -1 },
        options: { name: 'idx_bills_customerId_id_desc', sparse: true, background: true },
        rationale: 'Accelerates customerId-linked bill lookups and ledger reconciliation'
    },
    {
        collection: 'payments',
        keys: { customerName: 1, date: 1, createdAt: 1 },
        options: { name: 'idx_payments_customerName_date_createdAt', background: true },
        rationale: 'Eliminates collection scan + sort on GET /api/payments?customer=... and customer profile/statements'
    },
    {
        collection: 'expenses',
        keys: { date: -1 },
        options: { name: 'idx_expenses_date_desc', background: true },
        rationale: 'Eliminates in-memory sort on GET /api/expenses (.sort({ date: -1 }))'
    }
];

async function run() {
    const apply = process.argv.includes('--apply');
    const uri = process.env.MONGODB_URI;

    console.log('=== Smart Friends MongoDB Performance Index Plan ===');
    console.log('Mode:', apply ? 'APPLY (creating additive indexes)' : 'DRY-RUN (no database changes)');
    PLANNED_INDEXES.forEach((spec, i) => {
        console.log(`${i + 1}. [${spec.collection}] keys=${JSON.stringify(spec.keys)} options=${JSON.stringify(spec.options)}`);
        console.log(`   Rationale: ${spec.rationale}`);
    });

    if (!uri) {
        if (apply) {
            console.error('Error: MONGODB_URI is required when --apply is specified.');
            process.exit(1);
        }
        console.log('\nDry-run complete (no MONGODB_URI provided; no DB connection opened).');
        return;
    }

    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    try {
        const db = mongoose.connection.db;
        for (const spec of PLANNED_INDEXES) {
            const col = db.collection(spec.collection);
            const existing = await col.indexes();
            const already = existing.find(idx => JSON.stringify(idx.key) === JSON.stringify(spec.keys));
            if (already) {
                console.log(`- [${spec.collection}] Already indexed (${already.name}): ${JSON.stringify(spec.keys)}`);
                continue;
            }
            if (!apply) {
                console.log(`- [${spec.collection}] WOULD CREATE ${spec.options.name}: ${JSON.stringify(spec.keys)}`);
            } else {
                const createdName = await col.createIndex(spec.keys, spec.options);
                console.log(`+ [${spec.collection}] CREATED ${createdName}: ${JSON.stringify(spec.keys)}`);
            }
        }
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    run().catch(err => {
        console.error('Index migration failed:', err);
        process.exit(1);
    });
}

module.exports = { PLANNED_INDEXES };
