/* ============================================================
   SFCustomerReportsUI — Admin UI Controller for:
   1. Individual Customer Date-Wise Statement
   2. Bulk Customer Statement PDF + ZIP Export
   3. Customer Directory Excel (.xlsx) & CSV Export
   ============================================================ */
(function (global) {
    'use strict';

    const DEFAULT_BATCH_SIZE = 20;

    function escapeHtml(str) {
        return String(str === null || str === undefined ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatMoney(n) {
        if (global.SFStatementPDF) return global.SFStatementPDF.formatHtmlMoney(n);
        const val = Number(n) || 0;
        return (val < 0 ? '-₹ ' : '₹ ') + Math.abs(val).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }

    function getKolkataToday() {
        try {
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(new Date());
        } catch (e) {
            const d = new Date();
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }
    }

    function getKolkataMonthStart() {
        const today = getKolkataToday();
        return today.slice(0, 8) + '01';
    }

    function getContext() {
        return global.SFAppContext || {};
    }

    function showToast(msg, icon) {
        const ctx = getContext();
        if (typeof ctx.toast === 'function') ctx.toast(msg, icon);
    }

    function attachDebouncedSearch(inputEl, handler, delayMs = 180) {
        if (!inputEl) return;
        let timer = null;
        const runNow = () => {
            if (timer) { clearTimeout(timer); timer = null; }
            handler(inputEl.value);
        };
        inputEl.addEventListener('input', () => {
            if (!inputEl.value) {
                runNow();
                return;
            }
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { timer = null; handler(inputEl.value); }, delayMs);
        });
        inputEl.addEventListener('keydown', e => {
            if (e.key === 'Enter') runNow();
        });
    }

    async function apiFetchJson(path, signal) {
        const ctx = getContext();
        const apiBase = typeof ctx.getApiBase === 'function' ? ctx.getApiBase() : '/api';
        const res = await fetch(apiBase + path, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            signal
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || `Request failed (${res.status})`);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    /* ============================================================
       STATE
       ============================================================ */
    let directoryRows = [];
    let directoryLoaded = false;

    let currentStatementData = null; // { storeSettings, statement }
    let selectedCustId = '';

    let bulkSelectedIds = new Set();
    let bulkRunning = false;
    let bulkAbortController = null;
    let bulkFailedItems = [];

    let dirSelectedIds = new Set();

    /* ============================================================
       SHARED CUSTOMER DIRECTORY LOADER
       ============================================================ */
    async function loadDirectory(force) {
        if (directoryLoaded && !force) return directoryRows;
        const data = await apiFetchJson('/reports/customer-directory?includeArchived=true');
        directoryRows = Array.isArray(data.customers) ? data.customers : [];
        directoryLoaded = true;
        return directoryRows;
    }

    /* ============================================================
       FEATURE 1: INDIVIDUAL CUSTOMER STATEMENT
       ============================================================ */
    function initStatementFiltersDefault() {
        const fromEl = document.getElementById('cs-from');
        const toEl = document.getElementById('cs-to');
        const allEl = document.getElementById('cs-all-time');
        if (fromEl && !fromEl.value) fromEl.value = getKolkataMonthStart();
        if (toEl && !toEl.value) toEl.value = getKolkataToday();
        if (allEl && fromEl && toEl) {
            fromEl.disabled = allEl.checked;
            toEl.disabled = allEl.checked;
        }
    }

    function renderCustomerDropdownOptions(filterText) {
        const selectEl = document.getElementById('cs-customer-select');
        if (!selectEl) return;
        const q = String(filterText || '').trim().toLowerCase();

        // Fallback to client CUSTOMERS if directory isn't loaded yet
        const ctx = getContext();
        const source = directoryRows.length
            ? directoryRows
            : (typeof ctx.getCustomers === 'function' ? ctx.getCustomers() : []).map(c => ({
                customerId: c._id || c.id || '',
                name: c.name || '',
                phone: c.phone || '',
                status: c.archived ? 'Archived' : 'Active'
            }));

        const filtered = source.filter(c => {
            if (!q) return true;
            return `${c.name} ${c.phone} ${c.gst || ''}`.toLowerCase().includes(q);
        });

        const prevVal = selectedCustId || selectEl.value;
        selectEl.innerHTML = '<option value="">-- Select a Customer --</option>';
        filtered.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.customerId || c.name;
            opt.textContent = `${c.name}${c.phone ? ' (' + c.phone + ')' : ''}${c.status === 'Archived' ? ' [Archived]' : ''}`;
            selectEl.appendChild(opt);
        });
        if (prevVal && Array.from(selectEl.options).some(o => o.value === prevVal)) {
            selectEl.value = prevVal;
        }
    }

    function buildStatementPreviewHtml(storeSettings, stmt) {
        const cust = stmt.customer || {};
        const sum = stmt.summary || {};
        const period = stmt.period || {};
        const recon = stmt.reconciliation || {};

        const periodLabel = period.allTime
            ? 'All-Time History'
            : `${escapeHtml(period.fromDisplay || period.fromDate)} to ${escapeHtml(period.toDisplay || period.toDate)}`;

        const billsHtml = (stmt.bills || []).length
            ? stmt.bills.map(bill => {
                const itemsRows = (bill.items && bill.items.length)
                    ? bill.items.map((it, idx) => `
                        <tr>
                            <td style="text-align:center">${idx + 1}</td>
                            <td>
                                <div class="font-semibold">${escapeHtml(it.name)}</div>
                                ${it.description ? `<div class="text-xs" style="color:var(--text-muted)">${escapeHtml(it.description)}</div>` : ''}
                                ${it.hsn ? `<div class="text-[11px] font-mono" style="color:var(--text-subtle)">HSN: ${escapeHtml(it.hsn)}</div>` : ''}
                            </td>
                            <td class="tabular" style="text-align:right">${escapeHtml(it.qty)} ${escapeHtml(it.unit)}</td>
                            <td class="tabular" style="text-align:right">${formatMoney(it.rate)}</td>
                            <td style="text-align:center;font-size:11px">
                                ${it.discountPercent > 0 ? `Disc ${it.discountPercent}% ` : ''}
                                ${it.gstRate > 0 ? `GST ${it.gstRate}%` : ''}
                                ${(!it.discountPercent && !it.gstRate) ? '—' : ''}
                            </td>
                            <td class="tabular font-semibold" style="text-align:right">${formatMoney(it.amount)}</td>
                        </tr>`).join('')
                    : `<tr><td style="text-align:center">1</td><td colspan="4" style="color:var(--text-muted);font-style:italic">Itemized details not recorded on invoice</td><td class="tabular font-semibold" style="text-align:right">${formatMoney(bill.total)}</td></tr>`;

                return `
                <div class="card mb-4" style="padding:14px;border:1px solid #bfdbfe;background:#fff">
                    <div class="flex flex-wrap justify-between items-center pb-2 mb-2" style="border-bottom:2px solid #3b82f6">
                        <div>
                            <span class="font-mono font-bold" style="color:#1e3a8a">${escapeHtml(bill.inv)}</span>
                            <span class="badge badge-job ml-2" style="font-size:10px">${escapeHtml(bill.type || 'Normal')}</span>
                        </div>
                        <div class="text-xs font-semibold" style="color:var(--text-muted)">
                            Date: ${escapeHtml(bill.dateDisplay || bill.date)}${bill.dateEstimated ? ' (Est.)' : ''}
                        </div>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="data-table w-full" style="font-size:12.5px">
                            <thead>
                                <tr>
                                    <th style="width:36px;text-align:center">#</th>
                                    <th>Description</th>
                                    <th style="text-align:right">Qty / Unit</th>
                                    <th style="text-align:right">Rate</th>
                                    <th style="text-align:center">Disc / GST</th>
                                    <th style="text-align:right">Amount</th>
                                </tr>
                            </thead>
                            <tbody>${itemsRows}</tbody>
                        </table>
                    </div>
                    <div class="flex flex-wrap justify-end gap-4 pt-2 mt-2 text-xs font-bold" style="border-top:1px solid var(--border)">
                        <span>Total: ${formatMoney(bill.total)}</span>
                        <span style="color:var(--emerald-text)">Current Paid (as of today): ${formatMoney(bill.paid)}</span>
                        <span style="color:${bill.due > 0.01 ? 'var(--rose-text)' : 'var(--emerald-text)'}">Outstanding: ${formatMoney(bill.due)}</span>
                    </div>
                </div>`;
            }).join('')
            : (sum.totalInvoicesLifetime > 0
                ? `<div class="p-6 text-center text-sm" style="color:var(--text-muted)">No bills found in the selected period (${periodLabel}). This customer has <strong>${sum.totalInvoicesLifetime}</strong> lifetime invoice(s) outside this date range — select <strong>All-Time History</strong> or widen the dates to view them.</div>`
                : '<div class="p-6 text-center text-sm" style="color:var(--text-muted)">No bills found for this customer.</div>');

        const paymentsHtml = (stmt.payments || []).length
            ? `<div class="overflow-x-auto">
                <table class="data-table w-full" style="font-size:12.5px">
                    <thead>
                        <tr>
                            <th>Date</th>
                            <th>Method</th>
                            <th>Notes / Reference</th>
                            <th style="text-align:right">Amount</th>
                            <th style="text-align:right">Running Balance</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${stmt.payments.map(p => `
                            <tr>
                                <td>${escapeHtml(p.dateDisplay || p.date)}</td>
                                <td>${escapeHtml(p.method)}</td>
                                <td>${escapeHtml(p.notes || '—')}</td>
                                <td class="tabular font-bold" style="text-align:right;color:var(--emerald-text)">${formatMoney(p.amount)}</td>
                                <td class="tabular" style="text-align:right">${p.runningBalance !== null && p.runningBalance !== undefined ? formatMoney(p.runningBalance) : '—'}</td>
                            </tr>`).join('')}
                    </tbody>
                </table>
               </div>`
            : '<div class="p-4 text-sm" style="color:var(--text-muted)">No separate dated Payment ledger records in this period.</div>';

        const directAdjHtml = ((stmt.directBillPayments || []).length || (stmt.undatedPayments || []).length)
            ? `<div class="mt-4">
                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:#1e3a8a">Direct Invoice Payments &amp; Undated Adjustments</div>
                <div class="overflow-x-auto">
                    <table class="data-table w-full" style="font-size:12px">
                        <thead><tr><th>Attributed Date</th><th>Reference</th><th>Details</th><th style="text-align:right">Amount</th></tr></thead>
                        <tbody>
                            ${(stmt.directBillPayments || []).map(d => `<tr><td>${escapeHtml(d.billDateDisplay || d.billDate || 'Undated')}</td><td class="font-mono">${escapeHtml(d.inv)}</td><td>Direct invoice payment (POS / Mark-as-Paid)</td><td class="tabular font-bold" style="text-align:right">${formatMoney(d.amount)}</td></tr>`).join('')}
                            ${(stmt.undatedPayments || []).map(p => `<tr><td>Undated</td><td>${escapeHtml(p.method)}</td><td>${escapeHtml(p.notes || 'Legacy payment without date')}</td><td class="tabular font-bold" style="text-align:right">${formatMoney(p.amount)}</td></tr>`).join('')}
                        </tbody>
                    </table>
                </div>
               </div>`
            : '';

        const productsList = global.SFStatementPDF
            ? global.SFStatementPDF.computeProductsSummary(stmt)
            : (stmt.productsSummary || []);
        const productsHtml = productsList.length
            ? `<div class="card mb-4" style="padding:12px">
                <div class="overflow-x-auto">
                    <table class="data-table w-full" style="font-size:12.5px">
                        <thead>
                            <tr>
                                <th style="width:36px;text-align:center">#</th>
                                <th>Product / Service &amp; Details</th>
                                <th style="text-align:right">Total Qty</th>
                                <th style="text-align:right">Rate(s)</th>
                                <th>Invoices</th>
                                <th style="text-align:right">Total Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${productsList.map((pr, idx) => `
                                <tr>
                                    <td style="text-align:center">${idx + 1}</td>
                                    <td>
                                        <div class="font-semibold">${escapeHtml(pr.name)}</div>
                                        ${pr.description ? `<div class="text-xs" style="color:var(--text-muted)">${escapeHtml(pr.description)}</div>` : ''}
                                        ${pr.hsn ? `<div class="text-[11px] font-mono" style="color:var(--text-subtle)">HSN: ${escapeHtml(pr.hsn)}</div>` : ''}
                                    </td>
                                    <td class="tabular" style="text-align:right">${escapeHtml(pr.totalQty)} ${escapeHtml(pr.unit || '')}</td>
                                    <td class="tabular" style="text-align:right">${(pr.rates && pr.rates.length) ? pr.rates.map(r => formatMoney(r)).join(', ') : '—'}</td>
                                    <td class="text-xs font-mono">${escapeHtml((pr.invoices || []).join(', '))}</td>
                                    <td class="tabular font-bold" style="text-align:right">${formatMoney(pr.totalAmount)}</td>
                                </tr>`).join('')}
                        </tbody>
                    </table>
                </div>
               </div>`
            : '';

        return `
            <div class="card mb-4" style="background:#f8fafc;border:1px solid #cbd5e1">
                <div class="flex flex-wrap justify-between items-start gap-3">
                    <div>
                        <div class="text-lg font-serif font-bold" style="color:#1e3a8a">${escapeHtml(cust.name)}</div>
                        <div class="text-xs mt-1" style="color:var(--text-muted)">
                            Phone: ${escapeHtml(cust.phone || '—')} &nbsp;|&nbsp;
                            Email: ${escapeHtml(cust.email || '—')} &nbsp;|&nbsp;
                            GSTIN: ${escapeHtml(cust.gst || '—')}
                        </div>
                        <div class="text-xs mt-1" style="color:var(--text-muted)">Billing Address: ${escapeHtml(cust.address || '—')}</div>
                    </div>
                    <div class="text-right text-xs">
                        ${cust.id ? `<div class="font-mono" style="color:var(--text-muted)">ID: ${escapeHtml(cust.id)}</div>` : ''}
                        <div class="font-semibold mt-1" style="color:#1e3a8a">Period: ${periodLabel}</div>
                        <div style="color:var(--text-subtle)">Generated: ${escapeHtml(period.generatedAt || '')}</div>
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
                <div class="stat stat-sky"><div class="stat-label">Opening Balance</div><div class="stat-value text-lg">${formatMoney(sum.openingBalance)}</div></div>
                <div class="stat stat-gold"><div class="stat-label">Period Billed</div><div class="stat-value text-lg">${formatMoney(sum.periodBilled)}</div></div>
                <div class="stat stat-emerald"><div class="stat-label">Period Payments</div><div class="stat-value text-lg">${formatMoney(sum.periodTotalPayments)}</div></div>
                <div class="stat ${sum.closingOutstandingBalance > 0.01 ? 'stat-rose' : 'stat-emerald'}">
                    <div class="stat-label">Closing Balance</div>
                    <div class="stat-value text-lg">${formatMoney(sum.closingOutstandingBalance)}</div>
                </div>
            </div>

            <div class="p-3 rounded-xl mb-4 flex flex-wrap justify-between items-center gap-2 text-xs" style="background:#eff6ff;border:1px solid #bfdbfe">
                <strong style="color:#1e3a8a">LIFETIME TOTALS (All Invoices):</strong>
                <span>Invoices: <strong>${sum.totalInvoicesLifetime || 0}</strong> &nbsp;|&nbsp; Billed: <strong>${formatMoney(sum.lifetimeTotalBilled)}</strong> &nbsp;|&nbsp; Paid: <strong style="color:var(--emerald-text)">${formatMoney(sum.lifetimeTotalPaid)}</strong> &nbsp;|&nbsp; Outstanding: <strong style="color:${sum.lifetimeOutstanding > 0.01 ? 'var(--rose-text)' : 'var(--emerald-text)'}">${formatMoney(sum.lifetimeOutstanding)}</strong></span>
            </div>

            ${(recon.limitations && recon.limitations.length) ? `
            <div class="p-3 rounded-xl mb-4 text-xs" style="background:#fffbeb;border:1px solid #f59e0b;color:#92400e">
                <strong>Accounting Reconciliation Note (${escapeHtml(recon.balanceStatus)}):</strong>
                ${escapeHtml(recon.limitations.join(' '))}
            </div>` : ''}

            ${productsList.length ? `<div class="font-serif text-lg font-bold mb-2" style="color:#1e3a8a">Products &amp; Services Purchased (${productsList.length})</div>${productsHtml}` : ''}

            <div class="font-serif text-lg font-bold mb-2" style="color:#1e3a8a">Purchase Details (${(stmt.bills || []).length})</div>
            ${billsHtml}

            <div class="font-serif text-lg font-bold mt-5 mb-2" style="color:#1e3a8a">Payment History (${(stmt.payments || []).length})</div>
            <div class="card" style="padding:12px">
                ${paymentsHtml}
                ${directAdjHtml}
            </div>
        `;
    }

    async function generateIndividualStatement(opts) {
        const options = opts || {};
        const selectEl = document.getElementById('cs-customer-select');
        const fromEl = document.getElementById('cs-from');
        const toEl = document.getElementById('cs-to');
        const allEl = document.getElementById('cs-all-time');
        const resultEl = document.getElementById('cs-result');

        const customerVal = options.customerId || (selectEl ? selectEl.value : '');
        if (!customerVal) {
            showToast('Please select a customer first', 'alert-circle');
            return null;
        }
        const allTime = options.allTime !== undefined ? options.allTime : Boolean(allEl && allEl.checked);
        const from = fromEl ? fromEl.value : '';
        const to = toEl ? toEl.value : '';

        if (!allTime && (!from || !to)) {
            showToast('Please select both From Date and To Date', 'alert-circle');
            return null;
        }
        if (!allTime && from > to) {
            showToast('From Date cannot be after To Date', 'alert-circle');
            return null;
        }

        if (resultEl) {
            resultEl.innerHTML = '<div class="card p-8 text-center text-sm" style="color:var(--text-muted)">Generating customer statement...</div>';
        }

        const params = new URLSearchParams();
        if (/^[0-9a-fA-F]{24}$/.test(customerVal) || directoryRows.some(r => r.customerId === customerVal)) {
            params.set('customerId', customerVal);
        } else {
            params.set('name', customerVal);
        }
        if (allTime) {
            params.set('allTime', 'true');
        } else {
            params.set('from', from);
            params.set('to', to);
        }

        try {
            const data = await apiFetchJson('/reports/customer-statement?' + params.toString());
            currentStatementData = data;
            if (resultEl) {
                resultEl.innerHTML = buildStatementPreviewHtml(data.storeSettings, data.statement);
                if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [resultEl] });
            }
            const pdfBtn = document.getElementById('cs-download-pdf-btn');
            const printBtn = document.getElementById('cs-print-btn');
            if (pdfBtn) pdfBtn.disabled = false;
            if (printBtn) printBtn.disabled = false;
            return data;
        } catch (err) {
            currentStatementData = null;
            if (resultEl) {
                resultEl.innerHTML = `<div class="card p-6 text-center text-sm" style="color:var(--rose-text)">${escapeHtml(err.message)}</div>`;
            }
            showToast(err.message, 'alert-circle');
            return null;
        }
    }

    async function downloadCurrentStatementPdf() {
        if (!currentStatementData || !currentStatementData.statement) {
            showToast('Generate a statement first', 'alert-circle');
            return;
        }
        try {
            if (global.SFVendorLoader) await global.SFVendorLoader.ensurePdfLibs();
            const ctx = getContext();
            const logo = typeof ctx.ensureLogoBase64 === 'function'
                ? await ctx.ensureLogoBase64()
                : (typeof ctx.getLogoBase64 === 'function' ? ctx.getLogoBase64() : '');
            const settings = Object.assign({}, ctx.getStoreSettings ? ctx.getStoreSettings() : {}, currentStatementData.storeSettings || {});
            const filename = global.SFStatementPDF.downloadStatementPDF(currentStatementData.statement, settings, logo);
            showToast('Downloaded ' + filename, 'check-circle');
        } catch (err) {
            console.error(err);
            showToast('PDF generation failed: ' + err.message, 'alert-circle');
        }
    }

    async function printCurrentStatement() {
        if (!currentStatementData || !currentStatementData.statement) {
            showToast('Generate a statement first', 'alert-circle');
            return;
        }
        const ctx = getContext();
        let logo = typeof ctx.getLogoBase64 === 'function' ? ctx.getLogoBase64() : '';
        if (!logo && typeof ctx.ensureLogoBase64 === 'function') {
            logo = await ctx.ensureLogoBase64();
        }
        const settings = Object.assign({}, ctx.getStoreSettings ? ctx.getStoreSettings() : {}, currentStatementData.storeSettings || {});
        const html = global.SFStatementPDF.renderStatementPrintHtml(currentStatementData.statement, settings, logo);
        const frame = document.createElement('iframe');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
        document.body.appendChild(frame);
        const doc = frame.contentWindow.document;
        doc.open();
        doc.write(html);
        doc.close();
        frame.onload = function () {
            setTimeout(() => {
                frame.contentWindow.focus();
                frame.contentWindow.print();
                setTimeout(() => document.body.removeChild(frame), 1000);
            }, 250);
        };
    }

    function resetStatementFilters() {
        const searchEl = document.getElementById('cs-customer-search');
        const selectEl = document.getElementById('cs-customer-select');
        const fromEl = document.getElementById('cs-from');
        const toEl = document.getElementById('cs-to');
        const allEl = document.getElementById('cs-all-time');
        const resultEl = document.getElementById('cs-result');
        if (searchEl) searchEl.value = '';
        renderCustomerDropdownOptions('');
        if (selectEl) selectEl.value = '';
        selectedCustId = '';
        if (allEl) allEl.checked = false;
        if (fromEl) { fromEl.disabled = false; fromEl.value = getKolkataMonthStart(); }
        if (toEl) { toEl.disabled = false; toEl.value = getKolkataToday(); }
        currentStatementData = null;
        if (resultEl) {
            resultEl.innerHTML = '<div class="card p-8 text-center text-sm" style="color:var(--text-muted)">Select a customer and date range, then click <strong>Generate Statement</strong>.</div>';
        }
        const pdfBtn = document.getElementById('cs-download-pdf-btn');
        const printBtn = document.getElementById('cs-print-btn');
        if (pdfBtn) pdfBtn.disabled = true;
        if (printBtn) printBtn.disabled = true;
    }

    /* ============================================================
       OPEN FROM CUSTOMER PROFILE BUTTON
       ============================================================ */
    async function openFromCustomerProfile(customerObj) {
        const ctx = getContext();
        const user = typeof ctx.getCurrentUser === 'function' ? ctx.getCurrentUser() : null;
        if (!user || user.role !== 'admin') {
            showToast('Admin access required', 'alert-circle');
            return;
        }
        const isWeb = typeof ctx.isWebMode === 'function' && ctx.isWebMode();
        const custId = (customerObj && (customerObj._id || customerObj.id)) || '';
        const custName = (customerObj && customerObj.name) || '';

        // In desktop mode, switch to Reports -> Customer Statement tab pre-selected
        if (!isWeb && typeof ctx.goto === 'function') {
            ctx.goto('reports');
            const tabBtn = document.querySelector('#rpt-tabs button[data-rpt="cust-statement"]');
            if (tabBtn) tabBtn.click();
            await ensureStatementTabInitialized();
            const selectEl = document.getElementById('cs-customer-select');
            if (selectEl) {
                selectedCustId = custId || custName;
                renderCustomerDropdownOptions('');
                if (Array.from(selectEl.options).some(o => o.value === selectedCustId)) {
                    selectEl.value = selectedCustId;
                }
            }
            const allEl = document.getElementById('cs-all-time');
            if (allEl) {
                allEl.checked = true;
                initStatementFiltersDefault();
            }
            await generateIndividualStatement({ customerId: custId || custName, allTime: true });
            return;
        }

        // In web-mode (where page-reports is hidden), open a self-contained single-customer modal
        if (typeof ctx.openModal === 'function') {
            const fromDefault = getKolkataMonthStart();
            const toDefault = getKolkataToday();
            ctx.openModal(`
                <div class="font-serif text-2xl font-bold mb-1" style="color:#1e3a8a">Customer Statement</div>
                <div class="text-sm font-semibold mb-3">${escapeHtml(custName)}</div>
                <div class="grid grid-cols-2 gap-3 mb-3">
                    <div>
                        <label class="label">From Date</label>
                        <input class="input" type="date" id="modal-cs-from" value="${fromDefault}" />
                    </div>
                    <div>
                        <label class="label">To Date</label>
                        <input class="input" type="date" id="modal-cs-to" value="${toDefault}" />
                    </div>
                </div>
                <label class="flex items-center gap-2 text-xs font-semibold mb-4 cursor-pointer">
                    <input type="checkbox" id="modal-cs-all" checked />
                    <span>All-Time History</span>
                </label>
                <div class="flex gap-2">
                    <button class="btn btn-primary flex-1" id="modal-cs-pdf-btn">
                        <i data-lucide="file-down" class="w-4 h-4"></i> Download Statement PDF
                    </button>
                    <button class="btn btn-secondary" onclick="closeModal()">Close</button>
                </div>
            `);
            const allBox = document.getElementById('modal-cs-all');
            const mFrom = document.getElementById('modal-cs-from');
            const mTo = document.getElementById('modal-cs-to');
            const syncDisabled = () => {
                if (mFrom) mFrom.disabled = allBox.checked;
                if (mTo) mTo.disabled = allBox.checked;
            };
            syncDisabled();
            allBox?.addEventListener('change', syncDisabled);
            document.getElementById('modal-cs-pdf-btn')?.addEventListener('click', async () => {
                const params = new URLSearchParams();
                if (custId) params.set('customerId', custId);
                else params.set('name', custName);
                if (allBox.checked) params.set('allTime', 'true');
                else {
                    params.set('from', mFrom.value);
                    params.set('to', mTo.value);
                }
                try {
                    if (global.SFVendorLoader) await global.SFVendorLoader.ensurePdfLibs();
                    const data = await apiFetchJson('/reports/customer-statement?' + params.toString());
                    const logo = typeof ctx.ensureLogoBase64 === 'function'
                        ? await ctx.ensureLogoBase64()
                        : (typeof ctx.getLogoBase64 === 'function' ? ctx.getLogoBase64() : '');
                    const settings = Object.assign({}, ctx.getStoreSettings ? ctx.getStoreSettings() : {}, data.storeSettings || {});
                    const fn = global.SFStatementPDF.downloadStatementPDF(data.statement, settings, logo);
                    showToast('Downloaded ' + fn, 'check-circle');
                } catch (e) {
                    showToast(e.message, 'alert-circle');
                }
            });
        }
    }

    /* ============================================================
       FEATURE 2: BULK CUSTOMER STATEMENT PDF + ZIP EXPORT
       ============================================================ */
    function getFilteredBulkCustomers() {
        const q = (document.getElementById('bulk-search')?.value || '').trim().toLowerCase();
        const statusFilter = document.getElementById('bulk-filter-status')?.value || 'all';
        return directoryRows.filter(c => {
            if (statusFilter === 'outstanding' && c.lifetimeOutstandingBalance <= 0.01) return false;
            if (statusFilter === 'paid' && c.lifetimeOutstandingBalance > 0.01) return false;
            if (q && !`${c.name} ${c.phone} ${c.gst}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function updateBulkSelectionCount() {
        const countEl = document.getElementById('bulk-selected-count');
        if (countEl) countEl.textContent = `${bulkSelectedIds.size} selected`;
    }

    function renderBulkCustomerList() {
        const listEl = document.getElementById('bulk-customer-list');
        if (!listEl) return;
        const rows = getFilteredBulkCustomers();
        if (!rows.length) {
            listEl.innerHTML = '<div class="p-6 text-center text-xs" style="color:var(--text-muted)">No matching customers.</div>';
            updateBulkSelectionCount();
            return;
        }
        listEl.innerHTML = rows.map(c => {
            const checked = bulkSelectedIds.has(c.customerId) ? 'checked' : '';
            const out = Number(c.lifetimeOutstandingBalance) || 0;
            return `
                <label class="flex items-center justify-between gap-3 px-3 py-2 border-b cursor-pointer hover:bg-slate-50" style="border-color:var(--border)">
                    <span class="flex items-center gap-2.5 min-w-0">
                        <input type="checkbox" class="bulk-cust-cb" data-cid="${escapeHtml(c.customerId)}" ${checked} />
                        <span class="truncate">
                            <span class="font-semibold text-sm">${escapeHtml(c.name)}</span>
                            <span class="text-xs ml-1 font-mono" style="color:var(--text-muted)">${escapeHtml(c.phone || '—')}</span>
                            ${c.status === 'Archived' ? '<span class="badge ml-1" style="font-size:10px">Archived</span>' : ''}
                        </span>
                    </span>
                    <span class="text-xs font-mono font-semibold" style="color:${out > 0.01 ? 'var(--rose-text)' : 'var(--emerald-text)'}">
                        ${out > 0.01 ? 'Due ' + formatMoney(out) : 'Paid'}
                    </span>
                </label>`;
        }).join('');

        listEl.querySelectorAll('.bulk-cust-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                const cid = cb.dataset.cid;
                if (cb.checked) bulkSelectedIds.add(cid);
                else bulkSelectedIds.delete(cid);
                updateBulkSelectionCount();
            });
        });
        updateBulkSelectionCount();
    }

    let bulkLastFormat = 'zip';

    async function runBulkExport(overrideIds, formatArg) {
        if (bulkRunning) return;
        const format = formatArg || 'zip';
        bulkLastFormat = format;
        try {
            if (global.SFVendorLoader) {
                await global.SFVendorLoader.ensurePdfLibs();
                if (format === 'zip') await global.SFVendorLoader.ensureJsZip();
            }
        } catch (err) {
            showToast(err.message || 'Export library failed to load. Check internet connection.', 'alert-circle');
            return;
        }
        if (format === 'zip' && typeof global.JSZip !== 'function') {
            showToast('JSZip library not loaded. Check internet connection.', 'alert-circle');
            return;
        }
        const targetIds = Array.isArray(overrideIds) ? overrideIds : Array.from(bulkSelectedIds);
        if (!targetIds.length) {
            showToast('Select at least one customer for bulk export', 'alert-circle');
            return;
        }

        const allTime = Boolean(document.getElementById('bulk-all-time')?.checked);
        const from = document.getElementById('bulk-from')?.value || '';
        const to = document.getElementById('bulk-to')?.value || '';
        if (!allTime && (!from || !to)) {
            showToast('Select From Date and To Date or enable All-Time History', 'alert-circle');
            return;
        }
        if (!allTime && from > to) {
            showToast('From Date cannot be after To Date', 'alert-circle');
            return;
        }

        if (targetIds.length >= 25 && !overrideIds) {
            const label = format === 'combined_pdf' ? 'a combined PDF' : 'individual PDF statements packaged in a ZIP file';
            const ok = global.confirm(`Generate and download ${targetIds.length} customer statements as ${label}?`);
            if (!ok) return;
        }

        bulkRunning = true;
        bulkFailedItems = [];
        bulkAbortController = new AbortController();

        const startBtn = document.getElementById('bulk-generate-btn');
        const combinedBtn = document.getElementById('bulk-combined-pdf-btn');
        const cancelBtn = document.getElementById('bulk-cancel-btn');
        const retryBtn = document.getElementById('bulk-retry-btn');
        const progWrap = document.getElementById('bulk-progress-wrap');
        const progBar = document.getElementById('bulk-progress-bar');
        const progText = document.getElementById('bulk-progress-text');
        const failWrap = document.getElementById('bulk-failures-wrap');

        if (startBtn) startBtn.disabled = true;
        if (combinedBtn) combinedBtn.disabled = true;
        if (cancelBtn) cancelBtn.style.display = '';
        if (retryBtn) retryBtn.style.display = 'none';
        if (progWrap) progWrap.style.display = '';
        if (failWrap) failWrap.innerHTML = '';

        const totalTarget = targetIds.length;
        let completed = 0;
        const zip = format === 'zip' ? new global.JSZip() : null;
        const collectedStatements = [];
        const usedFilenames = new Set();
        const ctx = getContext();
        const logo = typeof ctx.ensureLogoBase64 === 'function'
            ? await ctx.ensureLogoBase64()
            : (typeof ctx.getLogoBase64 === 'function' ? ctx.getLogoBase64() : '');
        const localSettings = ctx.getStoreSettings ? ctx.getStoreSettings() : {};
        let mergedSettings = localSettings;

        const updateProgress = (msg) => {
            const pct = totalTarget ? Math.round((completed / totalTarget) * 100) : 0;
            if (progBar) progBar.style.width = pct + '%';
            if (progText) {
                progText.textContent = msg || `Completed ${completed} of ${totalTarget} (${totalTarget - completed} remaining)`;
            }
        };
        updateProgress();

        try {
            let batchSize = DEFAULT_BATCH_SIZE;
            for (let i = 0; i < targetIds.length;) {
                if (bulkAbortController.signal.aborted) break;
                const chunkIds = targetIds.slice(i, i + batchSize);
                const params = new URLSearchParams({
                    page: '1',
                    limit: String(chunkIds.length),
                    customerIds: chunkIds.join(',')
                });
                if (allTime) params.set('allTime', 'true');
                else { params.set('from', from); params.set('to', to); }

                let batchRes;
                try {
                    batchRes = await apiFetchJson('/reports/customer-statements-batch?' + params.toString(), bulkAbortController.signal);
                } catch (err) {
                    if (err.name === 'AbortError') break;
                    if (batchSize > 5) {
                        batchSize = Math.max(5, Math.floor(batchSize / 2));
                        continue;
                    }
                    chunkIds.forEach(cid => bulkFailedItems.push({ customerId: cid, name: cid, reason: err.message }));
                    completed += chunkIds.length;
                    i += chunkIds.length;
                    updateProgress();
                    continue;
                }

                mergedSettings = Object.assign({}, localSettings, batchRes.storeSettings || {});
                const statements = Array.isArray(batchRes.statements) ? batchRes.statements : [];

                for (const stmt of statements) {
                    if (bulkAbortController.signal.aborted) break;
                    try {
                        if (format === 'zip') {
                            const doc = global.SFStatementPDF.createStatementPdfDoc(stmt, mergedSettings, logo);
                            const pdfBuf = doc.output('arraybuffer');
                            const filename = global.SFStatementPDF.buildStatementFilename(stmt.customer, stmt.period, usedFilenames);
                            zip.file(filename, pdfBuf);
                        } else {
                            collectedStatements.push(stmt);
                        }
                    } catch (pdfErr) {
                        bulkFailedItems.push({
                            customerId: stmt.customer && stmt.customer.id,
                            name: (stmt.customer && stmt.customer.name) || 'Customer',
                            reason: pdfErr.message || 'PDF generation error'
                        });
                    }
                    completed++;
                    updateProgress();
                    await new Promise(r => setTimeout(r, 0));
                }
                i += chunkIds.length;
            }

            if (bulkAbortController.signal.aborted) {
                updateProgress(`Export cancelled (${completed} of ${totalTarget} processed).`);
                showToast('Bulk export cancelled', 'alert-circle');
            } else if (format === 'zip') {
                const fileCount = Object.keys(zip.files).length;
                if (fileCount > 0) {
                    updateProgress('Packaging ZIP archive...');
                    const zipBlob = await zip.generateAsync({ type: 'blob' });
                    const zipName = global.SFStatementPDF.buildBulkZipFilename({ allTime, fromDate: from, toDate: to });
                    const url = URL.createObjectURL(zipBlob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = zipName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    updateProgress(`Done! Packaged ${fileCount} PDF statements into ${zipName}.`);
                    showToast(`Downloaded ${zipName} (${fileCount} PDFs)`, 'check-circle');
                } else {
                    updateProgress('No PDFs generated.');
                    showToast('No PDFs were generated', 'alert-circle');
                }
            } else {
                if (collectedStatements.length > 0) {
                    updateProgress('Building combined PDF...');
                    const pdfName = global.SFStatementPDF.downloadCombinedStatementsPDF(
                        collectedStatements,
                        { allTime, fromDate: from, toDate: to },
                        mergedSettings,
                        logo
                    );
                    updateProgress(`Done! Downloaded ${pdfName} (${collectedStatements.length} customers).`);
                    showToast(`Downloaded ${pdfName}`, 'check-circle');
                } else {
                    updateProgress('No statements available for PDF.');
                    showToast('No statements available for PDF', 'alert-circle');
                }
            }

            if (bulkFailedItems.length && failWrap) {
                if (retryBtn) retryBtn.style.display = '';
                failWrap.innerHTML = `
                    <div class="p-3 rounded-xl text-xs" style="background:var(--rose-soft);color:var(--rose-text)">
                        <strong>Failed Exports (${bulkFailedItems.length}):</strong>
                        <ul class="mt-1 list-disc pl-4">
                            ${bulkFailedItems.map(f => `<li>${escapeHtml(f.name)}: ${escapeHtml(f.reason)}</li>`).join('')}
                        </ul>
                    </div>`;
            }
        } finally {
            bulkRunning = false;
            if (startBtn) startBtn.disabled = false;
            if (combinedBtn) combinedBtn.disabled = false;
            if (cancelBtn) cancelBtn.style.display = 'none';
        }
    }

    /* ============================================================
       FEATURE 3: CUSTOMER DIRECTORY EXPORT (EXCEL & CSV)
       ============================================================ */
    function getFilteredDirectoryRows() {
        const q = (document.getElementById('dir-search')?.value || '').trim().toLowerCase();
        const statusFilter = document.getElementById('dir-filter-status')?.value || 'all';
        const showArchived = document.getElementById('dir-show-archived')?.checked !== false;

        return directoryRows.filter(r => {
            if (!showArchived && r.status === 'Archived') return false;
            if (statusFilter === 'outstanding' && r.lifetimeOutstandingBalance <= 0.01) return false;
            if (statusFilter === 'paid' && r.lifetimeOutstandingBalance > 0.01) return false;
            if (q && !`${r.name} ${r.phone} ${r.gst} ${r.email}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function renderDirectoryTable() {
        const tbody = document.getElementById('dir-table-body');
        if (!tbody) return;
        const rows = getFilteredDirectoryRows();
        const totals = global.SFDirectoryExport.computeTotals(rows);

        const cCount = document.getElementById('dir-stat-count');
        const cBilled = document.getElementById('dir-stat-billed');
        const cPaid = document.getElementById('dir-stat-paid');
        const cOut = document.getElementById('dir-stat-outstanding');
        if (cCount) cCount.textContent = String(rows.length);
        if (cBilled) cBilled.textContent = formatMoney(totals.lifetimeTotalBilled);
        if (cPaid) cPaid.textContent = formatMoney(totals.lifetimeTotalPaid);
        if (cOut) cOut.textContent = formatMoney(totals.lifetimeOutstandingBalance);

        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="9" class="text-center p-6" style="color:var(--text-muted)">No matching customers found.</td></tr>';
            updateDirSelectionCount();
            return;
        }

        tbody.innerHTML = rows.map((r, idx) => {
            const checked = dirSelectedIds.has(r.customerId) ? 'checked' : '';
            return `
                <tr>
                    <td style="text-align:center"><input type="checkbox" class="dir-row-cb" data-cid="${escapeHtml(r.customerId)}" ${checked} /></td>
                    <td>${idx + 1}</td>
                    <td>
                        <div class="font-semibold">${escapeHtml(r.name)}</div>
                        ${r.gst ? `<div class="text-[11px] font-mono" style="color:var(--text-muted)">GST: ${escapeHtml(r.gst)}</div>` : ''}
                    </td>
                    <td class="font-mono text-xs">${escapeHtml(r.phone || '—')}</td>
                    <td class="text-xs" style="max-width:220px">${escapeHtml(r.address || '—')}</td>
                    <td class="tabular" style="text-align:right">${r.totalInvoices}</td>
                    <td class="tabular" style="text-align:right">${formatMoney(r.lifetimeTotalBilled)}</td>
                    <td class="tabular" style="text-align:right;color:var(--emerald-text)">${formatMoney(r.lifetimeTotalPaid)}</td>
                    <td class="tabular font-bold" style="text-align:right;color:${r.lifetimeOutstandingBalance > 0.01 ? 'var(--rose-text)' : 'var(--emerald-text)'}">${formatMoney(r.lifetimeOutstandingBalance)}</td>
                </tr>`;
        }).join('');

        tbody.querySelectorAll('.dir-row-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                if (cb.checked) dirSelectedIds.add(cb.dataset.cid);
                else dirSelectedIds.delete(cb.dataset.cid);
                updateDirSelectionCount();
            });
        });
        updateDirSelectionCount();
    }

    function updateDirSelectionCount() {
        const el = document.getElementById('dir-selected-count');
        if (el) el.textContent = `${dirSelectedIds.size} selected`;
    }

    function getRowsForDirectoryExport() {
        const filtered = getFilteredDirectoryRows();
        if (dirSelectedIds.size > 0) {
            return filtered.filter(r => dirSelectedIds.has(r.customerId));
        }
        return filtered;
    }

    /* ============================================================
       TAB INITIALIZATION & EVENT WIRING
       ============================================================ */
    let statementInitialized = false;
    let bulkInitialized = false;
    let dirInitialized = false;

    async function ensureStatementTabInitialized() {
        initStatementFiltersDefault();
        if (!directoryLoaded) {
            try { await loadDirectory(false); } catch (e) { console.warn(e); }
        }
        renderCustomerDropdownOptions(document.getElementById('cs-customer-search')?.value || '');

        if (statementInitialized) return;
        statementInitialized = true;

        attachDebouncedSearch(document.getElementById('cs-customer-search'), val => {
            renderCustomerDropdownOptions(val);
        });
        document.getElementById('cs-customer-select')?.addEventListener('change', e => {
            selectedCustId = e.target.value;
        });
        document.getElementById('cs-all-time')?.addEventListener('change', e => {
            const fromEl = document.getElementById('cs-from');
            const toEl = document.getElementById('cs-to');
            if (fromEl) fromEl.disabled = e.target.checked;
            if (toEl) toEl.disabled = e.target.checked;
        });
        document.getElementById('cs-generate-btn')?.addEventListener('click', () => generateIndividualStatement());
        document.getElementById('cs-download-pdf-btn')?.addEventListener('click', downloadCurrentStatementPdf);
        document.getElementById('cs-print-btn')?.addEventListener('click', printCurrentStatement);
        document.getElementById('cs-reset-btn')?.addEventListener('click', resetStatementFilters);
    }

    async function ensureBulkTabInitialized() {
        const fromEl = document.getElementById('bulk-from');
        const toEl = document.getElementById('bulk-to');
        if (fromEl && !fromEl.value) fromEl.value = getKolkataMonthStart();
        if (toEl && !toEl.value) toEl.value = getKolkataToday();

        if (!directoryLoaded) {
            try { await loadDirectory(false); } catch (e) { showToast(e.message, 'alert-circle'); }
        }
        renderBulkCustomerList();

        if (bulkInitialized) return;
        bulkInitialized = true;

        document.getElementById('bulk-all-time')?.addEventListener('change', e => {
            if (fromEl) fromEl.disabled = e.target.checked;
            if (toEl) toEl.disabled = e.target.checked;
        });
        attachDebouncedSearch(document.getElementById('bulk-search'), renderBulkCustomerList);
        document.getElementById('bulk-filter-status')?.addEventListener('change', renderBulkCustomerList);
        document.getElementById('bulk-select-all')?.addEventListener('click', () => {
            getFilteredBulkCustomers().forEach(c => bulkSelectedIds.add(c.customerId));
            renderBulkCustomerList();
        });
        document.getElementById('bulk-deselect-all')?.addEventListener('click', () => {
            bulkSelectedIds.clear();
            renderBulkCustomerList();
        });
        document.getElementById('bulk-generate-btn')?.addEventListener('click', () => runBulkExport(null, 'zip'));
        document.getElementById('bulk-combined-pdf-btn')?.addEventListener('click', () => runBulkExport(null, 'combined_pdf'));
        document.getElementById('bulk-cancel-btn')?.addEventListener('click', () => {
            if (bulkAbortController) bulkAbortController.abort();
        });
        document.getElementById('bulk-retry-btn')?.addEventListener('click', () => {
            const retryIds = bulkFailedItems.map(f => f.customerId).filter(Boolean);
            if (retryIds.length) runBulkExport(retryIds, bulkLastFormat);
        });
    }

    async function ensureDirectoryTabInitialized() {
        try {
            await loadDirectory(!directoryLoaded);
            renderDirectoryTable();
        } catch (e) {
            showToast(e.message, 'alert-circle');
        }

        if (dirInitialized) return;
        dirInitialized = true;

        attachDebouncedSearch(document.getElementById('dir-search'), renderDirectoryTable);
        document.getElementById('dir-filter-status')?.addEventListener('change', renderDirectoryTable);
        document.getElementById('dir-show-archived')?.addEventListener('change', renderDirectoryTable);
        document.getElementById('dir-refresh-btn')?.addEventListener('click', async () => {
            try {
                await loadDirectory(true);
                renderDirectoryTable();
                showToast('Customer directory refreshed', 'check-circle');
            } catch (e) { showToast(e.message, 'alert-circle'); }
        });
        document.getElementById('dir-select-all')?.addEventListener('change', e => {
            const rows = getFilteredDirectoryRows();
            if (e.target.checked) rows.forEach(r => dirSelectedIds.add(r.customerId));
            else dirSelectedIds.clear();
            renderDirectoryTable();
        });
        document.getElementById('dir-export-csv-btn')?.addEventListener('click', () => {
            const rows = getRowsForDirectoryExport();
            if (!rows.length) { showToast('No customers selected to export', 'alert-circle'); return; }
            global.SFDirectoryExport.downloadDirectoryCsv(rows, 'Smart_Friends_Customer_Directory.csv');
            showToast('Customer Directory CSV downloaded', 'check-circle');
        });
        document.getElementById('dir-export-pdf-btn')?.addEventListener('click', async () => {
            const rows = getRowsForDirectoryExport();
            if (!rows.length) { showToast('No customers selected to export', 'alert-circle'); return; }
            try {
                if (global.SFVendorLoader) await global.SFVendorLoader.ensurePdfLibs();
                const ctx = getContext();
                const logo = typeof ctx.ensureLogoBase64 === 'function'
                    ? await ctx.ensureLogoBase64()
                    : (typeof ctx.getLogoBase64 === 'function' ? ctx.getLogoBase64() : '');
                const settings = ctx.getStoreSettings ? ctx.getStoreSettings() : {};
                const fn = global.SFStatementPDF.downloadDirectoryPDF(rows, settings, logo, 'Smart_Friends_Customer_Directory.pdf');
                showToast('Downloaded ' + fn, 'check-circle');
            } catch (e) {
                console.error(e);
                showToast('PDF export failed: ' + e.message, 'alert-circle');
            }
        });
        document.getElementById('dir-export-xlsx-btn')?.addEventListener('click', async () => {
            const rows = getRowsForDirectoryExport();
            if (!rows.length) { showToast('No customers selected to export', 'alert-circle'); return; }
            try {
                if (global.SFVendorLoader) await global.SFVendorLoader.ensureExcelJS();
                await global.SFDirectoryExport.downloadDirectoryExcel(rows, 'Smart_Friends_Customer_Directory.xlsx');
                showToast('Customer Directory Excel (.xlsx) downloaded', 'check-circle');
            } catch (e) {
                console.error(e);
                showToast('Excel export failed: ' + e.message, 'alert-circle');
            }
        });
    }

    function onTabOpen(key) {
        const salesFilters = document.getElementById('rpt-sales-filters');
        const isCustomerTab = ['cust-statement', 'bulk-statements', 'cust-directory'].includes(key);
        if (salesFilters) salesFilters.style.display = isCustomerTab ? 'none' : '';

        if (key === 'cust-statement') ensureStatementTabInitialized();
        else if (key === 'bulk-statements') ensureBulkTabInitialized();
        else if (key === 'cust-directory') ensureDirectoryTabInitialized();
    }

    global.SFCustomerReportsUI = {
        onTabOpen,
        openFromCustomerProfile
    };
})(typeof window !== 'undefined' ? window : global);
