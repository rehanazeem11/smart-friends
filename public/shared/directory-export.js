/* ============================================================
   SFDirectoryExport — Customer Directory CSV & Excel (.xlsx)
   Includes formula-injection sanitization, text preservation for
   phone/GSTIN, currency formatting, frozen header, auto-filter,
   and total summary row.
   Works in Browser (<script>) and Node (CommonJS) for testing.
   ============================================================ */
(function (global) {
    'use strict';

    const HEADERS = [
        'Serial Number',
        'Customer ID',
        'Customer Name',
        'Phone Number',
        'Email Address',
        'Billing Address',
        'GST Number',
        'Total Invoices',
        'Lifetime Total Billed',
        'Lifetime Total Paid',
        'Lifetime Outstanding Balance',
        'Last Purchase Date',
        'Last Recorded Payment Date',
        'Customer Status'
    ];

    function round2(val) {
        const n = Number(val);
        return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
    }

    /**
     * Prevents CSV and Excel formula injection (=, +, -, @, tab, CR).
     */
    function sanitizeSpreadsheetCell(val) {
        if (val === null || val === undefined) return '';
        const s = String(val);
        if (!s) return '';
        if (/^[=+\-@\t\r]/.test(s)) {
            return "'" + s;
        }
        return s;
    }

    function escapeCsvCell(val) {
        if (typeof val === 'number') {
            return Number.isFinite(val) ? String(val) : '0';
        }
        const safe = sanitizeSpreadsheetCell(val);
        if (/[",\r\n]/.test(safe)) {
            return '"' + safe.replace(/"/g, '""') + '"';
        }
        return safe;
    }

    function computeTotals(rows) {
        return (rows || []).reduce(
            (acc, r) => {
                acc.totalInvoices += Number(r.totalInvoices) || 0;
                acc.lifetimeTotalBilled = round2(acc.lifetimeTotalBilled + (Number(r.lifetimeTotalBilled) || 0));
                acc.lifetimeTotalPaid = round2(acc.lifetimeTotalPaid + (Number(r.lifetimeTotalPaid) || 0));
                acc.lifetimeOutstandingBalance = round2(acc.lifetimeOutstandingBalance + (Number(r.lifetimeOutstandingBalance) || 0));
                return acc;
            },
            { totalInvoices: 0, lifetimeTotalBilled: 0, lifetimeTotalPaid: 0, lifetimeOutstandingBalance: 0 }
        );
    }

    function buildDirectoryCsvString(rows) {
        const safeRows = Array.isArray(rows) ? rows : [];
        const lines = [HEADERS.map(escapeCsvCell).join(',')];

        safeRows.forEach((r, idx) => {
            lines.push([
                idx + 1,
                escapeCsvCell(r.customerId || ''),
                escapeCsvCell(r.name || ''),
                escapeCsvCell(r.phone || ''),
                escapeCsvCell(r.email || ''),
                escapeCsvCell(r.address || ''),
                escapeCsvCell(r.gst || ''),
                Number(r.totalInvoices) || 0,
                round2(r.lifetimeTotalBilled).toFixed(2),
                round2(r.lifetimeTotalPaid).toFixed(2),
                round2(r.lifetimeOutstandingBalance).toFixed(2),
                escapeCsvCell(r.lastPurchaseDate || ''),
                escapeCsvCell(r.lastRecordedPaymentDate || ''),
                escapeCsvCell(r.status || 'Active')
            ].join(','));
        });

        const totals = computeTotals(safeRows);
        lines.push([
            '',
            '',
            'TOTAL',
            '',
            '',
            '',
            '',
            totals.totalInvoices,
            totals.lifetimeTotalBilled.toFixed(2),
            totals.lifetimeTotalPaid.toFixed(2),
            totals.lifetimeOutstandingBalance.toFixed(2),
            '',
            '',
            ''
        ].join(','));

        return '\uFEFF' + lines.join('\r\n') + '\r\n';
    }

    function downloadDirectoryCsv(rows, filename) {
        const csv = buildDirectoryCsvString(rows);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename || 'Smart_Friends_Customer_Directory.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    async function buildDirectoryWorkbookBuffer(rows, ExcelJSLib) {
        const ExcelJS = ExcelJSLib || global.ExcelJS;
        if (!ExcelJS || !ExcelJS.Workbook) {
            throw new Error('ExcelJS library is not loaded.');
        }

        const safeRows = Array.isArray(rows) ? rows : [];
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'Smart Friends';
        workbook.created = new Date();

        const sheet = workbook.addWorksheet('Customer Directory', {
            views: [{ state: 'frozen', ySplit: 1 }]
        });

        sheet.columns = [
            { header: HEADERS[0], key: 'sno', width: 14 },
            { header: HEADERS[1], key: 'customerId', width: 26 },
            { header: HEADERS[2], key: 'name', width: 28 },
            { header: HEADERS[3], key: 'phone', width: 18 },
            { header: HEADERS[4], key: 'email', width: 26 },
            { header: HEADERS[5], key: 'address', width: 34 },
            { header: HEADERS[6], key: 'gst', width: 20 },
            { header: HEADERS[7], key: 'totalInvoices', width: 15 },
            { header: HEADERS[8], key: 'lifetimeTotalBilled', width: 22 },
            { header: HEADERS[9], key: 'lifetimeTotalPaid', width: 20 },
            { header: HEADERS[10], key: 'lifetimeOutstandingBalance', width: 26 },
            { header: HEADERS[11], key: 'lastPurchaseDate', width: 18 },
            { header: HEADERS[12], key: 'lastRecordedPaymentDate', width: 24 },
            { header: HEADERS[13], key: 'status', width: 16 }
        ];

        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        headerRow.height = 24;

        sheet.autoFilter = {
            from: { row: 1, column: 1 },
            to: { row: 1, column: HEADERS.length }
        };

        safeRows.forEach((r, idx) => {
            const row = sheet.addRow({
                sno: idx + 1,
                customerId: sanitizeSpreadsheetCell(r.customerId || ''),
                name: sanitizeSpreadsheetCell(r.name || ''),
                phone: sanitizeSpreadsheetCell(r.phone || ''),
                email: sanitizeSpreadsheetCell(r.email || ''),
                address: sanitizeSpreadsheetCell(r.address || ''),
                gst: sanitizeSpreadsheetCell(r.gst || ''),
                totalInvoices: Number(r.totalInvoices) || 0,
                lifetimeTotalBilled: round2(r.lifetimeTotalBilled),
                lifetimeTotalPaid: round2(r.lifetimeTotalPaid),
                lifetimeOutstandingBalance: round2(r.lifetimeOutstandingBalance),
                lastPurchaseDate: sanitizeSpreadsheetCell(r.lastPurchaseDate || ''),
                lastRecordedPaymentDate: sanitizeSpreadsheetCell(r.lastRecordedPaymentDate || ''),
                status: sanitizeSpreadsheetCell(r.status || 'Active')
            });

            // Preserve Phone & GSTIN strictly as text
            row.getCell('phone').numFmt = '@';
            row.getCell('gst').numFmt = '@';
            row.getCell('customerId').numFmt = '@';

            row.getCell('sno').alignment = { horizontal: 'center' };
            row.getCell('totalInvoices').numFmt = '#,##0';
            row.getCell('lifetimeTotalBilled').numFmt = '"₹"#,##0.00';
            row.getCell('lifetimeTotalPaid').numFmt = '"₹"#,##0.00';
            row.getCell('lifetimeOutstandingBalance').numFmt = '"₹"#,##0.00';
        });

        const totals = computeTotals(safeRows);
        const totalRow = sheet.addRow({
            sno: '',
            customerId: '',
            name: 'TOTAL (' + safeRows.length + ' Customers)',
            phone: '',
            email: '',
            address: '',
            gst: '',
            totalInvoices: totals.totalInvoices,
            lifetimeTotalBilled: totals.lifetimeTotalBilled,
            lifetimeTotalPaid: totals.lifetimeTotalPaid,
            lifetimeOutstandingBalance: totals.lifetimeOutstandingBalance,
            lastPurchaseDate: '',
            lastRecordedPaymentDate: '',
            status: ''
        });
        totalRow.font = { bold: true, size: 11 };
        totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
        totalRow.getCell('totalInvoices').numFmt = '#,##0';
        totalRow.getCell('lifetimeTotalBilled').numFmt = '"₹"#,##0.00';
        totalRow.getCell('lifetimeTotalPaid').numFmt = '"₹"#,##0.00';
        totalRow.getCell('lifetimeOutstandingBalance').numFmt = '"₹"#,##0.00';

        return workbook.xlsx.writeBuffer();
    }

    async function downloadDirectoryExcel(rows, filename) {
        const buffer = await buildDirectoryWorkbookBuffer(rows);
        const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename || 'Smart_Friends_Customer_Directory.xlsx';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    const api = {
        HEADERS,
        sanitizeSpreadsheetCell,
        escapeCsvCell,
        computeTotals,
        buildDirectoryCsvString,
        downloadDirectoryCsv,
        buildDirectoryWorkbookBuffer,
        downloadDirectoryExcel
    };

    global.SFDirectoryExport = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : global);
