/* ============================================================
   SFStatementPDF — Customer Statement PDF & Print Renderer
   Blue-and-white Smart Friends Statement of Accounts layout
   matching the reference Customer History design.
   Works in Browser (<script>) and Node (CommonJS) for testing.
   ============================================================ */
(function (global) {
    'use strict';

    const COLORS = {
        navy: [30, 58, 138],       // #1E3A8A
        blue: [59, 130, 246],      // #3B82F6
        softBlue: [239, 246, 255], // #EFF6FF
        slateBg: [248, 250, 252],  // #F8FAFC
        border: [203, 213, 225],   // #CBD5E1
        emerald: [16, 185, 129],   // #10B981
        rose: [220, 38, 38],       // #DC2626
        amberBg: [255, 251, 235],  // #FFFBEB
        amberBorder: [245, 158, 11],
        amberText: [146, 64, 14],
        text: [30, 41, 59],        // #1E293B
        muted: [100, 116, 139]     // #64748B
    };

    function round2(n) {
        const v = Number(n);
        return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) / 100 : 0;
    }

    function formatInrNumber(val) {
        const n = round2(val);
        const hasPaise = Math.abs(n - Math.round(n)) > 0.005;
        return Math.abs(n).toLocaleString('en-IN', {
            minimumFractionDigits: hasPaise ? 2 : 0,
            maximumFractionDigits: 2
        });
    }

    function formatPdfMoney(val) {
        const n = round2(val);
        const prefix = n < 0 ? '-Rs. ' : 'Rs. ';
        return prefix + formatInrNumber(n);
    }

    function formatHtmlMoney(val) {
        const n = round2(val);
        const prefix = n < 0 ? '-₹ ' : '₹ ';
        return prefix + formatInrNumber(n);
    }

    function escapeHtml(str) {
        return String(str === null || str === undefined ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function sanitizeFilenamePart(str, fallback) {
        const cleaned = String(str || '')
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 60);
        return cleaned || (fallback || 'Customer');
    }

    function buildStatementFilename(customer, period, usedFilenames) {
        const safeName = sanitizeFilenamePart(customer && customer.name, 'Customer');
        const rangePart = (period && !period.allTime && period.fromDate && period.toDate)
            ? `${sanitizeFilenamePart(period.fromDate, '')}_${sanitizeFilenamePart(period.toDate, '')}`
            : 'All_Time';

        let base = `Customer_Statement_${safeName}_${rangePart}`;
        let candidate = `${base}.pdf`;

        if (usedFilenames && usedFilenames.has(candidate.toLowerCase())) {
            const idSuffix = sanitizeFilenamePart(
                customer && customer.id ? String(customer.id).slice(-6) : '',
                ''
            );
            if (idSuffix) {
                const withId = `${base}_${idSuffix}.pdf`;
                if (!usedFilenames.has(withId.toLowerCase())) {
                    candidate = withId;
                }
            }
            let counter = 2;
            while (usedFilenames.has(candidate.toLowerCase())) {
                candidate = `${base}_${counter}.pdf`;
                counter++;
            }
        }
        if (usedFilenames) {
            usedFilenames.add(candidate.toLowerCase());
        }
        return candidate;
    }

    function buildBulkZipFilename(period) {
        if (period && !period.allTime && period.fromDate && period.toDate) {
            return `Smart_Friends_Customer_Statements_${sanitizeFilenamePart(period.fromDate, '')}_${sanitizeFilenamePart(period.toDate, '')}.zip`;
        }
        return 'Smart_Friends_Customer_Statements_All_Time.zip';
    }

    function getJsPdfCtor() {
        if (global.jspdf && global.jspdf.jsPDF) return global.jspdf.jsPDF;
        if (global.jsPDF) return global.jsPDF;
        throw new Error('jsPDF library is not loaded.');
    }

    function computeProductsSummary(statement) {
        if (Array.isArray(statement && statement.productsSummary)) {
            return statement.productsSummary;
        }
        const map = new Map();
        ((statement && statement.bills) || []).forEach(bill => {
            (bill.items || []).forEach(it => {
                const name = String(it.name || 'Item').trim();
                const desc = String(it.description || '').trim();
                const unit = String(it.unit || '').trim();
                const hsn = String(it.hsn || '').trim();
                const key = `${name.toLowerCase()}|${desc.toLowerCase()}|${unit.toLowerCase()}|${hsn.toLowerCase()}`;
                if (!map.has(key)) {
                    map.set(key, { name, description: desc, hsn, unit, totalQty: 0, rates: new Set(), invoices: new Set(), totalAmount: 0 });
                }
                const entry = map.get(key);
                entry.totalQty = round2(entry.totalQty + (Number(it.qty) || 0));
                if (Number(it.rate) > 0) entry.rates.add(round2(it.rate));
                if (bill.inv) entry.invoices.add(bill.inv);
                entry.totalAmount = round2(entry.totalAmount + (Number(it.amount) || 0));
            });
        });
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

    function stampPageFooters(doc, footerLeftText) {
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const marginL = 14;
        const marginR = 14;
        const totalPages = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setDrawColor(...COLORS.border);
            doc.setLineWidth(0.2);
            doc.line(marginL, pageH - 13, pageW - marginR, pageH - 13);
            doc.setFont('Helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(...COLORS.muted);
            doc.text(footerLeftText, marginL, pageH - 8.5);
            doc.text(`Page ${p} of ${totalPages}`, pageW - marginR, pageH - 8.5, { align: 'right' });
        }
    }

    function renderStatementIntoDoc(doc, statement, storeSettings, logoBase64) {
        const pageW = doc.internal.pageSize.getWidth(); // 210
        const pageH = doc.internal.pageSize.getHeight(); // 297
        const marginL = 14;
        const marginR = 14;
        const contentW = pageW - marginL - marginR; // 182
        const bottomLimit = pageH - 18;

        const cust = statement.customer || {};
        const period = statement.period || {};
        const sum = statement.summary || {};
        const recon = statement.reconciliation || {};
        const settings = storeSettings || {};

        let y = 12;

        function ensureSpace(neededMm) {
            if (y + neededMm > bottomLimit) {
                doc.addPage();
                y = 16;
            }
        }

        // ---- HEADER (Logo + Company Info on left, Statement Title on right) ----
        let leftY = y;
        if (logoBase64) {
            try {
                doc.addImage(logoBase64, 'PNG', marginL, leftY, 72, 13.7);
                leftY += 16;
            } catch (e) {
                doc.setFont('Helvetica', 'bold');
                doc.setFontSize(16);
                doc.setTextColor(...COLORS.navy);
                doc.text(settings.name || 'SMART FRIENDS', marginL, leftY + 6);
                leftY += 10;
            }
        } else {
            doc.setFont('Helvetica', 'bold');
            doc.setFontSize(16);
            doc.setTextColor(...COLORS.navy);
            doc.text(settings.name || 'SMART FRIENDS', marginL, leftY + 6);
            leftY += 10;
        }

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...COLORS.muted);
        if (settings.address) {
            const addrLines = String(settings.address).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
            addrLines.forEach(line => {
                const wrapped = doc.splitTextToSize(line, 95);
                doc.text(wrapped, marginL, leftY);
                leftY += wrapped.length * 3.8;
            });
        }
        const contactParts = [];
        if (settings.phone) contactParts.push('Phone: ' + settings.phone);
        if (settings.email) contactParts.push('Email: ' + settings.email);
        if (contactParts.length) {
            doc.text(contactParts.join(' | '), marginL, leftY);
            leftY += 3.8;
        }
        if (settings.gst) {
            doc.text('GSTIN: ' + settings.gst, marginL, leftY);
            leftY += 3.8;
        }
        doc.setTextColor(...COLORS.blue);
        doc.setFont('Helvetica', 'bold');
        doc.text('Customer Statement & Statement of Accounts', marginL, leftY + 1);
        leftY += 4.5;

        let rightY = y + 5;
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(...COLORS.navy);
        doc.text('CUSTOMER STATEMENT', pageW - marginR, rightY, { align: 'right' });
        rightY += 6;

        doc.setFontSize(8.5);
        doc.setFont('Helvetica', 'normal');
        doc.setTextColor(...COLORS.text);
        const periodLabel = period.allTime
            ? 'All-Time History'
            : `${period.fromDisplay || period.fromDate} to ${period.toDisplay || period.toDate}`;
        doc.text('Period: ' + periodLabel, pageW - marginR, rightY, { align: 'right' });
        rightY += 4.2;
        doc.setTextColor(...COLORS.muted);
        doc.text('Generated: ' + (period.generatedAt || ''), pageW - marginR, rightY, { align: 'right' });
        rightY += 4.2;
        if (cust.archived) {
            doc.setTextColor(...COLORS.rose);
            doc.setFont('Helvetica', 'bold');
            doc.text('Status: ARCHIVED', pageW - marginR, rightY, { align: 'right' });
            rightY += 4.2;
        }

        y = Math.max(leftY, rightY) + 2;
        doc.setDrawColor(...COLORS.navy);
        doc.setLineWidth(0.8);
        doc.line(marginL, y, pageW - marginR, y);
        y += 5;

        // ---- CUSTOMER DETAILS BOX ----
        const addrText = cust.address ? String(cust.address).replace(/\r?\n/g, ', ') : '—';
        const wrappedAddr = doc.splitTextToSize('Billing Address: ' + addrText, contentW - 10);
        const custBoxH = 19 + (wrappedAddr.length - 1) * 3.8;
        ensureSpace(custBoxH + 4);

        doc.setFillColor(...COLORS.slateBg);
        doc.setDrawColor(...COLORS.border);
        doc.setLineWidth(0.3);
        doc.roundedRect(marginL, y, contentW, custBoxH, 2, 2, 'FD');

        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...COLORS.navy);
        doc.text('CLIENT: ' + (cust.name || 'Customer'), marginL + 4, y + 5.5);

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...COLORS.text);
        if (cust.id) {
            doc.text('Customer ID: ' + cust.id, pageW - marginR - 4, y + 5.5, { align: 'right' });
        }

        const midRow = `Phone: ${cust.phone || '—'}   |   Email: ${cust.email || '—'}   |   GSTIN: ${cust.gst || '—'}`;
        doc.text(doc.splitTextToSize(midRow, contentW - 8), marginL + 4, y + 10.5);
        doc.setTextColor(...COLORS.muted);
        doc.text(wrappedAddr, marginL + 4, y + 15.2);

        y += custBoxH + 5;

        // ---- FINANCIAL SUMMARY GRID (Period vs Lifetime clearly separated) ----
        ensureSpace(34);
        const cardW = (contentW - 9) / 4;
        const cardH = 14;

        // Row 1: Selected Period Summary
        const periodCards = [
            { label: 'OPENING BALANCE', val: formatPdfMoney(sum.openingBalance), color: COLORS.navy, bg: COLORS.softBlue },
            { label: 'BILLED (PERIOD)', val: formatPdfMoney(sum.periodBilled), color: COLORS.navy, bg: COLORS.slateBg },
            { label: 'PAYMENTS (PERIOD)', val: formatPdfMoney(sum.periodTotalPayments), color: COLORS.emerald, bg: [236, 253, 245] },
            {
                label: 'CLOSING BALANCE',
                val: formatPdfMoney(sum.closingOutstandingBalance),
                color: sum.closingOutstandingBalance > 0.01 ? COLORS.rose : COLORS.emerald,
                bg: sum.closingOutstandingBalance > 0.01 ? [254, 242, 242] : [236, 253, 245]
            }
        ];

        periodCards.forEach((c, idx) => {
            const cx = marginL + idx * (cardW + 3);
            doc.setFillColor(...c.bg);
            doc.setDrawColor(...COLORS.border);
            doc.roundedRect(cx, y, cardW, cardH, 1.5, 1.5, 'FD');
            doc.setFont('Helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(...COLORS.muted);
            doc.text(c.label, cx + cardW / 2, y + 4.5, { align: 'center' });
            doc.setFontSize(10);
            doc.setTextColor(...c.color);
            doc.text(c.val, cx + cardW / 2, y + 10.8, { align: 'center' });
        });
        y += cardH + 3;

        // Row 2: Lifetime Summary Bar
        doc.setFillColor(...COLORS.slateBg);
        doc.setDrawColor(...COLORS.border);
        doc.roundedRect(marginL, y, contentW, 9, 1.5, 1.5, 'FD');
        doc.setFontSize(7.8);
        doc.setFont('Helvetica', 'bold');
        doc.setTextColor(...COLORS.navy);
        doc.text('LIFETIME SUMMARY:', marginL + 3, y + 5.7);
        doc.setFont('Helvetica', 'normal');
        doc.setTextColor(...COLORS.text);
        const ltText = `Invoices: ${sum.totalInvoicesLifetime || 0}   |   Total Billed: ${formatPdfMoney(sum.lifetimeTotalBilled)}   |   Total Paid: ${formatPdfMoney(sum.lifetimeTotalPaid)}   |   Outstanding: ${formatPdfMoney(sum.lifetimeOutstanding)}`;
        doc.text(ltText, pageW - marginR - 3, y + 5.7, { align: 'right' });
        y += 12;

        // Reconciliation notice if historical estimation / limitations exist
        if (recon.limitations && recon.limitations.length) {
            const noteStr = 'Accounting Note: ' + recon.limitations.join(' ');
            const wrappedNote = doc.splitTextToSize(noteStr, contentW - 8);
            const noteH = wrappedNote.length * 3.6 + 5;
            ensureSpace(noteH + 3);
            doc.setFillColor(...COLORS.amberBg);
            doc.setDrawColor(...COLORS.amberBorder);
            doc.roundedRect(marginL, y, contentW, noteH, 1.5, 1.5, 'FD');
            doc.setFont('Helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(...COLORS.amberText);
            doc.text(wrappedNote, marginL + 4, y + 4.5);
            y += noteH + 4;
        }

        // ---- PRODUCTS PURCHASED SUMMARY ----
        const productsSummary = computeProductsSummary(statement);
        if (productsSummary.length) {
            ensureSpace(22);
            doc.setFont('Helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(...COLORS.navy);
            doc.text(`Products & Services Purchased (${productsSummary.length} Item${productsSummary.length === 1 ? '' : 's'})`, marginL, y);
            y += 2.5;
            doc.setDrawColor(...COLORS.blue);
            doc.setLineWidth(0.4);
            doc.line(marginL, y, pageW - marginR, y);
            y += 3.5;

            const prodRows = productsSummary.map((pr, idx) => {
                const descLines = [pr.name];
                if (pr.description) descLines.push(pr.description);
                if (pr.hsn) descLines.push(`HSN: ${pr.hsn}`);
                const rateStr = (pr.rates && pr.rates.length)
                    ? pr.rates.map(r => formatPdfMoney(r)).join(', ')
                    : '—';
                return [
                    String(idx + 1),
                    descLines.join('\n'),
                    `${pr.totalQty} ${pr.unit || ''}`.trim(),
                    rateStr,
                    (pr.invoices || []).join(', ') || String(pr.invoiceCount || 0),
                    formatPdfMoney(pr.totalAmount)
                ];
            });

            doc.autoTable({
                startY: y,
                margin: { left: marginL, right: marginR, bottom: 18 },
                head: [['#', 'Product / Service & Details', 'Total Qty', 'Rate(s)', 'Invoices', 'Total Amount']],
                body: prodRows,
                showHead: 'everyPage',
                rowPageBreak: 'avoid',
                theme: 'grid',
                headStyles: {
                    fillColor: COLORS.navy,
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 8,
                    cellPadding: 2.2
                },
                styles: {
                    font: 'Helvetica',
                    fontSize: 7.8,
                    cellPadding: 2.2,
                    textColor: COLORS.text,
                    lineColor: COLORS.border,
                    lineWidth: 0.2,
                    overflow: 'linebreak'
                },
                alternateRowStyles: { fillColor: COLORS.slateBg },
                columnStyles: {
                    0: { cellWidth: 9, halign: 'center' },
                    1: { cellWidth: 68 },
                    2: { cellWidth: 23, halign: 'right' },
                    3: { cellWidth: 26, halign: 'right' },
                    4: { cellWidth: 28 },
                    5: { cellWidth: 28, halign: 'right', fontStyle: 'bold' }
                }
            });
            y = doc.lastAutoTable.finalY + 6;
        }

        // ---- DETAILED PURCHASE HISTORY (Invoice-Wise) ----
        ensureSpace(14);
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...COLORS.navy);
        doc.text(`Purchase Details (${statement.bills.length} Invoice${statement.bills.length === 1 ? '' : 's'} in Period)`, marginL, y);
        y += 2.5;
        doc.setDrawColor(...COLORS.blue);
        doc.setLineWidth(0.4);
        doc.line(marginL, y, pageW - marginR, y);
        y += 4;

        if (!statement.bills.length) {
            doc.setFont('Helvetica', 'italic');
            doc.setFontSize(9);
            doc.setTextColor(...COLORS.muted);
            doc.text('No invoices recorded within the selected period.', marginL, y + 4);
            y += 10;
        } else {
            statement.bills.forEach(bill => {
                ensureSpace(26);

                // Invoice header banner
                doc.setFillColor(...COLORS.softBlue);
                doc.setDrawColor(...COLORS.blue);
                doc.setLineWidth(0.3);
                doc.rect(marginL, y, contentW, 7.5, 'FD');
                doc.setFont('Helvetica', 'bold');
                doc.setFontSize(9);
                doc.setTextColor(...COLORS.navy);
                doc.text(`Invoice: ${bill.inv}  (${bill.type || 'Normal'})`, marginL + 3, y + 5);
                doc.setFont('Helvetica', 'normal');
                doc.setTextColor(...COLORS.text);
                doc.text(`Date: ${bill.dateDisplay || bill.date || 'Undated'}${bill.dateEstimated ? ' (Est.)' : ''}`, pageW - marginR - 3, y + 5, { align: 'right' });
                y += 8.2;

                const bodyRows = (bill.items && bill.items.length)
                    ? bill.items.map((it, idx) => {
                        const descParts = [it.name || 'Item'];
                        if (it.description) descParts.push(it.description);
                        if (it.hsn) descParts.push(`HSN: ${it.hsn}`);

                        const taxBits = [];
                        if (it.discountPercent > 0) taxBits.push(`Disc ${it.discountPercent}%`);
                        if (it.gstRate > 0) taxBits.push(`GST ${it.gstRate}%`);
                        const taxCell = taxBits.length ? taxBits.join('\n') : '—';

                        return [
                            String(idx + 1),
                            descParts.join('\n'),
                            `${it.qty || 0} ${it.unit || ''}`.trim(),
                            formatPdfMoney(it.rate),
                            taxCell,
                            formatPdfMoney(it.amount)
                        ];
                    })
                    : [[
                        '1',
                        'Itemized details not recorded on invoice',
                        '1 Job',
                        formatPdfMoney(bill.total),
                        '—',
                        formatPdfMoney(bill.total)
                    ]];

                doc.autoTable({
                    startY: y,
                    margin: { left: marginL, right: marginR, bottom: 18 },
                    head: [['#', 'Description', 'Qty / Unit', 'Rate', 'Disc / GST', 'Amount']],
                    body: bodyRows,
                    showHead: 'everyPage',
                    rowPageBreak: 'avoid',
                    theme: 'grid',
                    headStyles: {
                        fillColor: COLORS.navy,
                        textColor: [255, 255, 255],
                        fontStyle: 'bold',
                        fontSize: 8,
                        cellPadding: 2.2
                    },
                    styles: {
                        font: 'Helvetica',
                        fontSize: 8,
                        cellPadding: 2.2,
                        textColor: COLORS.text,
                        lineColor: COLORS.border,
                        lineWidth: 0.2,
                        overflow: 'linebreak'
                    },
                    alternateRowStyles: { fillColor: COLORS.slateBg },
                    columnStyles: {
                        0: { cellWidth: 9, halign: 'center' },
                        1: { cellWidth: 79 },
                        2: { cellWidth: 23, halign: 'right' },
                        3: { cellWidth: 23, halign: 'right' },
                        4: { cellWidth: 22, halign: 'center' },
                        5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' }
                    }
                });

                y = doc.lastAutoTable.finalY + 2;
                ensureSpace(9);

                // Invoice Totals strip
                const extras = [];
                if (bill.discountAmount > 0) extras.push(`Disc: -${formatPdfMoney(bill.discountAmount)}`);
                if (bill.gst > 0) extras.push(`GST: ${formatPdfMoney(bill.gst)}`);
                const extrasStr = extras.length ? extras.join(' | ') + '  |  ' : '';

                doc.setFont('Helvetica', 'bold');
                doc.setFontSize(8.2);
                doc.setTextColor(...COLORS.text);
                const summaryLine = `${extrasStr}Total: ${formatPdfMoney(bill.total)}  |  Current Paid: ${formatPdfMoney(bill.paid)}  |  Due: ${formatPdfMoney(bill.due)}`;
                doc.text(summaryLine, pageW - marginR, y + 3.5, { align: 'right' });
                y += 8;
            });
        }

        // ---- PAYMENT HISTORY TABLE ----
        ensureSpace(22);
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...COLORS.navy);
        doc.text(`Payment History (${statement.payments.length} Recorded Payment${statement.payments.length === 1 ? '' : 's'})`, marginL, y);
        y += 2.5;
        doc.setDrawColor(...COLORS.blue);
        doc.setLineWidth(0.4);
        doc.line(marginL, y, pageW - marginR, y);
        y += 4;

        if (!statement.payments.length) {
            doc.setFont('Helvetica', 'italic');
            doc.setFontSize(8.8);
            doc.setTextColor(...COLORS.muted);
            doc.text('No separate dated Payment ledger entries within this period.', marginL, y + 4);
            y += 9;
        } else {
            const payRows = statement.payments.map(p => [
                p.dateDisplay || p.date || 'Undated',
                p.method || 'Cash',
                p.notes || '—',
                formatPdfMoney(p.amount),
                p.runningBalance !== null && p.runningBalance !== undefined
                    ? formatPdfMoney(p.runningBalance)
                    : '—'
            ]);

            doc.autoTable({
                startY: y,
                margin: { left: marginL, right: marginR, bottom: 18 },
                head: [['Date', 'Method', 'Notes / Reference', 'Amount', 'Running Bal.']],
                body: payRows,
                showHead: 'everyPage',
                rowPageBreak: 'avoid',
                theme: 'grid',
                headStyles: {
                    fillColor: COLORS.navy,
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 8,
                    cellPadding: 2.2
                },
                styles: {
                    fontSize: 8,
                    cellPadding: 2.2,
                    textColor: COLORS.text,
                    lineColor: COLORS.border,
                    lineWidth: 0.2
                },
                alternateRowStyles: { fillColor: COLORS.slateBg },
                columnStyles: {
                    0: { cellWidth: 28 },
                    1: { cellWidth: 26 },
                    2: { cellWidth: 68 },
                    3: { cellWidth: 30, halign: 'right', fontStyle: 'bold', textColor: COLORS.emerald },
                    4: { cellWidth: 30, halign: 'right' }
                }
            });
            y = doc.lastAutoTable.finalY + 5;
        }

        // ---- DIRECT INVOICE PAYMENTS & UNDATED TRANSACTIONS ----
        const directRows = (statement.directBillPayments || []).map(d => [
            d.billDateDisplay || d.billDate || 'Undated',
            d.inv || '—',
            'Direct invoice payment (POS / Mark-as-Paid)',
            formatPdfMoney(d.amount)
        ]);
        const undatedRows = (statement.undatedPayments || []).map(p => [
            'Undated',
            p.method || 'Payment',
            p.notes || 'Legacy payment without recorded date',
            formatPdfMoney(p.amount)
        ]);
        const adjRows = [...directRows, ...undatedRows];

        if (adjRows.length) {
            ensureSpace(22);
            doc.setFont('Helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(...COLORS.navy);
            doc.text('Direct Invoice Payments & Undated Legacy Adjustments', marginL, y);
            y += 3;

            doc.autoTable({
                startY: y,
                margin: { left: marginL, right: marginR, bottom: 18 },
                head: [['Attributed Date', 'Reference', 'Details', 'Amount']],
                body: adjRows,
                showHead: 'everyPage',
                rowPageBreak: 'avoid',
                theme: 'grid',
                headStyles: {
                    fillColor: COLORS.blue,
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 8,
                    cellPadding: 2
                },
                styles: {
                    fontSize: 7.8,
                    cellPadding: 2,
                    textColor: COLORS.text,
                    lineColor: COLORS.border,
                    lineWidth: 0.2
                },
                columnStyles: {
                    0: { cellWidth: 30 },
                    1: { cellWidth: 30 },
                    2: { cellWidth: 92 },
                    3: { cellWidth: 30, halign: 'right', fontStyle: 'bold' }
                }
            });
            y = doc.lastAutoTable.finalY + 5;
        }

        // ---- CLOSING RECONCILIATION BOX ----
        ensureSpace(22);
        doc.setFillColor(...COLORS.softBlue);
        doc.setDrawColor(...COLORS.navy);
        doc.setLineWidth(0.4);
        doc.roundedRect(marginL, y, contentW, 16, 2, 2, 'FD');

        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...COLORS.navy);
        doc.text('STATEMENT RECONCILIATION', marginL + 4, y + 5.5);

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...COLORS.text);
        const formulaLine = `Opening (${formatPdfMoney(sum.openingBalance)}) + Billed (${formatPdfMoney(sum.periodBilled)}) - Payments (${formatPdfMoney(sum.periodTotalPayments)})`;
        doc.text(formulaLine, marginL + 4, y + 11.5);

        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(...(sum.closingOutstandingBalance > 0.01 ? COLORS.rose : COLORS.emerald));
        doc.text(`Closing Balance: ${formatPdfMoney(sum.closingOutstandingBalance)}`, pageW - marginR - 4, y + 10.5, { align: 'right' });
    }

    /**
     * Generates a jsPDF document for a single customer statement.
     */
    function createStatementPdfDoc(statement, storeSettings, logoBase64) {
        const jsPDF = getJsPdfCtor();
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        if (typeof doc.autoTable !== 'function') {
            throw new Error('jspdf-autotable plugin is not loaded.');
        }
        renderStatementIntoDoc(doc, statement, storeSettings, logoBase64);
        const period = (statement && statement.period) || {};
        stampPageFooters(doc, `Smart Friends · Statement of Accounts · Generated ${period.generatedAt || ''}`);
        return doc;
    }

    /**
     * Generates a single combined multi-customer PDF (each customer starts on a new page).
     */
    function createCombinedStatementsPdfDoc(statements, storeSettings, logoBase64) {
        const list = Array.isArray(statements) ? statements : [];
        if (!list.length) throw new Error('No statements to export.');
        const jsPDF = getJsPdfCtor();
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        if (typeof doc.autoTable !== 'function') {
            throw new Error('jspdf-autotable plugin is not loaded.');
        }
        list.forEach((stmt, idx) => {
            if (idx > 0) doc.addPage();
            renderStatementIntoDoc(doc, stmt, storeSettings, logoBase64);
        });
        const period = (list[0] && list[0].period) || {};
        stampPageFooters(doc, `Smart Friends · Bulk Customer Statements (${list.length} Customers) · Generated ${period.generatedAt || ''}`);
        return doc;
    }

    function downloadCombinedStatementsPDF(statements, period, storeSettings, logoBase64) {
        const doc = createCombinedStatementsPdfDoc(statements, storeSettings, logoBase64);
        const rangePart = (period && !period.allTime && period.fromDate && period.toDate)
            ? `${sanitizeFilenamePart(period.fromDate, '')}_${sanitizeFilenamePart(period.toDate, '')}`
            : 'All_Time';
        const filename = `Smart_Friends_Customer_Statements_${rangePart}.pdf`;
        doc.save(filename);
        return filename;
    }

    function createDirectoryPdfDoc(rows, storeSettings, logoBase64) {
        const list = Array.isArray(rows) ? rows : [];
        const jsPDF = getJsPdfCtor();
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        if (typeof doc.autoTable !== 'function') {
            throw new Error('jspdf-autotable plugin is not loaded.');
        }
        const pageW = doc.internal.pageSize.getWidth();
        const marginL = 14;
        const marginR = 14;
        const settings = storeSettings || {};

        let y = 12;
        if (logoBase64) {
            try {
                doc.addImage(logoBase64, 'PNG', marginL, y, 60, 11.4);
            } catch (e) {}
        }
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(...COLORS.navy);
        doc.text('CUSTOMER DIRECTORY REPORT', pageW - marginR, y + 6, { align: 'right' });

        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...COLORS.muted);
        const genTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST';
        doc.text(`Smart Friends · Total Customers: ${list.length} · Generated: ${genTime}`, pageW - marginR, y + 11.5, { align: 'right' });

        y += 16;
        doc.setDrawColor(...COLORS.navy);
        doc.setLineWidth(0.7);
        doc.line(marginL, y, pageW - marginR, y);
        y += 4;

        let totInv = 0, totBilled = 0, totPaid = 0, totOut = 0;
        const bodyRows = list.map((r, idx) => {
            const inv = Number(r.totalInvoices) || 0;
            const billed = round2(r.lifetimeTotalBilled);
            const paid = round2(r.lifetimeTotalPaid);
            const out = round2(r.lifetimeOutstandingBalance);
            totInv += inv;
            totBilled = round2(totBilled + billed);
            totPaid = round2(totPaid + paid);
            totOut = round2(totOut + out);
            return [
                String(idx + 1),
                r.name || '',
                r.phone || '—',
                r.address || '—',
                r.gst || '—',
                String(inv),
                formatPdfMoney(billed),
                formatPdfMoney(paid),
                formatPdfMoney(out),
                r.status || 'Active'
            ];
        });

        bodyRows.push([
            '',
            `TOTAL (${list.length} Customers)`,
            '',
            '',
            '',
            String(totInv),
            formatPdfMoney(totBilled),
            formatPdfMoney(totPaid),
            formatPdfMoney(totOut),
            ''
        ]);

        doc.autoTable({
            startY: y,
            margin: { left: marginL, right: marginR, bottom: 18 },
            head: [['#', 'Customer Name', 'Phone', 'Billing Address', 'GSTIN', 'Invoices', 'Total Billed', 'Total Paid', 'Outstanding', 'Status']],
            body: bodyRows,
            showHead: 'everyPage',
            rowPageBreak: 'avoid',
            theme: 'grid',
            headStyles: { fillColor: COLORS.navy, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8, cellPadding: 2.2 },
            styles: { fontSize: 7.8, cellPadding: 2, textColor: COLORS.text, lineColor: COLORS.border, lineWidth: 0.2, overflow: 'linebreak' },
            alternateRowStyles: { fillColor: COLORS.slateBg },
            columnStyles: {
                0: { cellWidth: 10, halign: 'center' },
                1: { cellWidth: 42 },
                2: { cellWidth: 26 },
                3: { cellWidth: 56 },
                4: { cellWidth: 30 },
                5: { cellWidth: 16, halign: 'right' },
                6: { cellWidth: 26, halign: 'right' },
                7: { cellWidth: 24, halign: 'right', textColor: COLORS.emerald },
                8: { cellWidth: 26, halign: 'right', fontStyle: 'bold', textColor: COLORS.rose },
                9: { cellWidth: 18, halign: 'center' }
            },
            didParseCell(data) {
                if (data.row.index === bodyRows.length - 1) {
                    data.cell.styles.fillColor = COLORS.softBlue;
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.textColor = COLORS.navy;
                }
            }
        });

        stampPageFooters(doc, `Smart Friends · Customer Directory Report · ${settings.phone ? 'Ph: ' + settings.phone : ''}`);
        return doc;
    }

    function downloadDirectoryPDF(rows, storeSettings, logoBase64, filename) {
        const doc = createDirectoryPdfDoc(rows, storeSettings, logoBase64);
        const outName = filename || 'Smart_Friends_Customer_Directory.pdf';
        doc.save(outName);
        return outName;
    }

    function downloadStatementPDF(statement, storeSettings, logoBase64) {
        const doc = createStatementPdfDoc(statement, storeSettings, logoBase64);
        const filename = buildStatementFilename(statement.customer, statement.period);
        doc.save(filename);
        return filename;
    }

    /**
     * Renders printable HTML matching the ABDUL BARI.pdf blue-and-white layout.
     */
    function renderStatementPrintHtml(statement, storeSettings, logoBase64) {
        const cust = statement.customer || {};
        const period = statement.period || {};
        const sum = statement.summary || {};
        const recon = statement.reconciliation || {};
        const settings = storeSettings || {};

        const periodLabel = period.allTime
            ? 'All-Time History'
            : `${escapeHtml(period.fromDisplay || period.fromDate)} to ${escapeHtml(period.toDisplay || period.toDate)}`;

        const productsSummary = computeProductsSummary(statement);
        const productsSummaryHtml = productsSummary.length
            ? `<h3 class="sec">Products &amp; Services Purchased (${productsSummary.length})</h3>
               <table class="items-table" style="margin-bottom:16px">
                <thead>
                    <tr>
                        <th style="width:32px">#</th>
                        <th>Product / Service &amp; Details</th>
                        <th class="num">Total Qty</th>
                        <th class="num">Rate(s)</th>
                        <th>Invoices</th>
                        <th class="num">Total Amount</th>
                    </tr>
                </thead>
                <tbody>
                    ${productsSummary.map((pr, idx) => `
                        <tr>
                            <td class="center">${idx + 1}</td>
                            <td>
                                <strong>${escapeHtml(pr.name)}</strong>
                                ${pr.description ? `<div class="sub">${escapeHtml(pr.description)}</div>` : ''}
                                ${pr.hsn ? `<div class="sub">HSN: ${escapeHtml(pr.hsn)}</div>` : ''}
                            </td>
                            <td class="num">${escapeHtml(pr.totalQty)} ${escapeHtml(pr.unit)}</td>
                            <td class="num">${(pr.rates && pr.rates.length) ? pr.rates.map(r => formatHtmlMoney(r)).join(', ') : '—'}</td>
                            <td>${escapeHtml((pr.invoices || []).join(', '))}</td>
                            <td class="num"><strong>${formatHtmlMoney(pr.totalAmount)}</strong></td>
                        </tr>`).join('')}
                </tbody>
               </table>`
            : '';

        const billsHtml = (statement.bills || []).length
            ? statement.bills.map(bill => {
                const rows = (bill.items && bill.items.length)
                    ? bill.items.map((it, idx) => `
                        <tr>
                            <td class="center">${idx + 1}</td>
                            <td>
                                <strong>${escapeHtml(it.name)}</strong>
                                ${it.description ? `<div class="sub">${escapeHtml(it.description)}</div>` : ''}
                                ${it.hsn ? `<div class="sub">HSN: ${escapeHtml(it.hsn)}</div>` : ''}
                            </td>
                            <td class="num">${escapeHtml(it.qty)} ${escapeHtml(it.unit)}</td>
                            <td class="num">${formatHtmlMoney(it.rate)}</td>
                            <td class="center">${it.discountPercent > 0 ? `Disc ${it.discountPercent}%` : ''}${it.gstRate > 0 ? ` GST ${it.gstRate}%` : ''}${(!it.discountPercent && !it.gstRate) ? '—' : ''}</td>
                            <td class="num"><strong>${formatHtmlMoney(it.amount)}</strong></td>
                        </tr>`).join('')
                    : `<tr><td class="center">1</td><td>Itemized details not recorded on invoice</td><td class="num">1 Job</td><td class="num">${formatHtmlMoney(bill.total)}</td><td class="center">—</td><td class="num"><strong>${formatHtmlMoney(bill.total)}</strong></td></tr>`;

                return `
                <div class="bill-block">
                    <div class="bill-head">
                        <div><strong>Invoice:</strong> <span class="inv-no">${escapeHtml(bill.inv)}</span> (${escapeHtml(bill.type || 'Normal')})</div>
                        <div><strong>Date:</strong> ${escapeHtml(bill.dateDisplay || bill.date)}</div>
                    </div>
                    <table class="items-table">
                        <thead>
                            <tr>
                                <th style="width:32px">#</th>
                                <th>Description</th>
                                <th class="num" style="width:14%">Qty</th>
                                <th class="num" style="width:14%">Rate</th>
                                <th style="width:14%">Disc / GST</th>
                                <th class="num" style="width:16%">Amount</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                    <div class="bill-foot">
                        Total: ${formatHtmlMoney(bill.total)} &nbsp;|&nbsp;
                        Current Paid: <span class="green">${formatHtmlMoney(bill.paid)}</span> &nbsp;|&nbsp;
                        Due: <span class="${bill.due > 0 ? 'red' : 'green'}">${formatHtmlMoney(bill.due)}</span>
                    </div>
                </div>`;
            }).join('')
            : '<p class="empty">No invoices recorded within the selected period.</p>';

        const paymentsHtml = (statement.payments || []).length
            ? `<table class="items-table">
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>Method</th>
                        <th>Notes / Reference</th>
                        <th class="num">Amount</th>
                        <th class="num">Running Balance</th>
                    </tr>
                </thead>
                <tbody>
                    ${statement.payments.map(p => `
                        <tr>
                            <td>${escapeHtml(p.dateDisplay || p.date)}</td>
                            <td>${escapeHtml(p.method)}</td>
                            <td>${escapeHtml(p.notes || '—')}</td>
                            <td class="num green"><strong>${formatHtmlMoney(p.amount)}</strong></td>
                            <td class="num">${p.runningBalance !== null && p.runningBalance !== undefined ? formatHtmlMoney(p.runningBalance) : '—'}</td>
                        </tr>
                    `).join('')}
                </tbody>
               </table>`
            : '<p class="empty">No separate dated Payment ledger entries within this period.</p>';

        const directHtml = (statement.directBillPayments || []).length || (statement.undatedPayments || []).length
            ? `<h3 class="sub-sec">Direct Invoice Payments & Undated Adjustments</h3>
               <table class="items-table">
                <thead><tr><th>Attributed Date</th><th>Reference</th><th>Details</th><th class="num">Amount</th></tr></thead>
                <tbody>
                    ${(statement.directBillPayments || []).map(d => `<tr><td>${escapeHtml(d.billDateDisplay || d.billDate || 'Undated')}</td><td>${escapeHtml(d.inv)}</td><td>Direct invoice payment (POS / Mark-as-Paid)</td><td class="num"><strong>${formatHtmlMoney(d.amount)}</strong></td></tr>`).join('')}
                    ${(statement.undatedPayments || []).map(p => `<tr><td>Undated</td><td>${escapeHtml(p.method)}</td><td>${escapeHtml(p.notes || 'Legacy payment without date')}</td><td class="num"><strong>${formatHtmlMoney(p.amount)}</strong></td></tr>`).join('')}
                </tbody>
               </table>`
            : '';

        return `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8" />
    <title>Customer Statement - ${escapeHtml(cust.name)}</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 24px; color: #1e293b; font-size: 13px; }
        .container { max-width: 820px; margin: auto; }
        .header { border-bottom: 3px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
        .title { color: #1e3a8a; font-size: 20px; font-weight: 800; margin: 0 0 6px; }
        .cust-box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; margin-bottom: 16px; }
        .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 10px; }
        .sum-card { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; text-align: center; }
        .sum-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: .05em; }
        .sum-val { font-size: 16px; font-weight: 700; color: #1e3a8a; margin-top: 4px; }
        .lifetime-bar { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px; padding: 8px 12px; font-size: 12px; display: flex; justify-content: space-between; margin-bottom: 16px; }
        .warn-box { background: #fffbeb; border: 1px solid #f59e0b; color: #92400e; border-radius: 6px; padding: 8px 12px; font-size: 11.5px; margin-bottom: 16px; }
        h3.sec { color: #1e3a8a; border-bottom: 2px solid #3b82f6; padding-bottom: 4px; margin: 18px 0 10px; }
        h3.sub-sec { color: #1e3a8a; margin: 14px 0 8px; font-size: 13px; }
        .bill-block { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 16px; page-break-inside: avoid; }
        .bill-head { display: flex; justify-content: space-between; border-bottom: 2px solid #3b82f6; padding-bottom: 6px; margin-bottom: 8px; }
        .inv-no { color: #1e3a8a; font-family: monospace; font-weight: 700; }
        .items-table { width: 100%; border-collapse: collapse; font-size: 12px; }
        .items-table th { background: #1e3a8a; color: #fff; text-align: left; padding: 6px 8px; border: 1px solid #cbd5e1; }
        .items-table td { padding: 6px 8px; border: 1px solid #cbd5e1; vertical-align: top; }
        .items-table th.num, .items-table td.num { text-align: right; }
        .items-table th.center, .items-table td.center { text-align: center; }
        .sub { font-size: 11px; color: #64748b; }
        .bill-foot { text-align: right; margin-top: 8px; font-weight: 700; font-size: 12.5px; }
        .green { color: #059669; }
        .red { color: #dc2626; }
        .empty { color: #64748b; font-style: italic; }
        .recon-box { background: #eff6ff; border: 1.5px solid #1e3a8a; border-radius: 8px; padding: 12px 14px; margin-top: 18px; display: flex; justify-content: space-between; align-items: center; }
        @media print { body { margin: 0; } .container { max-width: 100%; } }
    </style>
</head>
<body>
<div class="container">
    <div class="header">
        <div>
            ${logoBase64 ? `<img src="${logoBase64}" style="max-width:290px;height:auto;display:block;margin-bottom:6px" alt="Smart Friends">` : `<div class="title">${escapeHtml(settings.name || 'SMART FRIENDS')}</div>`}
            ${settings.address ? `<div style="font-size:11px;color:#64748b">${escapeHtml(settings.address).replace(/\n/g, '<br>')}</div>` : ''}
            <div style="font-size:11px;color:#3b82f6;font-weight:600;margin-top:4px">Customer Statement &amp; Statement of Accounts</div>
        </div>
        <div style="text-align:right">
            <div class="title">CUSTOMER STATEMENT</div>
            <div><strong>Period:</strong> ${periodLabel}</div>
            <div style="font-size:11px;color:#64748b">Generated: ${escapeHtml(period.generatedAt || '')}</div>
        </div>
    </div>

    <div class="cust-box">
        <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <strong style="color:#1e3a8a;font-size:14px">${escapeHtml(cust.name)}</strong>
            ${cust.id ? `<span style="font-family:monospace;font-size:11px;color:#64748b">ID: ${escapeHtml(cust.id)}</span>` : ''}
        </div>
        <div style="font-size:12px">Phone: ${escapeHtml(cust.phone || '—')} &nbsp;|&nbsp; Email: ${escapeHtml(cust.email || '—')} &nbsp;|&nbsp; GSTIN: ${escapeHtml(cust.gst || '—')}</div>
        <div style="font-size:12px;color:#64748b;margin-top:3px">Billing Address: ${escapeHtml(cust.address || '—')}</div>
    </div>

    <div class="summary-grid">
        <div class="sum-card"><div class="sum-label">Opening Balance</div><div class="sum-val">${formatHtmlMoney(sum.openingBalance)}</div></div>
        <div class="sum-card"><div class="sum-label">Period Billed</div><div class="sum-val">${formatHtmlMoney(sum.periodBilled)}</div></div>
        <div class="sum-card"><div class="sum-label">Period Payments</div><div class="sum-val green">${formatHtmlMoney(sum.periodTotalPayments)}</div></div>
        <div class="sum-card"><div class="sum-label">Closing Balance</div><div class="sum-val ${sum.closingOutstandingBalance > 0.01 ? 'red' : 'green'}">${formatHtmlMoney(sum.closingOutstandingBalance)}</div></div>
    </div>

    <div class="lifetime-bar">
        <strong>Lifetime Summary</strong>
        <span>Invoices: ${sum.totalInvoicesLifetime || 0} &nbsp;|&nbsp; Billed: ${formatHtmlMoney(sum.lifetimeTotalBilled)} &nbsp;|&nbsp; Paid: ${formatHtmlMoney(sum.lifetimeTotalPaid)} &nbsp;|&nbsp; Outstanding: <strong class="${sum.lifetimeOutstanding > 0.01 ? 'red' : 'green'}">${formatHtmlMoney(sum.lifetimeOutstanding)}</strong></span>
    </div>

    ${(recon.limitations && recon.limitations.length) ? `<div class="warn-box"><strong>Accounting Note:</strong> ${escapeHtml(recon.limitations.join(' '))}</div>` : ''}

    ${productsSummaryHtml}

    <h3 class="sec">Purchase Details</h3>
    ${billsHtml}

    <h3 class="sec">Payment History</h3>
    ${paymentsHtml}
    ${directHtml}

    <div class="recon-box">
        <div>
            <strong style="color:#1e3a8a">Reconciliation:</strong>
            Opening (${formatHtmlMoney(sum.openingBalance)}) + Billed (${formatHtmlMoney(sum.periodBilled)}) − Payments (${formatHtmlMoney(sum.periodTotalPayments)})
        </div>
        <div style="font-size:16px;font-weight:800" class="${sum.closingOutstandingBalance > 0.01 ? 'red' : 'green'}">
            Closing Balance: ${formatHtmlMoney(sum.closingOutstandingBalance)}
        </div>
    </div>
</div>
</body>
</html>`;
    }

    const api = {
        COLORS,
        formatInrNumber,
        formatPdfMoney,
        formatHtmlMoney,
        sanitizeFilenamePart,
        buildStatementFilename,
        buildBulkZipFilename,
        computeProductsSummary,
        createStatementPdfDoc,
        createCombinedStatementsPdfDoc,
        downloadStatementPDF,
        downloadCombinedStatementsPDF,
        createDirectoryPdfDoc,
        downloadDirectoryPDF,
        renderStatementPrintHtml
    };

    global.SFStatementPDF = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : global);
