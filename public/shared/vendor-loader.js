/* ============================================================
   SFVendorLoader — Promise-based lazy/resilient CDN loader
   Ensures heavy vendor scripts (jsPDF, jspdf-autotable, JSZip,
   ExcelJS) are loaded cleanly in dependency order without
   duplicate downloads, with retry recovery on failure.
   ============================================================ */
(function (global) {
    'use strict';

    const URLS = {
        jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        autotable: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
        jszip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
        exceljs: 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'
    };

    const inFlight = new Map();

    function notify(msg, icon) {
        try {
            if (global.SFAppContext && typeof global.SFAppContext.toast === 'function') {
                global.SFAppContext.toast(msg, icon || 'loader');
            }
        } catch (e) {}
    }

    function hasJsPdf() {
        return Boolean(global.jspdf && typeof global.jspdf.jsPDF === 'function');
    }

    function hasAutoTable() {
        return Boolean(hasJsPdf() && global.jspdf.jsPDF.API && typeof global.jspdf.jsPDF.API.autoTable === 'function');
    }

    function hasJsZip() {
        return typeof global.JSZip === 'function';
    }

    function hasExcelJs() {
        return Boolean(global.ExcelJS && typeof global.ExcelJS.Workbook === 'function');
    }

    /**
     * Loads a script URL at most once at a time; clears failed state so retries work.
     */
    function loadScriptOnce(key, url) {
        if (inFlight.has(key)) return inFlight.get(key);

        const existing = document.querySelector(`script[data-sf-vendor="${key}"], script[src="${url}"]`);
        if (existing && existing.dataset && existing.dataset.sfLoaded === '1') {
            return Promise.resolve();
        }

        const promise = new Promise((resolve, reject) => {
            // If an existing static/deferred <script> tag is already in the DOM, wait for it
            // rather than injecting a duplicate tag.
            if (existing && !existing.dataset.sfFailed) {
                const onLoad = () => {
                    if (existing.dataset) existing.dataset.sfLoaded = '1';
                    cleanup();
                    resolve();
                };
                const onError = () => {
                    if (existing.dataset) existing.dataset.sfFailed = '1';
                    inFlight.delete(key);
                    cleanup();
                    reject(new Error(`Failed to load ${key}. Check your internet connection and retry.`));
                };
                const cleanup = () => {
                    existing.removeEventListener('load', onLoad);
                    existing.removeEventListener('error', onError);
                };
                // Edge case: script already finished executing before listener attached
                if ((key === 'jspdf' && hasJsPdf()) ||
                    (key === 'autotable' && hasAutoTable()) ||
                    (key === 'jszip' && hasJsZip()) ||
                    (key === 'exceljs' && hasExcelJs())) {
                    if (existing.dataset) existing.dataset.sfLoaded = '1';
                    resolve();
                    return;
                }
                existing.addEventListener('load', onLoad, { once: true });
                existing.addEventListener('error', onError, { once: true });
                return;
            }

            if (existing && existing.dataset && existing.dataset.sfFailed) {
                try { existing.remove(); } catch (e) {}
            }

            const script = document.createElement('script');
            script.src = url;
            script.async = true;
            script.dataset.sfVendor = key;
            script.onload = () => {
                script.dataset.sfLoaded = '1';
                resolve();
            };
            script.onerror = () => {
                script.dataset.sfFailed = '1';
                inFlight.delete(key);
                try { script.remove(); } catch (e) {}
                reject(new Error(`Failed to load ${key}. Check your internet connection and retry.`));
            };
            document.head.appendChild(script);
        });

        inFlight.set(key, promise);
        return promise;
    }

    async function ensurePdfLibs(opts = {}) {
        if (hasAutoTable()) return global.jspdf;
        if (!opts.silent) notify('Loading PDF engine...', 'file-text');

        if (!hasJsPdf()) {
            await loadScriptOnce('jspdf', URLS.jspdf);
            if (!hasJsPdf()) {
                inFlight.delete('jspdf');
                throw new Error('jsPDF did not initialize properly. Please try again.');
            }
        }
        if (!hasAutoTable()) {
            await loadScriptOnce('autotable', URLS.autotable);
            if (!hasAutoTable()) {
                inFlight.delete('autotable');
                throw new Error('jsPDF AutoTable plugin failed to initialize. Please try again.');
            }
        }
        return global.jspdf;
    }

    async function ensureJsZip(opts = {}) {
        if (hasJsZip()) return global.JSZip;
        if (!opts.silent) notify('Loading ZIP archive engine...', 'archive');
        await loadScriptOnce('jszip', URLS.jszip);
        if (!hasJsZip()) {
            inFlight.delete('jszip');
            throw new Error('JSZip did not initialize properly. Please try again.');
        }
        return global.JSZip;
    }

    async function ensureExcelJS(opts = {}) {
        if (hasExcelJs()) return global.ExcelJS;
        if (!opts.silent) notify('Loading Excel export engine...', 'file-spreadsheet');
        await loadScriptOnce('exceljs', URLS.exceljs);
        if (!hasExcelJs()) {
            inFlight.delete('exceljs');
            throw new Error('ExcelJS did not initialize properly. Please try again.');
        }
        return global.ExcelJS;
    }

    global.SFVendorLoader = {
        ensurePdfLibs,
        ensureJsZip,
        ensureExcelJS
    };
})(typeof window !== 'undefined' ? window : global);
