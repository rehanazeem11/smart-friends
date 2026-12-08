    let LOGO_BASE64 = (function(){ try { return localStorage.getItem('fp_logo_base64') || ''; } catch(e) { return ''; } })();
    let _logoFetchPromise = null;
    async function ensureLogoBase64() {
        if (LOGO_BASE64) return LOGO_BASE64;
        if (_logoFetchPromise) return _logoFetchPromise;
        _logoFetchPromise = (async () => {
            try {
                const res = await fetch('/sf-logo.png');
                if (!res.ok) return '';
                const blob = await res.blob();
                const dataUrl = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || ''));
                    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
                    reader.readAsDataURL(blob);
                });
                if (dataUrl) {
                    LOGO_BASE64 = dataUrl;
                    try { localStorage.setItem('fp_logo_base64', dataUrl); } catch(e) {}
                }
                return LOGO_BASE64;
            } catch (e) {
                return '';
            } finally {
                _logoFetchPromise = null;
            }
        })();
        return _logoFetchPromise;
    }
/* ============================================================ // END LOGO_BASE64 */

    /* ============================================================
       UTILITY
    ============================================================ */
    function toggleSidebar() {
        var sb = document.querySelector('.sidebar');
        if (sb) sb.classList.toggle('collapsed');
    }

    // Web mode = the website (fewer pages, same code) — set on <body> before
    // this script runs (see the inline detector at the top of <body> in
    // friends_printing_mobile_new_1.html). Desktop app: always false.
    function isWebMode() {
        return document.body.classList.contains('web-mode');
    }

    function escapeHtml(val) {
        return String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeJsAttr(val) {
        return escapeHtml(
            String(val ?? '')
                .replace(/\\/g, '\\\\')
                .replace(/'/g, "\\'")
                .replace(/\r/g, '')
                .replace(/\n/g, ' ')
        );
    }

    function sanitizeActivityDetails(html) {
        const escaped = escapeHtml(html);
        return escaped
            .replace(/&lt;strong&gt;/gi, '<strong>')
            .replace(/&lt;\/strong&gt;/gi, '</strong>')
            .replace(/&lt;span(?:\s+class=&quot;([a-zA-Z0-9_\-\s:]+)&quot;)?(?:\s+style=&quot;([a-zA-Z0-9_\-\s:;,.#()%]+)&quot;)?&gt;/gi,
                (_, cls, st) => `<span${cls ? ` class="${cls}"` : ''}${st && !/expression|url\s*\(|javascript:/i.test(st) ? ` style="${st}"` : ''}>`
            )
            .replace(/&lt;\/span&gt;/gi, '</span>');
    }

    function toast(msg, icon='check-circle') {
        const t = document.getElementById('toast');
        t.innerHTML = `<i data-lucide="${escapeHtml(icon)}" class="w-4 h-4" style="flex-shrink:0"></i> ${escapeHtml(msg)}`;
        t.style.display = 'flex';
        t.style.opacity = '1';
        lucide.createIcons({ nodes: [t] });
        clearTimeout(t._tid);
        t._tid = setTimeout(()=>{ t.style.opacity='0'; setTimeout(()=>t.style.display='none',300); }, 2600);
    }

    function openModal(html) {
        document.getElementById('modalContent').innerHTML = html;
        document.getElementById('modalOverlay').style.display = 'flex';
        lucide.createIcons({ nodes: [document.getElementById('modalBox')] });
    }

    function closeModal(e) {
        if (e && e.target !== document.getElementById('modalOverlay')) return;
        document.getElementById('modalOverlay').style.display = 'none';
    }
    document.addEventListener('keydown', e => { if (e.key==='Escape') document.getElementById('modalOverlay').style.display='none'; });

    function showLoginError(message) {
        const banner = document.getElementById('errorBanner');
        const msg = document.getElementById('errorMsg');
        if (msg) msg.textContent = message || 'Invalid credentials';
        if (banner) banner.classList.add('show');
        const success = document.getElementById('successBanner');
        if (success) success.classList.remove('show');
    }

    function clearLoginAlerts() {
        document.getElementById('errorBanner')?.classList.remove('show');
        document.getElementById('successBanner')?.classList.remove('show');
    }

    function setLoginBusy(isBusy) {
        const btn = document.getElementById('loginBtn');
        const spinner = document.getElementById('loginSpinner');
        if (btn) btn.disabled = isBusy;
        if (spinner) spinner.style.display = isBusy ? 'inline-block' : 'none';
    }

    function showForgotPassword() {
        document.getElementById('fpOverlay')?.classList.add('show');
    }

    function closeFP() {
        document.getElementById('fpOverlay')?.classList.remove('show');
    }

    function sendReset() {
        const email = document.getElementById('fpEmail')?.value.trim();
        if (!email) {
            toast('Enter your email address', 'alert-circle');
            return;
        }
        toast(`Password reset link sent to ${email}`);
        closeFP();
    }

    function togglePasswordVisibility() {
        const input = document.getElementById('passwordInput');
        const icon = document.getElementById('eyeIcon');
        if (!input || !icon) return;
        input.type = input.type === 'password' ? 'text' : 'password';
        if (input.type === 'text') {
            icon.innerHTML = '<path d="M17.94 17.94A10.06 10.06 0 0 1 12 19c-5 0-9.27-3.11-11-7 1.02-2.2 2.66-4.11 4.73-5.44"/><path d="M1 1l22 22"/>';
        } else {
            icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
        }
    }

    async function loginSuccess(user) {
        clearLoginAlerts();
        CURRENT_USER = user;
        sessionExpiredHandled = false;

        await loadAppData();

        setRole(user.role, null, user);
        document.body.classList.remove('logged-out');
        document.getElementById('page-login').style.display = 'none';
        document.getElementById('appShell').style.display = 'flex';

        const activePage = localStorage.getItem('fp_active_page') || 'dashboard';
        goto(activePage);
    }

    async function handleLogin() {
        const email = document.getElementById('emailInput')?.value.trim();
        const password = document.getElementById('passwordInput')?.value || '';
        clearLoginAlerts();
        if (!email) { showLoginError('Please enter your email or user ID'); return; }
        if (!password) { showLoginError('Please enter your password'); return; }

        setLoginBusy(true);
        try {
            const user = await apiPost('/login', { email, password });
            await loginSuccess(user);
            logActivity('Login', user.name + ' logged in as ' + user.role);
        } catch (e) {
            let message = 'Invalid credentials. Please check your email and password.';
            try { const parsed = JSON.parse(e.message); if (parsed && parsed.error) message = parsed.error; } catch (_) {}
            showLoginError(message);
        } finally {
            setLoginBusy(false);
        }
    }

    async function logout() {
        logActivity('Logout', (CURRENT_USER ? CURRENT_USER.name : 'User') + ' logged out');
        try { await apiPost('/logout', {}); } catch (e) {}
        CURRENT_USER = null;
        localStorage.removeItem('fp_active_page');
        document.getElementById('appShell').style.display = 'none';
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        const loginPage = document.getElementById('page-login');
        if (loginPage) {
            loginPage.style.display = '';
            loginPage.classList.add('active');
        }
        document.body.classList.remove('role-staff');
        document.body.classList.add('role-admin', 'logged-out');
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        setMobileActive(document.querySelector('.mobile-nav-item[data-page="dashboard"]'));
        clearLoginAlerts();
        const emailInput = document.getElementById('emailInput');
        if (emailInput) { emailInput.value = ''; emailInput.focus(); }
        const passwordInput = document.getElementById('passwordInput');
        if (passwordInput) passwordInput.value = '';
    }

    // A 401 from any API call while CURRENT_USER is set means the session
    // expired or was revoked — reset straight to the login screen rather than
    // leaving the app stuck (and without treating it as a network/offline issue).
    let sessionExpiredHandled = false;
    function handleSessionExpired() {
        if (sessionExpiredHandled) return;
        sessionExpiredHandled = true;
        CURRENT_USER = null;
        document.getElementById('appShell').style.display = 'none';
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        const loginPage = document.getElementById('page-login');
        if (loginPage) {
            loginPage.style.display = '';
            loginPage.classList.add('active');
        }
        document.body.classList.remove('role-staff');
        document.body.classList.add('role-admin', 'logged-out');
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        showLoginError('Your session has expired. Please log in again.');
    }

    /* ============================================================
       NAVIGATION
    ============================================================ */
    // Pages that don't exist in web mode. goto() falls back to new-bill for
    // any of these — covering both the "default landing page" case (goto
    // called with 'dashboard') and a stale fp_active_page from before the
    // browser was ever in web mode.
    const WEB_MODE_HIDDEN_PAGES = ['dashboard', 'gst-billing', 'staff', 'expenses', 'inventory', 'reports', 'settings'];

    function attachDebouncedSearch(inputEl, handler, delayMs = 180) {
        if (!inputEl || inputEl.dataset.sfSearchBound === '1') return;
        inputEl.dataset.sfSearchBound = '1';
        let timer = null;
        const runNow = () => {
            if (timer) { clearTimeout(timer); timer = null; }
            handler();
        };
        inputEl.addEventListener('input', () => {
            if (!inputEl.value) {
                runNow();
                return;
            }
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { timer = null; handler(); }, delayMs);
        });
        inputEl.addEventListener('keydown', e => {
            if (e.key === 'Enter') runNow();
        });
    }

    const DIRTY_PAGES = new Set(['dashboard', 'bills', 'customers', 'staff', 'expenses', 'inventory', 'reports', 'activity', 'gst-billing']);
    const _iconSvgCache = new Map();

    function sfIconHtml(name, cls = 'w-4 h-4', style = '') {
        const key = `${name}|${cls}|${style}`;
        if (_iconSvgCache.has(key)) return _iconSvgCache.get(key);
        const styleAttr = style ? ` style="${style}"` : '';
        if (typeof lucide !== 'undefined' && typeof document !== 'undefined') {
            try {
                const probe = document.createElement('span');
                probe.innerHTML = `<i data-lucide="${name}" class="${cls}"${styleAttr}></i>`;
                lucide.createIcons({ nodes: [probe] });
                const rendered = probe.innerHTML;
                if (rendered && rendered.includes('<svg')) {
                    _iconSvgCache.set(key, rendered);
                    return rendered;
                }
            } catch (e) {}
        }
        return `<i data-lucide="${name}" class="${cls}"${styleAttr}></i>`;
    }

    function getActivePageId() {
        return document.querySelector('.page.active')?.id.replace('page-', '') || 'dashboard';
    }

    function markPagesDirty(...pages) {
        const targets = pages.length ? pages : ['dashboard', 'bills', 'customers', 'staff', 'expenses', 'inventory', 'reports', 'activity', 'gst-billing'];
        targets.forEach(p => DIRTY_PAGES.add(p));
    }

    function renderPageContent(pageId) {
        if (pageId === 'reports' && typeof generateReport === 'function') {
            if (typeof renderReportsFromBills === 'function') renderReportsFromBills();
            else generateReport();
        } else if (pageId === 'bills' && typeof renderBills === 'function') {
            renderBills();
        } else if (pageId === 'customers' && typeof renderCustomerGrid === 'function') {
            renderCustomerGrid();
        } else if (pageId === 'staff' && typeof renderStaffGrid === 'function') {
            renderStaffGrid();
        } else if (pageId === 'expenses' && typeof renderExpenseTable === 'function') {
            renderExpenseTable();
            if (typeof renderExpensesReport === 'function') renderExpensesReport();
        } else if (pageId === 'inventory' && typeof renderInventoryTable === 'function') {
            renderInventoryTable();
        } else if (pageId === 'gst-billing' && typeof renderGstInvoicesList === 'function') {
            renderGstInvoicesList();
        } else if (pageId === 'activity' && typeof renderActivityLog === 'function') {
            renderActivityLog();
        } else if (pageId === 'dashboard') {
            if (typeof renderDashboardRecentBills === 'function') renderDashboardRecentBills();
            if (typeof updateDashboardStats === 'function') updateDashboardStats();
            if (typeof renderDashboardLowStock === 'function') renderDashboardLowStock();
        }
        DIRTY_PAGES.delete(pageId);
    }

    function renderIfPageActive(pageId) {
        if (getActivePageId() === pageId) {
            renderPageContent(pageId);
        } else {
            DIRTY_PAGES.add(pageId);
        }
    }

    function goto(pageId) {
        if (isWebMode() && WEB_MODE_HIDDEN_PAGES.includes(pageId)) {
            pageId = 'new-bill';
        }
        localStorage.setItem('fp_active_page', pageId);
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        const page = document.getElementById('page-' + pageId);
        if (page) page.classList.add('active');
        const nav = document.querySelector(`.nav-item[data-page="${pageId}"]`);
        if (nav) nav.classList.add('active');

        if (pageId === 'new-bill') {
            const billDateEl = document.getElementById('billDate');
            if (billDateEl && !billDateEl.value) billDateEl.value = localDateStr(new Date());
            if (DIRTY_PAGES.has('new-bill-suggestions')) {
                if (typeof updateCustomerSuggestions === 'function') updateCustomerSuggestions();
                DIRTY_PAGES.delete('new-bill-suggestions');
            }
        } else if (pageId === 'gst-billing' && DIRTY_PAGES.has('new-bill-suggestions')) {
            if (typeof updateCustomerSuggestions === 'function') updateCustomerSuggestions();
            DIRTY_PAGES.delete('new-bill-suggestions');
        }

        document.querySelectorAll('.mobile-nav-item').forEach(mn => mn.classList.remove('active'));
        const mNav = document.querySelector(`.mobile-nav-item[data-page="${pageId}"]`);
        if (mNav) {
            mNav.classList.add('active');
        } else {
            const moreBtn = document.querySelector('.mobile-nav-item:last-child');
            if (moreBtn) moreBtn.classList.add('active');
        }

        if (DIRTY_PAGES.has(pageId)) {
            renderPageContent(pageId);
        }

        window.scrollTo(0,0);
    }
    window.goto = goto;
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => goto(item.dataset.page));
    });

    /* ============================================================
       ROLE SWITCHER
    ============================================================ */
    function setRole(role, evt, staffData) {
        document.body.classList.remove('role-admin','role-staff');
        document.body.classList.add('role-' + role);
        document.querySelectorAll('.role-switcher button').forEach(b => b.classList.toggle('active', b.dataset.role === role));
        if (evt && evt.target) {
            const clicked = evt.target.closest('button');
            if (clicked) clicked.classList.add('active');
        }
        const mobileAvatar = document.getElementById('mobileUserAvatar');
        const mobileName = document.getElementById('mobileUserName');
        const mobileRole = document.getElementById('mobileUserRole');
        if (role === 'staff') {
            const staffName = (staffData && staffData.name) ? staffData.name : 'Staff';
            const staffInitial = staffName.charAt(0).toUpperCase();
            const firstName = staffName.split(' ')[0];
            document.getElementById('userName').textContent = staffName;
            document.getElementById('userRole').textContent = 'Staff';
            document.getElementById('userAvatar').textContent = staffInitial;
            document.getElementById('greetName').textContent = firstName;
            if (mobileAvatar) mobileAvatar.textContent = staffInitial;
            if (mobileName) mobileName.textContent = staffName;
            if (mobileRole) mobileRole.textContent = 'Staff';
            const allowed = ['dashboard','new-bill','customers','bills','gst-billing'];
            const current = document.querySelector('.page.active')?.id.replace('page-','');
            if (!allowed.includes(current)) goto('dashboard');
            document.querySelectorAll('.admin-only-view').forEach(el => el.style.display='none');
            document.querySelectorAll('.staff-only-view').forEach(el => el.style.display='');
            document.querySelectorAll('.mobile-more-drawer .staff-hidden').forEach(el => { el.style.display = 'none'; });
        } else {
            const adminName = (staffData && staffData.name) ? staffData.name : 'Admin';
            const adminInitial = adminName.charAt(0).toUpperCase();
            const adminFirst = adminName.split(' ')[0];
            document.getElementById('userName').textContent = adminName;
            document.getElementById('userRole').textContent = 'Admin';
            document.getElementById('userAvatar').textContent = adminInitial;
            document.getElementById('greetName').textContent = adminFirst;
            if (mobileAvatar) mobileAvatar.textContent = adminInitial;
            if (mobileName) mobileName.textContent = adminName;
            if (mobileRole) mobileRole.textContent = 'Admin';
            document.querySelectorAll('.admin-only-view').forEach(el => el.style.display='');
            document.querySelectorAll('.staff-only-view').forEach(el => el.style.display='none');
            document.querySelectorAll('.mobile-more-drawer .staff-hidden').forEach(el => { el.style.display = ''; });
        }
    }
    window.setRole = setRole;

    /* ============================================================
       LIVE CLOCK + DATE
    ============================================================ */
    function updateClock() {
        const now = new Date();
        const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
        const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
        const dateEl = document.querySelector('.topbar-date');
        const timeEl = document.querySelector('.topbar-time');
        if (dateEl) dateEl.textContent = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
        if (timeEl) {
            let h = now.getHours(), m = now.getMinutes(), s = now.getSeconds();
            const ampm = h >= 12 ? 'PM' : 'AM';
            h = h % 12 || 12;
            timeEl.textContent = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')} ${ampm}`;
        }
    }
    updateClock();
    setInterval(updateClock, 1000);

    /* ============================================================
       TAB PILLS (generic — any .tab-pills group)
    ============================================================ */
    document.querySelectorAll('.tab-pills').forEach(group => {
        group.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => {
                group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
    });

    /* ============================================================
       JOB TYPE TOGGLE (new-bill page)
    ============================================================ */
    document.querySelectorAll('.job-toggle').forEach(group => {
        group.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => {
                group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
    });

    /* ============================================================
       NEW BILL — line item helpers
    ============================================================ */
    let SHORTCUT_ITEMS = {};
    function initShortcutItemsFromCache() {
        const stored = localStorage.getItem('fp_shortcut_items');
        if (stored) {
            try { SHORTCUT_ITEMS = JSON.parse(stored); } catch(e) { SHORTCUT_ITEMS = {}; }
        } else {
            SHORTCUT_ITEMS = {};
        }
    }
    initShortcutItemsFromCache();

    async function loadShortcutItems() {
        let remote = null;
        let fetchSucceeded = false;
        try {
            remote = await apiGet('/settings/shortcut_items');
            fetchSucceeded = true;
        } catch (e) {
            fetchSucceeded = false;
        }

        if (remote && typeof remote === 'object' && Object.keys(remote).length) {
            SHORTCUT_ITEMS = remote;
            localStorage.setItem('fp_shortcut_items', JSON.stringify(SHORTCUT_ITEMS));
            return;
        }

        initShortcutItemsFromCache();

        // Server had nothing yet but this browser already has presets saved
        // locally — push them up once so other devices/browsers see them too.
        if (fetchSucceeded && Object.keys(SHORTCUT_ITEMS).length) {
            syncWrite('PUT', '/settings/shortcut_items', { value: SHORTCUT_ITEMS });
        }
    }

    const COUNTER_KEYWORDS = ['lamination','cutting','flex printing','flex','foam board','shape cutting','vinyl','standee','banner'];
    const NORMAL_KEYWORDS  = ['xerox','photocopy','print','scan','binding','visiting card','letterhead'];

    function detectType(name) {
        const text = String(name || '').toLowerCase();
        const isCounter = COUNTER_KEYWORDS.some(k => text.includes(k));
        const isNormal  = NORMAL_KEYWORDS.some(k => text.includes(k));
        if (isCounter && !isNormal) return 'counter';
        if (isNormal && !isCounter) return 'normal';
        if (isCounter && isNormal) return 'mixed';
        return 'unclassified';
    }

    function getShortcutForName(value) {
        const text = value.toLowerCase();
        return Object.values(SHORTCUT_ITEMS).find(item => text.includes(item.desc.toLowerCase()) || text.includes(Object.keys(SHORTCUT_ITEMS).find(k => item === SHORTCUT_ITEMS[k]) || '')) || null;
    }

    function parseDimensionArea(text) {
        return window.SFBilling.parseDimensionArea(text);
    }

    function calculateLineItemAmount(name, qty, price, unit) {
        return window.SFBilling.calculateLineItemAmount(name, qty, price, unit);
    }

    function makeInputAutoGrow(input, padding = 24, minWidth = 60) {
        if (!input) return;
        const canvas = makeInputAutoGrow._canvas || (makeInputAutoGrow._canvas = document.createElement('canvas'));
        const ctx = canvas.getContext('2d');
        const updateWidth = () => {
            const val = input.value || '';
            const placeholder = input.placeholder || '';
            const text = val.toString().length >= placeholder.length ? val.toString() : placeholder;
            const style = getComputedStyle(input);
            ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const textWidth = ctx.measureText(text || ' ').width;
            const chrome = style.boxSizing === 'border-box'
                ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
                : 0;
            const targetWidth = Math.max(minWidth, textWidth + chrome + padding);
            input.style.width = targetWidth + 'px';
        };
        input.addEventListener('input', updateWidth);
        input.addEventListener('change', updateWidth);
        updateWidth();
    }

    function applyShortcutData(row) {
        const nameEl = row.querySelector('.li-name');
        if (!nameEl) return;
        const itemKey = Object.keys(SHORTCUT_ITEMS).find(key => nameEl.value.toLowerCase().includes(key));
        if (!itemKey) return;
        const item = SHORTCUT_ITEMS[itemKey];
        if (nameEl.value.trim().toLowerCase() === itemKey || !nameEl.value.toLowerCase().includes(item.desc.toLowerCase())) {
            nameEl.value = item.desc;
        }
        const priceEl = row.querySelector('.li-price');
        if (priceEl) {
            priceEl.value = item.price.toFixed(2);
            priceEl.dispatchEvent(new Event('input'));
        }
        const unitEl = row.querySelector('.li-unit');
        if (unitEl) {
            const area = parseDimensionArea(nameEl.value);
            if (area > 0 && (!unitEl.value.trim() || unitEl.value.toLowerCase().includes('sq'))) {
                unitEl.value = 'sqft';
            } else {
                unitEl.value = item.unit;
            }
            unitEl.dispatchEvent(new Event('input'));
        }
    }

    function applyInventoryPrice(row) {
        var nameEl = row.querySelector('.li-name');
        var priceEl = row.querySelector('.li-price');
        if (!nameEl || !priceEl || typeof INVENTORY_ITEMS === 'undefined') return;
        var text = (nameEl.value || '').toLowerCase();
        if (!text) return;
        var match = INVENTORY_ITEMS.find(function(inv) {
            var invName = (inv.name || '').toLowerCase();
            return text.includes(invName) || invName.includes(text);
        });
        if (match && match.cost > 0) {
            priceEl.value = match.cost.toFixed(2);
        }
    }

    function updateLineItemNumbers() {
        document.querySelectorAll('#lineItemsContainer .li-row').forEach((row, index) => {
            const sino = row.querySelector('.li-sino');
            if (sino) sino.textContent = String(index + 1);
        });
    }

    function recalcRow(row) {
        const name  = row.querySelector('.li-name')?.value || '';
        const qty   = parseFloat(row.querySelector('.li-qty')?.value) || 0;
        const price = parseFloat(row.querySelector('.li-price')?.value) || 0;
        const unit  = row.querySelector('.li-unit')?.value || '';
        const amtEl = row.querySelector('.li-amount');
        const amount = calculateLineItemAmount(name, qty, price, unit);
        if (amtEl) amtEl.textContent = '₹ ' + amount.toLocaleString('en-IN', {minimumFractionDigits:0, maximumFractionDigits:0});
    }

    function recalcSummary() {
        let subtotal = 0;
        document.querySelectorAll('#lineItemsContainer .li-row').forEach(row => {
            const name  = row.querySelector('.li-name')?.value || '';
            const qty   = parseFloat(row.querySelector('.li-qty')?.value) || 0;
            const price = parseFloat(row.querySelector('.li-price')?.value) || 0;
            const unit  = row.querySelector('.li-unit')?.value || '';
            subtotal += calculateLineItemAmount(name, qty, price, unit);
        });
        const discount = parseFloat(document.getElementById('discountInput')?.value) || 0;
        const gstPct   = parseFloat(document.getElementById('gstInput')?.value) || 0;
        const paidInfo = getTotalPaid();
        const paid     = paidInfo.total;
        const totals   = window.SFBilling.computeBillTotals({ subtotal, discount, gstPercent: gstPct });
        const gstAmt   = totals.gstAmount;
        const total    = totals.total;
        const balance  = total - paid;

        const fmt = v => '₹ ' + v.toLocaleString('en-IN', {minimumFractionDigits:0, maximumFractionDigits:0});
        const setId = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        setId('previewSubtotal', fmt(subtotal));
        setId('previewDiscount', '− ' + fmt(discount));
        setId('previewGst', fmt(gstAmt));
        setId('previewTotal', fmt(total));
        setId('previewPaid', fmt(paid));

        const gstLabelEl = document.getElementById('previewGstLabel');
        if (gstLabelEl) gstLabelEl.textContent = `GST (${gstPct}%)`;

        const statusEl = document.getElementById('previewStatus');
        const statusBadge = document.getElementById('previewStatusBadge');
        if (statusEl) {
            if (paid === total)      { statusEl.textContent = 'Fully Paid';    statusEl.style.color = 'var(--emerald-text)'; }
            else if (paid < total)   { statusEl.textContent = `Due ₹ ${Math.abs(balance).toLocaleString('en-IN')}`; statusEl.style.color = 'var(--rose-text)'; }
            else                     { statusEl.textContent = `Overpaid ₹ ${Math.abs(balance).toLocaleString('en-IN')}`; statusEl.style.color = 'var(--gold-strong)'; }
        }
        if (statusBadge) {
            if (paid === total)     { statusBadge.className='badge badge-paid'; statusBadge.textContent='Paid'; }
            else if (paid < total)  { statusBadge.className='badge badge-outstanding'; statusBadge.textContent='Pending'; }
            else                    { statusBadge.className='badge badge-partial'; statusBadge.textContent='Overpaid'; }
        }
        updatePaymentAllocation(total, paid, paidInfo.cash, paidInfo.online);
        detectBillType();
    }

    function detectBillType() {
        let counterCount = 0, normalCount = 0;
        document.querySelectorAll('#lineItemsContainer .li-row').forEach(row => {
            const name = row.querySelector('.li-name')?.value || '';
            const ov = row.querySelector('.li-report-override')?.value || 'auto';
            let t;
            if (ov === 'counter') t = 'counter';
            else if (ov === 'normal') t = 'normal';
            else t = detectType(name); // auto
            if (t === 'counter') counterCount++;
            else if (t === 'normal') normalCount++;
        });
        const typeEl   = document.getElementById('autoTypeBadge');
        const kwEl     = document.getElementById('detectedKeywords');
        const mixEl    = document.getElementById('mixedWarning');
        const domEl    = document.getElementById('dominantType');

        const isMixed = counterCount > 0 && normalCount > 0;
        if (mixEl) mixEl.style.display = isMixed ? '' : 'none';
        const dominant = counterCount >= normalCount ? 'counter' : 'normal';
        if (domEl) domEl.textContent = dominant === 'counter' ? 'Counter' : 'Normal';

        if (typeEl) {
            if (counterCount > 0 && normalCount === 0)      { typeEl.textContent = 'Counter Sale'; typeEl.style.color = 'var(--coral-text)'; }
            else if (normalCount > 0 && counterCount === 0) { typeEl.textContent = 'Normal Sale'; typeEl.style.color = 'var(--primary)'; }
            else if (counterCount > 0 || normalCount > 0)   { typeEl.textContent = 'Mixed Bill'; typeEl.style.color = 'var(--gold-strong)'; }
            else                                             { typeEl.textContent = 'Unclassified'; typeEl.style.color = 'var(--text-muted)'; }
        }

        let found = [];
        document.querySelectorAll('#lineItemsContainer .li-row').forEach(row => {
            const name = row.querySelector('.li-name')?.value.toLowerCase() || '';
            [...COUNTER_KEYWORDS, ...NORMAL_KEYWORDS].forEach(k => { if (name.includes(k) && !found.includes(k)) found.push(k); });
        });
        if (kwEl) kwEl.textContent = found.length ? found.map(k=>`"${k}"`).join(', ') : 'none';
    }

    function getRowAreaSqFt(w, h, unit) {
        if (!w || !h || w <= 0 || h <= 0) return 0;
        if (unit === 'ft') return w * h;
        if (unit === 'in') return (w / 12) * (h / 12);
        if (unit === 'mm') return (w / 304.8) * (h / 304.8);
        return 0;
    }

    function showRowConfigPanel(row, cat) {
        const panel = row.querySelector('.li-config-panel');
        if (!panel) return;
        if (!cat) {
            panel.innerHTML = '';
            panel.style.display = 'none';
            return;
        }
        
        panel.style.display = '';
        
        if (cat === 'paper') {
            const typesOpts = PRICING_DB.paper.types.map(t => `<option value="${t.key}">${t.label}</option>`).join('');
            panel.innerHTML = `
                <div class="grid grid-cols-2 gap-2 text-[11px] mb-2">
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Sheet Type</label>
                        <select class="select select-xs w-full li-pjc-type" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            ${typesOpts}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Print Side</label>
                        <select class="select select-xs w-full li-pjc-side" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            <option value="os">O/S — One Side</option>
                            <option value="fb">F/B — Both Sides</option>
                        </select>
                    </div>
                </div>
            `;
        } else if (cat === 'sticker') {
            const typesOpts = PRICING_DB.sticker.types.map(t => `<option value="${t.key}">${t.label}</option>`).join('');
            panel.innerHTML = `
                <div class="grid grid-cols-2 gap-2 text-[11px] mb-2">
                    <div class="col-span-2">
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Sticker Type</label>
                        <select class="select select-xs w-full li-pjc-type" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            ${typesOpts}
                        </select>
                    </div>
                </div>
            `;
        } else if (cat === 'flex') {
            const typesOpts = PRICING_DB.flex.types.map(t => `<option value="${t.key}">${t.label}</option>`).join('');
            panel.innerHTML = `
                <div class="grid grid-cols-2 gap-2 text-[11px] mb-2">
                    <div class="col-span-2">
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Flex Material</label>
                        <select class="select select-xs w-full li-pjc-type" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            ${typesOpts}
                        </select>
                    </div>
                </div>
                <div class="grid grid-cols-3 gap-2 text-[11px] mb-2">
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Width</label>
                        <input class="input tabular w-full li-pjc-w" type="number" min="0" step="0.01" value="4" style="height: 24px; font-size: 11px; padding: 0 6px; border: 1px solid var(--border); border-radius: 6px;" />
                    </div>
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Height</label>
                        <input class="input tabular w-full li-pjc-h" type="number" min="0" step="0.01" value="3" style="height: 24px; font-size: 11px; padding: 0 6px; border: 1px solid var(--border); border-radius: 6px;" />
                    </div>
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Unit</label>
                        <select class="select select-xs w-full li-pjc-unit" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            <option value="ft">Ft</option>
                            <option value="in">In</option>
                            <option value="mm">MM</option>
                        </select>
                    </div>
                </div>
            `;
        } else if (cat === 'lamination') {
            panel.innerHTML = `
                <div class="grid grid-cols-2 gap-2 text-[11px] mb-2">
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Lamination Type</label>
                        <select class="select select-xs w-full li-pjc-type" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            <option value="gloss">Gloss</option>
                            <option value="matte">Matte</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Print Side</label>
                        <select class="select select-xs w-full li-pjc-side" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            <option value="os">O/S — One Side</option>
                            <option value="fb">F/B — Both Sides</option>
                        </select>
                    </div>
                </div>
            `;
        } else if (cat === 'cutting') {
            panel.innerHTML = `
                <div class="grid grid-cols-2 gap-2 text-[11px] mb-2">
                    <div class="col-span-2">
                        <label class="block text-[10px] text-gray-500 font-semibold mb-0.5" style="color:var(--text-muted)">Cutting Type</label>
                        <select class="select select-xs w-full li-pjc-type" style="height: 24px; font-size: 11px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background:var(--surface);">
                            <option value="normal">Normal</option>
                            <option value="half">Half</option>
                            <option value="full_shape">Full Shape</option>
                        </select>
                    </div>
                </div>
            `;
        } else if (cat === 'print_only_ss') {
            panel.innerHTML = `
                <div class="text-[11px] mb-2" style="color:var(--text-muted)">
                    <strong>Print Only One Side</strong> — ₹${PRICING_DB.printOnly.ss.rate} per sheet
                </div>
            `;
        } else if (cat === 'print_only_fb') {
            panel.innerHTML = `
                <div class="text-[11px] mb-2" style="color:var(--text-muted)">
                    <strong>Print Only Front &amp; Back</strong> — ₹${PRICING_DB.printOnly.fb.rate} per sheet
                </div>
            `;
        }

        bindRowCalculatorEvents(row, cat);
    }

    function bindRowCalculatorEvents(row, cat) {
        const panel = row.querySelector('.li-config-panel');
        if (!panel) return;
        panel.querySelectorAll('select, input').forEach(el => {
            el.addEventListener('change', () => { delete row.dataset.keepPrice; updateRowPricing(row, cat); });
            el.addEventListener('input', () => { delete row.dataset.keepPrice; updateRowPricing(row, cat); });
        });
    }

    function updateRowPricing(row, cat) {
        const qty = parseFloat(row.querySelector('.li-qty')?.value) || 0;
        const nameEl = row.querySelector('.li-name');
        const priceEl = row.querySelector('.li-price');
        const unitEl = row.querySelector('.li-unit');
        
        if (!cat) return;

        const typeKey = row.querySelector('.li-pjc-type')?.value;
        const side = row.querySelector('.li-pjc-side')?.value || 'os';

        let totalCost = 0;
        let descriptionText = '';
        let unitText = 'sheet';
        let sqft = 0;

        if (cat === 'paper') {
            const typeObj = PRICING_DB.paper.types.find(t => t.key === typeKey);
            if (!typeObj) return;

            const rate = side === 'os' ? typeObj.os : typeObj.fb;
            const sideLabel = side === 'os' ? 'O/S' : 'F/B';
            descriptionText = `Sheet: ${typeObj.label} (${sideLabel})`;
            unitText = 'sheet';

            totalCost += qty * rate;

        } else if (cat === 'sticker') {
            const typeObj = PRICING_DB.sticker.types.find(t => t.key === typeKey);
            if (!typeObj) return;

            const rate = typeObj.rate;
            descriptionText = `Sticker: ${typeObj.label}`;
            unitText = 'sheet';

            totalCost += qty * rate;

        } else if (cat === 'flex') {
            const typeObj = PRICING_DB.flex.types.find(t => t.key === typeKey);
            if (!typeObj) return;

            const rate = typeObj.rate;
            const w = parseFloat(row.querySelector('.li-pjc-w')?.value) || 0;
            const h = parseFloat(row.querySelector('.li-pjc-h')?.value) || 0;
            const unit = row.querySelector('.li-pjc-unit')?.value || 'ft';

            sqft = getRowAreaSqFt(w, h, unit);

            let w_ft = w;
            let h_ft = h;
            if (unit === 'in') {
                w_ft = w / 12;
                h_ft = h / 12;
            } else if (unit === 'mm') {
                w_ft = w / 304.8;
                h_ft = h / 304.8;
            }
            const w_ft_str = Number(w_ft.toFixed(2));
            const h_ft_str = Number(h_ft.toFixed(2));

            let dimStr = `${w_ft_str}x${h_ft_str} ft`;
            if (unit !== 'ft') {
                dimStr = `${w_ft_str}x${h_ft_str} ft (${w}x${h} ${unit})`;
            }

            descriptionText = `Flex: ${typeObj.label} ${dimStr}`;
            unitText = 'sqft';

            const printCost = qty * sqft * rate;
            totalCost += printCost;

        } else if (cat === 'lamination') {
            const lam = PRICING_DB.lamination[typeKey];
            if (!lam) return;

            const perSh = side === 'os' ? lam.perSheetOS : lam.perSheetFB;
            const sideLabel = side === 'os' ? 'O/S' : 'F/B';
            descriptionText = `Lamination: ${typeKey === 'gloss' ? 'Gloss' : 'Matte'} (${sideLabel})`;
            unitText = 'sheet';

            const raw = qty * perSh;
            totalCost += Math.max(raw, lam.min);

        } else if (cat === 'cutting') {
            const cut = PRICING_DB.cutting[typeKey];
            if (!cut) return;

            descriptionText = `Cutting: ${typeKey === 'normal' ? 'Normal' : typeKey === 'half' ? 'Half' : 'Full Shape'}`;
            unitText = 'unit';

            const raw = qty * cut.perUnit;
            totalCost += Math.max(raw, cut.min);

        } else if (cat === 'print_only_ss') {
            descriptionText = 'Print Only One Side';
            unitText = 'sheet';
            totalCost += qty * PRICING_DB.printOnly.ss.rate;

        } else if (cat === 'print_only_fb') {
            descriptionText = 'Print Only Front & Back';
            unitText = 'sheet';
            totalCost += qty * PRICING_DB.printOnly.fb.rate;
        }

        if (nameEl) nameEl.value = descriptionText;
        if (unitEl) unitEl.value = unitText;
        
        let finalPrice = 0;
        if (cat === 'flex') {
            finalPrice = (qty > 0 && sqft > 0) ? (totalCost / (qty * sqft)) : 0;
        } else {
            finalPrice = qty > 0 ? (totalCost / qty) : 0;
        }
        if (priceEl) priceEl.value = finalPrice.toFixed(2);
        
        recalcRow(row);
        recalcSummary();
    }

    function buildLineItemRow(name='', qty='', price='', unit='', override='auto') {
        const row = document.createElement('tr');
        row.className = 'li-row';
        const qtyNum = parseFloat(qty) || 0;
        const priceNum = parseFloat(price) || 0;
        const qtyVal = (qty === '' || qty === null || qty === undefined) ? '' : qty;
        const priceVal = (price === '' || price === null || price === undefined) ? '' : Number(price).toFixed(2);
        row.innerHTML = `
            <td class="text-center li-sino"></td>
            <td>
                <div class="flex flex-col gap-1.5">
                    <div class="flex gap-1.5 items-center">
                        <select class="select select-sm li-category" style="width: 100px; height: 38px; font-size: 13px; padding: 2px 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface);">
                            <option value="paper">Sheet</option>
                            <option value="">Custom</option>
                            <option value="sticker">Sticker</option>
                            <option value="flex">Flex</option>
                            <option value="lamination">Lamination</option>
                            <option value="cutting">Cutting</option>
                            <option value="print_only_ss">Print Only One Side</option>
                            <option value="print_only_fb">Print Only Front & Back</option>
                        </select>
                        <input class="input w-full li-name" list="billingItemShortcuts" placeholder="Description of Goods" value="${name}" />
                        <select class="select select-sm li-report-override" title="Report Type Override (Optional)" style="width: 100px; height: 38px; font-size: 12px; padding: 2px 6px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface);">
                            <option value="auto" ${override === 'auto' ? 'selected' : ''}>Auto</option>
                            <option value="counter" ${override === 'counter' ? 'selected' : ''}>Counter</option>
                            <option value="normal" ${override === 'normal' ? 'selected' : ''}>Normal</option>
                        </select>
                    </div>
                    <div class="li-config-panel p-2 bg-slate-50 border border-slate-200 rounded-md text-xs" style="display:none;"></div>
                </div>
            </td>
            <td><input class="input w-full text-center tabular li-qty" type="number" min="0" value="${qtyVal}" /></td>
            <td><input class="input w-full text-right tabular li-price" type="number" min="0" step="0.01" value="${priceVal}" /></td>
            <td><input class="input w-full li-unit" placeholder="Per" value="${unit}" /></td>
            <td class="text-right font-bold tabular font-serif text-lg li-amount">₹ ${(qtyNum*priceNum).toLocaleString('en-IN')}</td>
            <td class="text-right"><button class="btn btn-ghost p-1.5 rounded li-del-btn"><i data-lucide="trash-2" class="w-4 h-4"></i></button></td>
        `;

        setupLineItemRow(row);
        lucide.createIcons({ nodes: [row] });
        return row;
    }

    function parseCategoryFromName(name) {
        if (!name) return 'paper';
        const lower = name.toLowerCase();
        if (lower.indexOf('sheet:') === 0) return 'paper';
        if (lower.indexOf('sticker:') === 0) return 'sticker';
        if (lower.indexOf('flex:') === 0) return 'flex';
        if (lower.indexOf('lamination:') === 0) return 'lamination';
        if (lower.indexOf('cutting:') === 0) return 'cutting';
        if (lower.indexOf('print only one side') === 0 || lower.indexOf('print only single side') === 0) return 'print_only_ss';
        if (lower.indexOf('print only front & back') === 0 || lower.indexOf('print only front and back') === 0) return 'print_only_fb';
        return ''; // Custom
    }

    function populateRowConfigFromDescription(row, cat, name) {
        if (!cat || !name) return;
        const lower = name.toLowerCase();

        if (cat === 'paper') {
            const typeSel = row.querySelector('.li-pjc-type');
            const sideSel = row.querySelector('.li-pjc-side');
            if (sideSel) {
                if (lower.indexOf('(f/b)') !== -1 || lower.indexOf('f/b') !== -1) {
                    sideSel.value = 'fb';
                } else {
                    sideSel.value = 'os';
                }
            }
            if (typeSel) {
                const matchedType = PRICING_DB.paper.types.find(t => lower.includes(t.label.toLowerCase()));
                if (matchedType) {
                    typeSel.value = matchedType.key;
                }
            }
        } else if (cat === 'sticker') {
            const typeSel = row.querySelector('.li-pjc-type');
            if (typeSel) {
                const matchedType = PRICING_DB.sticker.types.find(t => lower.includes(t.label.toLowerCase()));
                if (matchedType) {
                    typeSel.value = matchedType.key;
                }
            }
        } else if (cat === 'flex') {
            const typeSel = row.querySelector('.li-pjc-type');
            const wInput = row.querySelector('.li-pjc-w');
            const hInput = row.querySelector('.li-pjc-h');
            const unitSel = row.querySelector('.li-pjc-unit');

            if (typeSel) {
                const matchedType = PRICING_DB.flex.types.find(t => lower.includes(t.label.toLowerCase()));
                if (matchedType) {
                    typeSel.value = matchedType.key;
                }
            }
            const match = name.match(/(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)/);
            if (match) {
                if (wInput) wInput.value = match[1];
                if (hInput) hInput.value = match[2];
            }
            if (unitSel) {
                if (lower.includes('in')) {
                    unitSel.value = 'in';
                } else if (lower.includes('mm')) {
                    unitSel.value = 'mm';
                } else {
                    unitSel.value = 'ft';
                }
            }
        } else if (cat === 'lamination') {
            const typeSel = row.querySelector('.li-pjc-type');
            const sideSel = row.querySelector('.li-pjc-side');
            if (typeSel) {
                if (lower.includes('matte')) {
                    typeSel.value = 'matte';
                } else {
                    typeSel.value = 'gloss';
                }
            }
            if (sideSel) {
                if (lower.includes('f/b') || lower.includes('(f/b)')) {
                    sideSel.value = 'fb';
                } else {
                    sideSel.value = 'os';
                }
            }
        } else if (cat === 'cutting') {
            const typeSel = row.querySelector('.li-pjc-type');
            if (typeSel) {
                if (lower.includes('half')) {
                    typeSel.value = 'half';
                } else if (lower.includes('full shape')) {
                    typeSel.value = 'full_shape';
                } else {
                    typeSel.value = 'normal';
                }
            }
        }
    }

    function setupLineItemRow(row) {
        const nameEl = row.querySelector('.li-name');
        const qtyEl = row.querySelector('.li-qty');
        const priceEl = row.querySelector('.li-price');
        const unitEl = row.querySelector('.li-unit');
        const deleteBtn = row.querySelector('.li-del-btn');
        const catEl = row.querySelector('.li-category');

        if (typeof makeInputAutoGrow === 'function') {
            makeInputAutoGrow(nameEl, 24, 150);
            makeInputAutoGrow(qtyEl, 24, 70);
            makeInputAutoGrow(priceEl, 24, 80);
            makeInputAutoGrow(unitEl, 24, 70);
        }

        if (nameEl) {
            nameEl.addEventListener('input', () => {
                applyShortcutData(row);
                var cat = row.querySelector('.li-category')?.value || '';
                if (!cat) applyInventoryPrice(row);
                recalcRow(row);
                recalcSummary();
            });
        }
        if (qtyEl) {
            qtyEl.addEventListener('input', () => {
                const cat = row.querySelector('.li-category')?.value || '';
                // Rows loaded from a saved bill keep their original rate on qty edits
                if (cat && !row.dataset.keepPrice) {
                    updateRowPricing(row, cat);
                }
                recalcRow(row);
                recalcSummary();
            });
        }
        if (priceEl) priceEl.addEventListener('input', () => { recalcRow(row); recalcSummary(); });
        if (unitEl) {
            unitEl.addEventListener('input', () => {
                recalcRow(row);
                recalcSummary();
            });
            unitEl.addEventListener('keydown', function(e) {
                if (e.key === 'Tab' || e.key === 'Enter') {
                    addNewRowIfNeeded(row);
                }
            });
        }
        if (deleteBtn) deleteBtn.addEventListener('click', () => {
            row.remove();
            updateLineItemNumbers();
            recalcSummary();
        });
        if (catEl) {
            catEl.addEventListener('change', () => {
                delete row.dataset.keepPrice;
                const newCat = catEl.value;
                showRowConfigPanel(row, newCat);
                if (newCat) {
                    updateRowPricing(row, newCat);
                } else {
                    // Switching to "Custom" — the description/qty/price/unit were
                    // auto-filled by the previous category's pricing formula and
                    // no longer apply, so clear them for fresh manual entry.
                    if (nameEl) nameEl.value = '';
                    if (qtyEl) qtyEl.value = '';
                    if (priceEl) priceEl.value = '';
                    if (unitEl) unitEl.value = '';
                    if (nameEl) nameEl.focus();
                    recalcRow(row);
                    recalcSummary();
                }
            });
        }
        // When user changes the per-item report override, refresh the live bill-type badge
        const overrideEl = row.querySelector('.li-report-override');
        if (overrideEl) {
            overrideEl.addEventListener('change', () => {
                recalcSummary(); // recalcSummary calls detectBillType()
            });
        }

        if (catEl && nameEl) {
            const parsedCat = parseCategoryFromName(nameEl.value);
            catEl.value = parsedCat;
            showRowConfigPanel(row, parsedCat);
            populateRowConfigFromDescription(row, parsedCat, nameEl.value);
        }
    }

    /**
     * Appends a new blank row when the user presses Tab/Enter on the last
     * editable field of the last row — but only if that row has content.
     * Prevents adding duplicate empty rows.
     */
    function addNewRowIfNeeded(currentRow) {
        const rows = document.querySelectorAll('#lineItemsContainer .li-row');
        // Only act if currentRow is the last row
        if (rows[rows.length - 1] !== currentRow) return;
        const name = currentRow.querySelector('.li-name')?.value.trim() || '';
        const qty  = parseFloat(currentRow.querySelector('.li-qty')?.value) || 0;
        const price = parseFloat(currentRow.querySelector('.li-price')?.value) || 0;
        // If current row is already empty, don't create another
        if (!name && qty <= 1 && price === 0) return;
        const container = document.getElementById('lineItemsContainer');
        if (!container) return;
        const newRow = buildLineItemRow('', '', '', '');
        container.appendChild(newRow);
        updateLineItemNumbers();
        recalcSummary();
        // Focus new row's name field after a tiny delay so Tab navigation completes
        setTimeout(() => {
            newRow.querySelector('.li-name')?.focus();
        }, 0);
    }

    function setupExistingLineItemRows() {
        document.querySelectorAll('#lineItemsContainer .li-row').forEach(row => setupLineItemRow(row));
        updateLineItemNumbers();
        recalcSummary();
    }

    const addItemBtn = document.getElementById('addItemBtn') || document.querySelector('#page-new-bill .btn.btn-accent');
    if (addItemBtn) {
        addItemBtn.addEventListener('click', () => {
            const container = document.getElementById('lineItemsContainer');
            if (!container) return;
            const row = buildLineItemRow('', '', '', '');
            container.appendChild(row);
            updateLineItemNumbers();
            row.querySelector('.li-name')?.focus();
            recalcSummary();
        });
    }

    setupExistingLineItemRows();

    window.updateCustomerSuggestions = function() {
        var dl = document.getElementById('customerSuggestions');
        if (!dl) return;
        dl.innerHTML = '';
        if (typeof CUSTOMERS === 'undefined') return;
        CUSTOMERS.filter(c => !c.archived).forEach(function(c) {
            var opt = document.createElement('option');
            opt.value = c.name || '';
            opt.setAttribute('data-phone', c.phone || '');
            dl.appendChild(opt);
        });
    };

    var custNameInput = document.getElementById('custName');
    if (custNameInput) {
        custNameInput.addEventListener('input', function() {
            if (typeof CUSTOMERS === 'undefined') return;
            var val = custNameInput.value.trim().toLowerCase();
            var match = CUSTOMERS.find(function(c) { return (c.name || '').toLowerCase() === val; });
            if (match) {
                var phoneEl = document.getElementById('custPhone');
                if (phoneEl && !phoneEl.value) phoneEl.value = match.phone || '';
            }
        });
    }

    function getPaymentMode() {
        return document.querySelector('#paymentModePills button.active')?.dataset.payment || 'single';
    }

    function updatePaymentModeFields() {
        const mode = getPaymentMode();
        const singleSection = document.getElementById('singlePaymentFields');
        const splitSection = document.getElementById('splitPaymentFields');
        if (singleSection) singleSection.style.display = mode === 'single' ? '' : 'none';
        if (splitSection) splitSection.style.display = mode === 'split' ? '' : 'none';
    }

    function getTotalPaid() {
        if (getPaymentMode() === 'split') {
            const cash = parseFloat(document.getElementById('cashPaidInput')?.value) || 0;
            const online = parseFloat(document.getElementById('onlinePaidInput')?.value) || 0;
            return { total: cash + online, cash, online };
        }
        const paid = parseFloat(document.getElementById('paidInput')?.value) || 0;
        const singleModeType = document.getElementById('singlePaymentModeSelect')?.value || 'cash';
        if (singleModeType === 'online') {
            return { total: paid, cash: 0, online: paid };
        } else {
            return { total: paid, cash: paid, online: 0 };
        }
    }

    function updatePaymentAllocation(total, paid, cash, online) {
        const allocationText = document.getElementById('paymentAllocationText');
        const allocationDetail = document.getElementById('paymentAllocationDetail');
        if (!allocationText || !allocationDetail) return;
        if (paid === total) {
            allocationText.textContent = 'Fully allocated';
            allocationDetail.textContent = getPaymentMode() === 'split' ? `Cash ${formatMoney(cash)} · Online ${formatMoney(online)}` : (online > 0 ? `Online ${formatMoney(online)}` : `Cash ${formatMoney(cash)}`);
        } else if (paid < total) {
            allocationText.textContent = 'Pending';
            allocationDetail.textContent = `Due ${formatMoney(total - paid)}`;
        } else {
            allocationText.textContent = 'Overpaid';
            allocationDetail.textContent = `Overpaid by ${formatMoney(paid - total)}`;
        }
    }

    const paymentModePills = document.querySelectorAll('#paymentModePills button');
    paymentModePills.forEach(btn => btn.addEventListener('click', () => {
        paymentModePills.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        updatePaymentModeFields();
        recalcSummary();
    }));
    updatePaymentModeFields();

    ['discountInput','gstInput','paidInput','cashPaidInput','onlinePaidInput','singlePaymentModeSelect'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', recalcSummary);
        if (el && el.tagName === 'SELECT') el.addEventListener('change', recalcSummary);
    });

    // Make static line items recalculate too
    document.querySelectorAll('#lineItemsContainer input').forEach(inp => {
        inp.addEventListener('input', () => recalcSummary());
    });

    /* ============================================================
       SHEET COUNT CALCULATOR — computes total sheet impressions
       for a bill. OS = 1× qty, FB = 2× qty per item.
       Used when creating, editing, and for dashboard totals.
    ============================================================ */
    function getBillSheetDetails(items) {
        return window.SFBilling.getBillSheetDetails(items);
    }

    function calculateBillSheetCount(items) {
        return window.SFBilling.calculateBillSheetCount(items);
    }

    /**
     * Reads the bill's line items from the form. recalcSummary() counts every
     * row in the total, so a row with an amount but no description must not be
     * silently dropped (the saved/printed bill would then miss that item while
     * still charging for it). Returns null and warns if such a row exists.
     */
    function readLineItemsFromDOM() {
        const items = [];
        let blankRowNo = 0;
        document.querySelectorAll('#lineItemsContainer .li-row').forEach((row, idx) => {
            const name = row.querySelector('.li-name')?.value?.trim() || '';
            const qty = parseFloat(row.querySelector('.li-qty')?.value) || 0;
            const price = parseFloat(row.querySelector('.li-price')?.value) || 0;
            const unit = row.querySelector('.li-unit')?.value || '';
            const amountText = row.querySelector('.li-amount')?.textContent || '';
            const amount = parseFloat(amountText.replace(/[^0-9.-]+/g,'')) || (qty * price);
            const overrideVal = row.querySelector('.li-report-override')?.value || 'auto';
            if (name) {
                items.push({
                    name,
                    qty,
                    price,
                    unit,
                    amount,
                    report_type_override: overrideVal,
                    reportTypeOverride: overrideVal
                });
            } else if (amount > 0 && !blankRowNo) {
                blankRowNo = idx + 1;
            }
        });
        if (blankRowNo) {
            toast(`Item ${blankRowNo} has an amount but no description — add one or delete the row`, 'alert-circle');
            return null;
        }
        return items;
    }

    /* ============================================================
       GENERATE BILL button
    ============================================================ */
    const generateBtn = document.getElementById('generateBillBtn');
    if (generateBtn) {
        generateBtn.addEventListener('click', async () => {
            // --- EDIT MODE: delegate to saveEditedBill ---
            if (EDIT_BILL_ID) {
                await saveEditedBill();
                return;
            }

            const custName = document.getElementById('custName')?.value?.trim();
            const custPhone = document.getElementById('custPhone')?.value?.trim();
            const shipTo = document.getElementById('shipTo')?.value?.trim();
            const billTo = document.getElementById('billTo')?.value?.trim();
            if (!custName) { toast('Please enter customer name', 'alert-circle'); return; }
            // Just a preview — the server always assigns the real invoice number on save.
            let invNum = window.getNextNormalInvoiceNo();
            const clientRequestId = newBillClientRequestId;


            const items = readLineItemsFromDOM();
            if (!items) return;

            const subtotal = parseFloat((document.getElementById('previewSubtotal')?.textContent || '').replace(/[^0-9.-]+/g,'')) || 0;
            const discount = parseFloat(document.getElementById('discountInput')?.value) || 0;
            const gstPercent = parseFloat(document.getElementById('gstInput')?.value) || 0;
            const gstAmount = parseFloat((document.getElementById('previewGst')?.textContent || '').replace(/[^0-9.-]+/g,'')) || 0;
            const total = parseFloat((document.getElementById('previewTotal')?.textContent || '').replace(/[^0-9.-]+/g,'')) || (subtotal + gstAmount);
            const paidInfo = getTotalPaid();
            const paid = paidInfo.total;
            const status = paid >= total ? 'Paid' : (paid > 0 ? 'Partial' : 'Outstanding');

            const billDateVal = document.getElementById('billDate')?.value || localDateStr(new Date());
            const now = new Date();
            const createdAt = localDateStr(now) + ' ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
            const billObj = window.SFBilling.buildBill({
                inv: invNum, clientRequestId, date: billDateVal, customer: custName, phone: custPhone, shipTo, billTo,
                items, subtotal, discount, gstPercent, gstAmount, total, paid, status, createdAt
            }, {
                name: (CURRENT_USER && CURRENT_USER.name) || document.getElementById('userName')?.textContent || 'System',
                role: (CURRENT_USER && CURRENT_USER.role) || 'admin',
                email: (CURRENT_USER && CURRENT_USER.email) || ''
            });

            const itemsHtml = items.map(item => {
                const name = item.name || '';
                const detail = `${item.qty || 0} ${item.unit || ''} × ₹${(item.price || 0).toLocaleString('en-IN')} = ₹${(item.amount || 0).toLocaleString('en-IN')}`;
                return `
                    <div class="flex justify-between items-center py-1 text-sm border-b border-gray-100 last:border-b-0" style="border-color:var(--border)">
                        <span class="font-medium">${name}</span>
                        <span class="tabular-nums text-xs" style="color:var(--text-muted)">${detail}</span>
                    </div>
                `;
            }).join('');

            const totalText = document.getElementById('previewTotal')?.textContent || '—';

            try {
                const created = await saveBillToServer(billObj);
                // If the proposed number collided with a bill from another account, the
                // server assigns the next free one — reflect that in the confirmation UI.
                if (created && created.inv) invNum = created.inv;
                if (typeof window.deductInventoryFromBill === 'function') window.deductInventoryFromBill(items);
                resetNewBillForm();
                openModal(`
                    <div class="font-serif text-2xl font-bold mb-1">Bill Generated!</div>
                    <div class="text-sm mb-5" style="color:var(--text-muted)">Invoice created successfully</div>
                    <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                        <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice #</span><span class="font-mono font-bold" style="color:var(--primary)">${invNum}</span></div>
                        <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Customer</span><span class="font-semibold">${custName}</span></div>
                        <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Contact</span><span class="font-mono">${custPhone||'—'}</span></div>
                        <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Ship To</span><span class="font-mono">${shipTo||'—'}</span></div>
                        <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Bill To</span><span class="font-mono">${billTo||'—'}</span></div>
                        
                        <!-- Purchased Items List -->
                        <div class="mt-3 pt-3 border-t" style="border-color:var(--border)">
                            <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Items Purchased</div>
                            <div class="max-h-36 overflow-y-auto space-y-1 pr-1">
                                ${itemsHtml || '<div class="text-xs" style="color:var(--text-subtle)">No items</div>'}
                            </div>
                        </div>

                        <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">${totalText}</span></div>
                    </div>
                    <div class="grid grid-cols-3 gap-2 mb-3">
                        <button class="btn btn-secondary text-sm" onclick="window.downloadBillPDF('${invNum}');closeModal()"><i data-lucide="download" class="w-4 h-4"></i> PDF</button>
                        <button class="btn btn-secondary text-sm" onclick="window.printBillByInvoice('${invNum}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print</button>
                        <button class="btn btn-secondary text-sm" onclick="window.shareBill('${invNum}');closeModal()"><i data-lucide="share-2" class="w-4 h-4"></i> Share</button>
                    </div>
                    <button class="btn btn-primary w-full" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
                `);
                toast('Bill saved', 'check-circle');
                logActivity('Bill Created', 'Generated <span class="font-mono font-bold" style="color:var(--primary)">' + invNum + '</span> for ' + custName + ' · ₹ ' + Math.round(total).toLocaleString('en-IN'));
            } catch (e) {
                console.error('saveBillToServer failed:', e);
                // Fallback: save locally and queue for retry so it reaches the
                // server (with its real invoice number) once reconnected
                try {
                    billObj._offline = true;
                    addBill(billObj);
                    queueOutboxWrite('POST', '/bills', billObj);
                    if (typeof window.deductInventoryFromBill === 'function') window.deductInventoryFromBill(items);
                    resetNewBillForm();
                    openModal(`
                        <div class="font-serif text-2xl font-bold mb-1">Bill Generated (Offline)</div>
                        <div class="text-sm mb-5" style="color:var(--text-muted)">Saved locally because the backend is unavailable.</div>
                        <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice # <span style="font-weight:400">(provisional, pending sync)</span></span><span class="font-mono font-bold" style="color:var(--primary)">${invNum}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Customer</span><span class="font-semibold">${custName}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Contact</span><span class="font-mono">${custPhone||'—'}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Ship To</span><span class="font-mono">${shipTo||'—'}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Bill To</span><span class="font-mono">${billTo||'—'}</span></div>
                            
                            <!-- Purchased Items List -->
                            <div class="mt-3 pt-3 border-t" style="border-color:var(--border)">
                                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Items Purchased</div>
                                <div class="max-h-36 overflow-y-auto space-y-1 pr-1">
                                    ${itemsHtml || '<div class="text-xs" style="color:var(--text-subtle)">No items</div>'}
                                </div>
                            </div>

                            <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">${totalText}</span></div>
                        </div>
                        <div class="flex gap-2 mt-4">
                            <button class="btn btn-secondary flex-1" onclick="window.printBillByInvoice('${invNum}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print</button>
                            <button class="btn btn-primary flex-1" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
                        </div>
                    `);
                    toast('Saved locally (offline)', 'check-circle');
                    logActivity('Bill Created', 'Generated <span class="font-mono font-bold" style="color:var(--primary)">' + invNum + '</span> for ' + custName + ' · ₹ ' + Math.round(total).toLocaleString('en-IN') + ' (offline)');
                } catch (e2) {
                    console.error('Local fallback failed:', e2);
                    toast('Unable to save bill (server and local fallback failed)', 'alert-circle');
                }
            }
        });
    }

    /* ============================================================
       PRINT / PDF / WA buttons (invoice preview area)
    ============================================================ */
    document.querySelectorAll('#page-new-bill .btn.btn-secondary').forEach(btn => {
        const text = btn.textContent.trim();
        if (text.includes('Print'))      btn.addEventListener('click', () => toast('Sent to printer'));
        else if (text.includes('PDF'))   btn.addEventListener('click', () => toast('PDF downloaded'));
    });


    /* ============================================================
       BILLS PAGE — Export CSV/PDF (search + filter wired once below)
    ============================================================ */
    function getBillExportRows() {
        const list = typeof getFilteredBills === 'function' ? getFilteredBills() : BILLS.slice().reverse();
        const isAdmin = CURRENT_USER && CURRENT_USER.role === 'admin';
        const headers = ['Bill #', 'Date', 'Customer', 'Created By', 'Total', 'Paid', 'Status'];
        const rows = list.map(b => [
            b.inv || '',
            formatShortDate(b.date),
            b.customer || '',
            b.createdBy || '',
            '₹ ' + Number(b.total || 0).toLocaleString('en-IN'),
            '₹ ' + Number(b.paid || 0).toLocaleString('en-IN'),
            b.status && b.status.toLowerCase().includes('paid') ? 'Paid' : (b.status && b.status.toLowerCase().includes('partial') ? 'Partial' : 'Outstanding')
        ]);
        return { headers, rows, isAdmin };
    }

    /* ============================================================
       CUSTOMERS — New Customer + View Profile
    ============================================================ */
    // Customer search is wired once via attachDebouncedSearch below.

    // New Customer button
    const newCustBtn = document.querySelector('#page-customers .btn.btn-primary');
    if (newCustBtn) {
        newCustBtn.addEventListener('click', () => openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Add New Customer</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Create a new customer profile</div>
            <div class="space-y-4">
                <div><label class="label">Customer Name <span style="color:var(--rose)">*</span></label>
                    <input class="input" id="nc-name" placeholder="Full name or business name" /></div>
                <div class="grid grid-cols-2 gap-3">
                    <div><label class="label">Phone</label><input class="input font-mono" id="nc-phone" placeholder="+91 XXXXX XXXXX" /></div>
                    <div><label class="label">Email</label><input class="input" id="nc-email" placeholder="email@example.com" /></div>
                </div>
                <div><label class="label">GSTIN (Optional)</label><input class="input font-mono" id="nc-gst" placeholder="29ABCDE1234F1Z5" /></div>
                <button class="btn btn-primary w-full mt-2" onclick="saveNewCustomer()"><i data-lucide="user-plus" class="w-4 h-4"></i> Save Customer</button>
            </div>
        `));
    }

    async function saveNewCustomer() {
        const name = document.getElementById('nc-name')?.value.trim();
        const phone = document.getElementById('nc-phone')?.value.trim();
        const email = document.getElementById('nc-email')?.value.trim();
        const gst = document.getElementById('nc-gst')?.value.trim();
        if (!name) { toast('Customer name is required', 'alert-circle'); return; }
        try {
            await saveCustomerToServer({ name, phone, email, gst });
            document.getElementById('modalOverlay').style.display = 'none';
            toast(`Customer "${name}" added`, 'check-circle');
            logActivity('Customer Added', 'Added new customer: <strong>' + name + '</strong>');
        } catch (e) {
            console.error(e);
            toast('Unable to save customer to server', 'alert-circle');
        }
    }

    // Customer bill history data
    const CUSTOMER_BILLS = {};

    // View Profile buttons — handled by openCustomerProfile() below

    /* ============================================================
       REPORTS — tab switching, date shortcuts, generate, CSV export
    ============================================================ */
    const rptTabs = document.getElementById('rpt-tabs');
    if (rptTabs) {
        rptTabs.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => {
                rptTabs.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const key = btn.dataset.rpt;
                ['counter','normal','gst','stock','expenses','cust-statement','bulk-statements','cust-directory'].forEach(k => {
                    const panel = document.getElementById('rpt-panel-' + k);
                    if (panel) panel.style.display = (k === key) ? '' : 'none';
                });
                if (window.SFCustomerReportsUI && typeof window.SFCustomerReportsUI.onTabOpen === 'function') {
                    window.SFCustomerReportsUI.onTabOpen(key);
                }
            });
        });
    }

    const rptStart = document.getElementById('rpt-start');
    const rptEnd   = document.getElementById('rpt-end');

    // Use local date string to avoid UTC timezone offset (e.g. India UTC+5:30 showing wrong date)
    function localDateStr(d) {
        const y = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + mo + '-' + day;
    }
    function isCounterItem(itemName) {
        return window.SFBilling.isCounterItem(itemName);
    }

    function classifyBillItems(b) {
        var items = b.items || [];
        if (typeof items === 'string') {
            try { items = JSON.parse(items); } catch(e) { items = []; }
        }
        var billTotal = Number(b.total) || 0;
        var billPaid = Number(b.paid) || 0;
        var billGst = Number(b.gst) || 0;

        // Legacy/fallback bill-level override
        const billOverride = b.report_type_override || b.reportTypeOverride;
        if (billOverride === 'counter') {
            return {
                counterItems: items, normalItems: [],
                counterAmt: billTotal - billGst, normalAmt: 0,
                counterFull: billTotal, normalFull: 0,
                counterGst: billGst, normalGst: 0,
                counterPaid: billPaid, normalPaid: 0
            };
        } else if (billOverride === 'normal') {
            return {
                counterItems: [], normalItems: items,
                counterAmt: 0, normalAmt: billTotal - billGst,
                counterFull: 0, normalFull: billTotal,
                counterGst: 0, normalGst: billGst,
                counterPaid: 0, normalPaid: billPaid
            };
        }

        var counterItems = [], normalItems = [];
        var counterAmt = 0, normalAmt = 0;
        items.forEach(function(item) {
            var amt = Number(item.amount) || 0;
            const ov = item.report_type_override || item.reportTypeOverride || 'auto';
            if (ov === 'counter') {
                counterItems.push(item);
                counterAmt += amt;
            } else if (ov === 'normal') {
                normalItems.push(item);
                normalAmt += amt;
            } else {
                // auto
                if (isCounterItem(item.name)) {
                    counterItems.push(item);
                    counterAmt += amt;
                } else {
                    normalItems.push(item);
                    normalAmt += amt;
                }
            }
        });

        if (items.length === 0) {
            if (b.type && b.type.toLowerCase() === 'counter') counterAmt = billTotal;
            else normalAmt = billTotal;
        }

        var sub = counterAmt + normalAmt;
        var cShare = sub > 0 ? counterAmt / sub : 0;
        var nShare = sub > 0 ? normalAmt / sub : 0;

        return {
            counterItems: counterItems, normalItems: normalItems,
            counterAmt: counterAmt, normalAmt: normalAmt,
            counterFull: counterAmt + billGst * cShare,
            normalFull: normalAmt + billGst * nShare,
            counterGst: billGst * cShare, normalGst: billGst * nShare,
            counterPaid: billPaid * cShare,
            normalPaid: billPaid * nShare
        };
    }

    function renderBarChart(containerId, dailyData, color) {
        var container = document.getElementById(containerId);
        if (!container) return;
        var labels = Object.keys(dailyData).sort();
        if (!labels.length) {
            container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);font-size:14px">No data for this period</div>';
            return;
        }
        var values = labels.map(function(k) { return dailyData[k]; });
        var maxVal = Math.max.apply(null, values) || 1;
        var W = 760, H = 220, padL = 55, padR = 15, padT = 20, padB = 40;
        var chartW = W - padL - padR, chartH = H - padT - padB;
        var barW = Math.min(40, Math.max(12, Math.floor(chartW / labels.length) - 6));
        var gap = (chartW - barW * labels.length) / (labels.length + 1);
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        var gridLines = '';
        for (var g = 0; g <= 4; g++) {
            var gy = padT + (chartH * g / 4);
            var gv = Math.round(maxVal * (4 - g) / 4);
            gridLines += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '" stroke="#e8e0d0" stroke-width="1" stroke-dasharray="3 4"/>';
            gridLines += '<text x="' + (padL - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" font-weight="600" fill="#9d96aa">₹' + (gv >= 1000 ? Math.round(gv / 1000) + 'k' : gv) + '</text>';
        }
        var bars = '';
        labels.forEach(function(dateStr, i) {
            var v = values[i];
            var barH = (v / maxVal) * chartH;
            var x = padL + gap + i * (barW + gap);
            var y = padT + chartH - barH;
            bars += '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + barH + '" rx="4" fill="' + color + '" opacity="0.85"/>';
            if (v > 0) bars += '<text x="' + (x + barW / 2) + '" y="' + (y - 5) + '" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="9" font-weight="700" fill="' + color + '">₹' + (v >= 1000 ? Math.round(v / 1000) + 'k' : v) + '</text>';
            var d = new Date(dateStr + 'T00:00:00');
            var lbl = d.getDate() + ' ' + months[d.getMonth()];
            bars += '<text x="' + (x + barW / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-family="Plus Jakarta Sans,sans-serif" font-size="' + (labels.length > 14 ? 7 : labels.length > 7 ? 8 : 10) + '" font-weight="600" fill="#6b6478">' + lbl + '</text>';
        });
        container.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:' + H + 'px;display:block">' + gridLines + bars + '</svg>';
    }

    window.openReportBillDetail = function(inv, category) {
        var bill = BILLS.find(function(b) { return b.inv === inv; });
        if (!bill) { toast('Bill not found', 'alert-circle'); return; }
        var items = bill.items || [];
        var filtered = items.filter(function(item) {
            return category === 'counter' ? isCounterItem(item.name) : !isCounterItem(item.name);
        });
        if (!filtered.length && items.length === 0) {
            filtered = [{ name: bill.type || 'Item', qty: 1, price: Number(bill.total) || 0, unit: '', amount: Number(bill.total) || 0 }];
        }
        var itemsHtml = filtered.map(function(item) {
            return '<div class="flex justify-between items-center py-2 text-sm" style="border-bottom:1px solid var(--border)">'
                + '<span class="font-medium">' + escapeHtml(item.name || '') + '</span>'
                + '<span class="tabular text-xs" style="color:var(--text-muted)">' + (Number(item.qty) || 0) + ' ' + escapeHtml(item.unit || '') + ' × ₹' + (Number(item.price) || 0).toLocaleString('en-IN') + ' = ₹' + (Number(item.amount) || 0).toLocaleString('en-IN') + '</span>'
                + '</div>';
        }).join('');
        var label = category === 'counter' ? 'Counter Items' : 'Normal Items';
        var total = filtered.reduce(function(s, it) { return s + (Number(it.amount) || 0); }, 0);
        openModal(
            '<div class="font-serif text-2xl font-bold mb-1">' + escapeHtml(inv) + '</div>'
            + '<div class="text-sm mb-1" style="color:var(--text-muted)">' + escapeHtml(bill.customer || '') + ' · ' + escapeHtml(formatShortDate(bill.date)) + '</div>'
            + '<div class="mb-4"><span class="badge badge-' + (category === 'counter' ? 'admin' : 'job') + '">' + escapeHtml(label) + '</span></div>'
            + '<div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:16px;margin-bottom:16px">'
            + '<div class="text-xs font-bold uppercase tracking-widest mb-3" style="color:var(--text-muted)">Items in this ' + escapeHtml(category) + ' report</div>'
            + '<div class="max-h-60 overflow-y-auto">' + (itemsHtml || '<div class="text-sm" style="color:var(--text-subtle)">No items</div>') + '</div>'
            + '<div class="flex justify-between mt-3 pt-3" style="border-top:1px solid var(--border)"><span class="font-semibold" style="color:var(--text-muted)">Subtotal</span><span class="font-serif font-bold text-lg" style="color:var(--primary)">₹ ' + total.toLocaleString('en-IN') + '</span></div>'
            + '</div>'
            + '<button class="btn btn-primary w-full" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Close</button>'
        );
    };

    function generateReport(showToast = false) {
        var s = rptStart ? rptStart.value : '';
        var e = rptEnd ? rptEnd.value : '';
        if (!s || !e) { toast('Please select a date range', 'alert-circle'); return; }
        var startDate = new Date(s + 'T00:00:00');
        var endDate   = new Date(e + 'T23:59:59');
        if (startDate > endDate) { toast('Start date must be before end date', 'alert-circle'); return; }
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        var fmt = function(d) { return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear(); };

        var staffSel = document.getElementById('rpt-staff');
        var staffVal = staffSel ? staffSel.value : 'all';

        var filtered = BILLS.filter(function(b) {
            var rawDate = (b.date || '').split('T')[0];
            var bd = new Date(rawDate + 'T00:00:00');
            if (isNaN(bd)) return false;
            if (bd < startDate || bd > endDate) return false;
            if (staffVal && staffVal !== 'all') {
                var by = (b.createdBy || '').toLowerCase();
                if (by.indexOf(staffVal.toLowerCase()) === -1) return false;
            }
            return true;
        });

        var counterRows = [], normalRows = [], gstRows = [];
        var cBillsCount=0, cTotal=0, cPaid=0, cSheets=0;
        var nBillsCount=0, nTotal=0, nPaid=0, nOutstanding=0;
        var gBillsCount=0, gTaxable=0, gTax=0;
        var counterDaily = {}, normalDaily = {};

        filtered.forEach(function(b) {
            var billGst = Number(b.gst) || 0;
            var dateKey = (b.date || '').split('T')[0];

            var statusLower = (b.status || '').toLowerCase();
            var statusBadge = statusLower.includes('paid') && !statusLower.includes('partial') && !statusLower.includes('outstanding')
                ? '<span class="badge badge-paid">Paid</span>'
                : statusLower.includes('partial')
                    ? '<span class="badge badge-partial">Partial</span>'
                    : '<span class="badge badge-outstanding">Outstanding</span>';

            const isGstBill = b.type === 'GST' || b.type === 'gst' || b.buyerGSTIN || b.consigneeGSTIN || (Number(b.gst) > 0 && (b.buyerCompany || b.gstin || b.gstNumber));
            if (isGstBill) {
                var billTotal = Number(b.total) || 0;
                var taxableAmt = Number(b.subtotal) || (billTotal - billGst);
                var cgst = 0, sgst = 0;
                // Determine if intrastate or interstate
                const isIntrastate = (b.buyerStateCode || '36') === '36';
                if (isIntrastate) {
                    cgst = billGst / 2;
                    sgst = billGst / 2;
                } else {
                    cgst = 0;
                    sgst = 0;
                }
                var gstin = b.buyerGSTIN || b.gstin || b.gstNumber || '—';
                gstRows.push('<tr>'
                    + '<td class="font-mono font-bold" style="color:var(--primary)">' + escapeHtml(b.inv) + '</td>'
                    + '<td style="color:var(--text-muted)">' + escapeHtml(formatShortDate(b.date)) + '</td>'
                    + '<td class="font-semibold">' + escapeHtml(b.buyerCompany || b.customer || '') + '</td>'
                    + '<td class="font-mono">' + escapeHtml(gstin) + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + taxableAmt.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + cgst.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + sgst.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular font-bold" style="text-align:right;color:var(--primary)">₹ ' + billGst.toLocaleString('en-IN') + '</td>'
                    + '</tr>');
                gBillsCount++; gTaxable += taxableAmt; gTax += billGst;
                return; // Early return: do not count in Counter or Normal Sales!
            }

            var c = classifyBillItems(b);

            if (c.counterAmt > 0) {
                counterDaily[dateKey] = (counterDaily[dateKey] || 0) + Math.round(c.counterFull);
                counterRows.push('<tr style="cursor:pointer" onclick="openReportBillDetail(\'' + escapeJsAttr(b.inv) + '\',\'counter\')">'
                    + '<td class="font-mono font-bold" style="color:var(--primary)">' + escapeHtml(b.inv) + '</td>'
                    + '<td style="color:var(--text-muted)">' + escapeHtml(formatShortDate(b.date)) + '</td>'
                    + '<td class="font-semibold">' + escapeHtml(b.customer||'') + '</td>'
                    + '<td>' + escapeHtml(b.createdBy||'') + '</td>'
                    + '<td class="tabular font-bold" style="text-align:right">₹ ' + Math.round(c.counterFull).toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + Math.round(c.counterGst).toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + Math.round(c.counterPaid).toLocaleString('en-IN') + '</td>'
                    + '<td>' + statusBadge + '</td>'
                    + '</tr>');
                cBillsCount++; cTotal += c.counterFull; cPaid += c.counterPaid; cSheets += (parseFloat(b.calculated_sheet_count || b.calculatedSheetCount) || 0);
            }

            if (c.normalAmt > 0) {
                normalDaily[dateKey] = (normalDaily[dateKey] || 0) + Math.round(c.normalFull);
                normalRows.push('<tr style="cursor:pointer" onclick="openReportBillDetail(\'' + escapeJsAttr(b.inv) + '\',\'normal\')">'
                    + '<td class="font-mono font-bold" style="color:var(--primary)">' + escapeHtml(b.inv) + '</td>'
                    + '<td style="color:var(--text-muted)">' + escapeHtml(formatShortDate(b.date)) + '</td>'
                    + '<td class="font-semibold">' + escapeHtml(b.customer||'') + '</td>'
                    + '<td>' + escapeHtml(b.createdBy||'') + '</td>'
                    + '<td class="tabular font-bold" style="text-align:right">₹ ' + Math.round(c.normalFull).toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + Math.round(c.normalGst).toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + Math.round(c.normalPaid).toLocaleString('en-IN') + '</td>'
                    + '<td>' + statusBadge + '</td>'
                    + '</tr>');
                nBillsCount++; nTotal += c.normalFull; nPaid += c.normalPaid; nOutstanding += Math.max(0, c.normalFull - c.normalPaid);
            }

            if (billGst > 0) {
                var billTotal = Number(b.total) || 0;
                var taxableAmt = Number(b.subtotal) || (billTotal - billGst);
                var cgst = billGst / 2, sgst = billGst / 2;
                var gstin = b.gstin || b.gstNumber || '—';
                gstRows.push('<tr>'
                    + '<td class="font-mono font-bold" style="color:var(--primary)">' + escapeHtml(b.inv) + '</td>'
                    + '<td style="color:var(--text-muted)">' + escapeHtml(formatShortDate(b.date)) + '</td>'
                    + '<td class="font-semibold">' + escapeHtml(b.customer||'') + '</td>'
                    + '<td class="font-mono">' + escapeHtml(gstin) + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + taxableAmt.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + cgst.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular" style="text-align:right">₹ ' + sgst.toLocaleString('en-IN') + '</td>'
                    + '<td class="tabular font-bold" style="text-align:right;color:var(--primary)">₹ ' + billGst.toLocaleString('en-IN') + '</td>'
                    + '</tr>');
                gBillsCount++; gTaxable += taxableAmt; gTax += billGst;
            }
        });

        renderBarChart('rpt-counter-chart', counterDaily, '#424C7A');
        renderBarChart('rpt-normal-chart', normalDaily, '#A64833');

        var counterBody = document.getElementById('rpt-counter-body');
        var normalBody  = document.getElementById('rpt-normal-body');
        var gstBody     = document.getElementById('rpt-gst-body');
        if (counterBody) counterBody.innerHTML = counterRows.length ? counterRows.join('') : '<tr><td colspan="8" class="text-center" style="color:var(--text-muted)">No counter sales in this period.</td></tr>';
        if (normalBody)  normalBody.innerHTML  = normalRows.length  ? normalRows.join('')  : '<tr><td colspan="8" class="text-center" style="color:var(--text-muted)">No normal sales in this period.</td></tr>';
        if (gstBody)     gstBody.innerHTML     = gstRows.length     ? gstRows.join('')     : '<tr><td colspan="8" class="text-center" style="color:var(--text-muted)">No GST bills in this period.</td></tr>';

        var cPanel = document.getElementById('rpt-panel-counter');
        if (cPanel) {
            var cards = cPanel.querySelectorAll('.stat');
            if (cards[0]) cards[0].querySelector('.stat-value').textContent = cBillsCount;
            if (cards[1]) cards[1].querySelector('.stat-value').textContent = '₹ ' + Math.round(cTotal).toLocaleString('en-IN');
            if (cards[2]) cards[2].querySelector('.stat-value').textContent = '₹ ' + Math.round(cPaid).toLocaleString('en-IN');
            if (cards[3]) cards[3].querySelector('.stat-value').textContent = Math.round(cSheets).toLocaleString('en-IN');
        }
        var nPanel = document.getElementById('rpt-panel-normal');
        if (nPanel) {
            var cards = nPanel.querySelectorAll('.stat');
            if (cards[0]) cards[0].querySelector('.stat-value').textContent = nBillsCount;
            if (cards[1]) cards[1].querySelector('.stat-value').textContent = '₹ ' + Math.round(nTotal).toLocaleString('en-IN');
            if (cards[2]) cards[2].querySelector('.stat-value').textContent = '₹ ' + Math.round(nPaid).toLocaleString('en-IN');
            if (cards[3]) cards[3].querySelector('.stat-value').textContent = '₹ ' + Math.round(nOutstanding).toLocaleString('en-IN');
        }
        var gPanel = document.getElementById('rpt-panel-gst');
        if (gPanel) {
            var cards = gPanel.querySelectorAll('.stat');
            if (cards[0]) cards[0].querySelector('.stat-value').textContent = '₹ ' + gTaxable.toLocaleString('en-IN');
            if (cards[1]) cards[1].querySelector('.stat-value').textContent = '₹ ' + (gTax/2).toLocaleString('en-IN');
            if (cards[2]) cards[2].querySelector('.stat-value').textContent = '₹ ' + (gTax/2).toLocaleString('en-IN');
            if (cards[3]) cards[3].querySelector('.stat-value').textContent = '₹ ' + gTax.toLocaleString('en-IN');
        }

        var span = document.getElementById('rpt-staff-count');
        if (span) span.textContent = String(filtered.length);

        var gstCount = document.getElementById('gst-summary-count');
        var gstSumTaxable = document.getElementById('gst-summary-taxable');
        var gstSumTax = document.getElementById('gst-summary-tax');
        if (gstCount) gstCount.textContent = gBillsCount;
        if (gstSumTaxable) gstSumTaxable.textContent = '₹ ' + gTaxable.toLocaleString('en-IN');
        if (gstSumTax) gstSumTax.textContent = '₹ ' + gTax.toLocaleString('en-IN');

        generateExpensesReport(startDate, endDate);

        if (showToast) {
            toast('Report generated: ' + fmt(startDate) + ' to ' + fmt(endDate), 'check-circle');
        }
    }


    document.getElementById('rpt-today') && document.getElementById('rpt-today').addEventListener('click', function() {
        var today = localDateStr(new Date());
        if (rptStart) rptStart.value = today;
        if (rptEnd)   rptEnd.value   = today;
        generateReport();
        toast('Date set to today — showing today\'s bills', 'calendar');
    });

    document.getElementById('rpt-month') && document.getElementById('rpt-month').addEventListener('click', function() {
        var now = new Date();
        var y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0');
        if (rptStart) rptStart.value = y + '-' + m + '-01';
        if (rptEnd)   rptEnd.value   = localDateStr(now);
        generateReport();
        toast('Date set to this month', 'calendar-days');
    });

    document.getElementById('rpt-generate') && document.getElementById('rpt-generate').addEventListener('click', function() {
        generateReport(true);
    });

    // wire staff selector to re-run reports
    const rptStaffSel = document.getElementById('rpt-staff');
    if (rptStaffSel) {
        rptStaffSel.addEventListener('change', function() { generateReport(); });
    }

    window.exportRptPDF = async function(type) {
        var title = { counter:'Counter Sales Report', normal:'Normal Sales Report', gst:'GST Report', stock:'Stock Valuation', expenses:'Expenses Report', bills:'All Bills' }[type] || 'Report';
        var headers = [];
        var rows = [];
        if (type === 'bills') {
            var billExp = getBillExportRows();
            headers = billExp.headers;
            rows = billExp.rows;
            if (!rows.length) { toast('No data to export', 'alert-circle'); return; }
        } else {
            var panelId = {counter:'rpt-panel-counter', normal:'rpt-panel-normal', gst:'rpt-panel-gst', stock:'rpt-panel-stock', expenses:'rpt-panel-expenses'}[type];
            var table = document.getElementById(panelId);
            if (table && table.tagName !== 'TABLE') table = table.querySelector('table');
            if (!table) { toast('No data to export', 'alert-circle'); return; }
            table.querySelectorAll('thead th').forEach(function(th) {
                if (!th.classList.contains('admin-only-view') || (CURRENT_USER && CURRENT_USER.role === 'admin')) {
                    var t = th.textContent.trim();
                    if (t && t !== 'Actions') headers.push(t);
                }
            });
            table.querySelectorAll('tbody tr').forEach(function(tr) {
                if (tr.style.display === 'none') return;
                var row = [];
                tr.querySelectorAll('td').forEach(function(td) {
                    if (!td.classList.contains('admin-only-view') || (CURRENT_USER && CURRENT_USER.role === 'admin')) {
                        var t = td.textContent.trim();
                        if (td.querySelector('.bill-delete-btn')) return;
                        row.push(t);
                    }
                });
                if (row.length) rows.push(row);
            });
        }
        try {
            if (window.SFVendorLoader) await window.SFVendorLoader.ensurePdfLibs();
            const logo = await ensureLogoBase64();
            var jsPDF = window.jspdf.jsPDF;
            var doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' });
            
            // Draw logo image
            try {
                if (logo) doc.addImage(logo, 'PNG', 14, 10, 50, 9.5);
            } catch (e) {
                console.error("Failed to add logo to report PDF", e);
            }
            
            doc.setFontSize(18);
            doc.text(title, 14, 25);
            doc.setFontSize(10);
            doc.setTextColor(130);
            doc.text('Smart Friends · Generated on ' + new Date().toLocaleString('en-IN'), 14, 30);
            doc.autoTable({ head: [headers], body: rows, startY: 36, styles: { fontSize: 9, cellPadding: 3 }, headStyles: { fillColor: [166, 72, 51], textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [250, 247, 243] } });
            doc.save(type + '_report.pdf');
            toast(title + ' downloaded', 'check-circle');
        } catch(e) {
            console.error('PDF generation failed', e);
            toast('PDF download failed — check console', 'alert-circle');
        }
    };

    window.exportRptCSV = function(type) {
        let headers, rows;
        if (type === 'bills') {
            const billExp = getBillExportRows();
            headers = billExp.headers;
            rows = billExp.rows;
        } else {
            const panelId = {counter:'rpt-panel-counter', normal:'rpt-panel-normal', gst:'rpt-panel-gst', stock:'rpt-panel-stock', expenses:'rpt-panel-expenses'}[type];
            const panel = document.getElementById(panelId);
            if (!panel) { toast('Export failed', 'alert-circle'); return; }
            const table = panel.querySelector('table');
            if (!table) { toast('No data to export', 'alert-circle'); return; }
            headers = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
            rows = [...table.querySelectorAll('tbody tr')].map(tr =>
                [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
        }
        const csv = [headers, ...rows].map(r => r.map(c => `"${String(c || '').replace(/"/g,'""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type:'text/csv' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a'); a.href=url; a.download=`${type}_report.csv`; a.click();
        URL.revokeObjectURL(url);
        toast(`${type} CSV downloaded`);
    };

    /* ============================================================
       EXPENSES STORAGE + RENDERING
    ============================================================ */
    const EXPENSE_ENTRIES = [];

    function formatMoney(value) {
        return '₹ ' + Number(value).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2});
    }

    function renderExpenseTable() {
        const tbody = document.getElementById('expenseTableBody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!EXPENSE_ENTRIES.length) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center" style="color: var(--text-muted)">No expenses recorded yet.</td></tr>';
            return;
        }
        EXPENSE_ENTRIES.slice().reverse().forEach(entry => {
            const row = document.createElement('tr');
            const actionHtml = `<td class="text-center admin-only-view">
                <button class="btn-ghost p-1 rounded hover:bg-rose/5" onclick="window.deleteExpense('${escapeJsAttr(entry._id || entry.id)}')" style="color: var(--rose)"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </td>`;
            row.innerHTML = `
                <td>${escapeHtml(entry.date)}</td>
                <td>${entry.category === 'shop' ? 'Shop' : 'Personal'}</td>
                <td>${escapeHtml(entry.description)}</td>
                <td class="text-right">${formatMoney(entry.amount)}</td>
                <td>${escapeHtml(entry.notes || '—')}</td>
                ${actionHtml}
            `;
            tbody.appendChild(row);
        });
        lucide.createIcons({ nodes: [tbody] });
    }

    function renderExpensesReport() {
        generateExpensesReport(null, null);
    }

    function generateExpensesReport(startDate, endDate) {
        const body = document.getElementById('rpt-expenses-body');
        const totalEl = document.getElementById('rpt-exp-total');
        const shopEl = document.getElementById('rpt-exp-shop');
        const personalEl = document.getElementById('rpt-exp-personal');
        const countEl = document.getElementById('rpt-exp-count');
        if (!body || !totalEl || !shopEl || !personalEl || !countEl) return;

        const entries = EXPENSE_ENTRIES.filter(function(entry) {
            if (!startDate || !endDate) return true;
            const ed = new Date((entry.date || '') + 'T00:00:00');
            if (isNaN(ed)) return false;
            return ed >= startDate && ed <= endDate;
        });

        let total = 0, shopTotal = 0, personalTotal = 0;
        body.innerHTML = '';
        if (!entries.length) {
            body.innerHTML = '<tr><td colspan="7" class="text-center" style="color: var(--text-muted)">No expenses in this period.</td></tr>';
        } else {
            entries.slice().reverse().forEach(entry => {
                total += entry.amount;
                if (entry.category === 'shop') shopTotal += entry.amount;
                else personalTotal += entry.amount;
                const row = document.createElement('tr');
                const actionHtml = `<td class="text-center admin-only-view">
                    <button class="btn-ghost p-1 rounded hover:bg-rose/5" onclick="window.deleteExpense('${escapeJsAttr(entry._id || entry.id)}')" style="color: var(--rose)"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                </td>`;
                row.innerHTML = `
                    <td>${escapeHtml(entry.date)}</td>
                    <td>${entry.category === 'shop' ? 'Shop' : 'Personal'}</td>
                    <td>${escapeHtml(entry.description)}</td>
                    <td class="text-right">${formatMoney(entry.amount)}</td>
                    <td>${escapeHtml(entry.createdBy || '—')}</td>
                    <td>${escapeHtml(entry.notes || '—')}</td>
                    ${actionHtml}
                `;
                body.appendChild(row);
            });
            lucide.createIcons({ nodes: [body] });
        }
        totalEl.textContent = formatMoney(total);
        shopEl.textContent = formatMoney(shopTotal);
        personalEl.textContent = formatMoney(personalTotal);
        countEl.textContent = String(entries.length);
    }

    function syncExpenseViews() {
        renderExpenseTable();
        renderExpensesReport();
    }

    const addExpenseBtn = document.getElementById('addExpenseBtn');
    if (addExpenseBtn) {
        addExpenseBtn.addEventListener('click', async () => {
            const category = document.getElementById('expenseCategory')?.value || 'shop';
            const date = document.getElementById('expenseDate')?.value || '';
            const description = document.getElementById('expenseDescription')?.value.trim() || '';
            const amount = parseFloat(document.getElementById('expenseAmount')?.value) || 0;
            const notes = document.getElementById('expenseNotes')?.value.trim() || '';
            if (!date) { toast('Please select an expense date', 'alert-circle'); return; }
            if (!description) { toast('Please enter a description', 'alert-circle'); return; }
            if (amount <= 0) { toast('Please enter a valid amount', 'alert-circle'); return; }
            try {
                    await saveExpenseToServer(stampRecord({ category, date, description, amount, notes }));
                    document.getElementById('expenseDescription').value = '';
                    document.getElementById('expenseAmount').value = '';
                    document.getElementById('expenseNotes').value = '';
                    toast('Expense saved', 'check-circle');
                    logActivity('Expense Added', description + ' · ₹ ' + amount.toLocaleString('en-IN'));
            } catch (e) {
                console.error(e);
                    // fallback: save expense locally for later sync
                    try {
                        const entry = stampRecord({ category, date, description, amount, notes, _offline: true });
                        entry.id = 'exp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
                        EXPENSE_ENTRIES.push(entry);
                        saveOfflineExpense(entry);
                        syncExpenseViews();
                        document.getElementById('expenseDescription').value = '';
                        document.getElementById('expenseAmount').value = '';
                        document.getElementById('expenseNotes').value = '';
                        toast('Saved offline — will sync when backend is reachable', 'cloud-off');
                        logActivity('Expense Added', description + ' · ₹ ' + amount.toLocaleString('en-IN') + ' (offline)');
                    } catch (e2) {
                        console.error('offline save failed', e2);
                        toast('Unable to save expense to server', 'alert-circle');
                    }
            }
        });
    }

    const savedServerIp = localStorage.getItem('fp_server_ip') || '';
    const API_BASE = savedServerIp
        // Manual override (Settings > Server IP): accept either a bare LAN IP
        // (e.g. 192.168.1.5) or a full URL (e.g. a Render deployment URL).
        ? (/^https?:\/\//i.test(savedServerIp) ? savedServerIp.replace(/\/+$/, '') + '/api' : `http://${savedServerIp}:5000/api`)
        : (window.SF_API_BASE)
            ? window.SF_API_BASE
        : (window.location.port === '8080')
            // Static dev-server.js (frontend-only, port 8080) doesn't host the API —
            // it lives on the separate local server.js instance on port 5000.
            ? 'http://localhost:5000/api'
            // In every other case (localhost:5000, a LAN host:5000, or a deployed
            // origin like Render) server.js serves the frontend AND the API from
            // the same origin, so a same-origin relative path always resolves correctly.
            : '/api';
    let CURRENT_USER = null;

    // Idempotency key for a create request — lets the server recognize a retried
    // POST (flaky network, offline-outbox replay) and return the original record
    // instead of creating a duplicate.
    function generateClientRequestId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
        return 'cr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11);
    }
    // Regenerated whenever each bill form is reset/opened fresh (see
    // resetNewBillForm / resetGstInvoiceForm) so every create attempt carries
    // its own idempotency key.
    let newBillClientRequestId = generateClientRequestId();
    let gstBillClientRequestId = generateClientRequestId();

    // Payments now live server-side as individual /api/payments documents
    // (one per record, not one shared map) — group them back into the
    // { customerName: [payments...] } shape the rest of the app expects.
    function groupPaymentsByCustomer(payments) {
        const map = {};
        (payments || []).forEach(p => {
            if (!p || !p.customerName) return;
            if (!map[p.customerName]) map[p.customerName] = [];
            map[p.customerName].push(p);
        });
        return map;
    }

    function stampRecord(obj, isUpdate) {
        var now = localDateStr(new Date());
        var time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
        var userName = (CURRENT_USER && CURRENT_USER.name) || document.getElementById('userName')?.textContent || 'System';
        var userRole = (CURRENT_USER && CURRENT_USER.role) || 'admin';
        var userEmail = (CURRENT_USER && CURRENT_USER.email) || '';
        if (isUpdate) {
            obj.lastUpdatedBy = userName;
            obj.lastUpdatedByRole = userRole;
            obj.lastUpdatedAt = now + ' ' + time;
        } else {
            obj.createdBy = userName;
            obj.createdByRole = userRole;
            obj.createdByEmail = userEmail;
            obj.createdAt = now + ' ' + time;
        }
        return obj;
    }

    const BILLS = [];
    const CUSTOMERS = [];
    const STAFF = [];
    const ACTIVITY_LOG = [];

    function logActivity(action, details) {
        var userName = (CURRENT_USER && CURRENT_USER.name) || document.getElementById('userName')?.textContent || 'System';
        var userRole = (CURRENT_USER && CURRENT_USER.role) || 'admin';
        var now = new Date();
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        var timestamp = now.getDate() + ' ' + months[now.getMonth()] + ' · ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
        var entry = { user: userName, role: userRole, action: action, details: details, timestamp: timestamp, dateSort: now.toISOString() };
        ACTIVITY_LOG.push(entry);
        try { localStorage.setItem('fp_activity_log', JSON.stringify(ACTIVITY_LOG)); } catch(e) {}
        // Not routed through the outbox: a POST create isn't replay-safe (a retry
        // after an ambiguous failure could create a duplicate log entry).
        if (window._serverAvailable) { try { apiPost('/activity', entry); } catch(e) {} }
        renderActivityLog();
    }

    function loadActivityLog() {
        try {
            var s = localStorage.getItem('fp_activity_log');
            if (!s) return;
            var arr = JSON.parse(s);
            if (Array.isArray(arr)) { ACTIVITY_LOG.length = 0; ACTIVITY_LOG.push.apply(ACTIVITY_LOG, arr); }
        } catch(e) {}
    }

    function renderActivityLog() {
        var tbody = document.getElementById('activity-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!ACTIVITY_LOG.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center" style="color:var(--text-muted)">No activity logged yet.</td></tr>';
            return;
        }
        var entries = ACTIVITY_LOG.slice().reverse().slice(0, 50);
        entries.forEach(function(entry) {
            var initials = (entry.user || 'S').charAt(0).toUpperCase();
            var avatarBg = entry.role === 'admin' ? 'var(--gold-soft)' : 'var(--rose-soft)';
            var avatarColor = entry.role === 'admin' ? 'var(--gold-strong)' : 'var(--rose-text)';
            var avatarBorder = entry.role === 'admin' ? '#ecd99a' : '#f3c4ca';
            var badgeClass = 'badge-paid';
            var act = (entry.action || '').toLowerCase();
            if (act.includes('delete')) badgeClass = 'badge-outstanding';
            else if (act.includes('edit') || act.includes('update') || act.includes('payment')) badgeClass = 'badge-partial';
            else if (act.includes('login') || act.includes('logout')) badgeClass = 'badge-partial';
            var tr = document.createElement('tr');
            tr.setAttribute('data-staff', entry.user);
            tr.setAttribute('data-action', entry.action);
            tr.innerHTML = '<td class="font-mono text-xs" style="color:var(--text-muted)">' + escapeHtml(entry.timestamp || '') + '</td>'
                + '<td><div class="flex items-center gap-2"><div class="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold" style="background:' + avatarBg + ';color:' + avatarColor + ';border:1px solid ' + avatarBorder + '">' + escapeHtml(initials) + '</div><span class="text-sm font-semibold">' + escapeHtml(entry.user || '') + '</span></div></td>'
                + '<td><span class="badge ' + badgeClass + '">' + escapeHtml(entry.action || '') + '</span></td>'
                + '<td class="text-sm">' + sanitizeActivityDetails(entry.details || '') + '</td>'
                + '<td class="font-mono text-xs" style="color:var(--text-subtle)">' + escapeHtml(entry.role || '') + '</td>';
            tbody.appendChild(tr);
        });
    }

    function formatShortDate(dateStr) {
        return window.SFBilling.formatShortDate(dateStr);
    }

     let STORE_SETTINGS = {
        name: 'SMART FRIENDS',
        owner: 'Admin',
        phone: '9398752735',
        address: '11-5-449, Red Hills, Lakdikapul\nHyderabad, Telangana - 500004',
        city: 'Hyderabad',
        state: 'Telangana',
        pin: '500004',
        gst: '36ACWFS4518D1ZS',
        pan: 'ACWFS4518D',
        bank: 'Axis Bank · A/C 1234567890 · IFSC UTIB0001234',
        cgst: 9,
        sgst: 9,
        terms: 'Goods once sold will not be returned. Payment due within 30 days of invoice date.',
        showPhoneOnInvoice: true
    };

    function getStoreGstInfo() {
        return window.SFBilling.getStoreGstInfo(STORE_SETTINGS);
    }

    async function fetchJson(url, options = {}) {
        if (!options.headers) options.headers = {};
        if (CURRENT_USER) {
            options.headers['x-user-name'] = CURRENT_USER.name || 'Admin';
            options.headers['x-user-role'] = CURRENT_USER.role || 'admin';
        }
        const timeoutMs = options.timeoutMs || 4000;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = setTimeout(() => { if (controller) controller.abort(); }, timeoutMs);
        const fetchOptions = { ...options, credentials: 'include' };
        delete fetchOptions.timeoutMs;
        if (controller) fetchOptions.signal = controller.signal;
        try {
            const res = await fetch(url, fetchOptions);
            clearTimeout(timeoutId);
            // A 401 while we believed we had a session means it expired or was
            // revoked server-side — bounce to the login screen instead of letting
            // callers mistake this for the server being unreachable.
            if (res.status === 401 && CURRENT_USER) {
                handleSessionExpired();
            }
            const text = await res.text();
            if (!res.ok) {
                const err = new Error(text || `${res.status} ${res.statusText}`);
                err.status = res.status;
                throw err;
            }
            try { return JSON.parse(text); } catch(e) { return text; }
        } catch (err) {
            clearTimeout(timeoutId);
            throw err;
        }
    }

    async function apiGet(path, options = {}) {
        return fetchJson(`${API_BASE}${path}`, { timeoutMs: options.timeoutMs || 2500, ...options });
    }

    async function apiPost(path, payload, options = {}) {
        return fetchJson(`${API_BASE}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            timeoutMs: options.timeoutMs || 4000,
            ...options
        });
    }

    /* ============================================================
       SYNC OUTBOX — retry queue for failed writes
       A PUT/POST/DELETE that fails (or is attempted while offline) is
       queued here instead of just being logged and dropped. The
       auto-sync loop drains this queue every cycle once the server is
       reachable again, so a change made during a network blip still
       reaches the shared database instead of staying local forever.
       This only replaces the failure-handling plumbing around existing
       API calls — it does not change what any write contains or when
       it's triggered.
    ============================================================ */
    function loadOutbox() {
        try {
            const arr = JSON.parse(localStorage.getItem('fp_sync_outbox') || '[]');
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    }

    function saveOutbox(outbox) {
        try { localStorage.setItem('fp_sync_outbox', JSON.stringify(outbox)); } catch (e) {}
    }

    function queueOutboxWrite(method, path, body) {
        const outbox = loadOutbox();
        outbox.push({
            id: 'ob_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9),
            method,
            path,
            body: (body === undefined ? null : body),
            queuedAt: new Date().toISOString()
        });
        saveOutbox(outbox);
    }

    // Attempts a write immediately; if it fails (or the server is already
    // known to be unreachable), queues it for automatic retry instead of
    // discarding it. Callers already update local state optimistically
    // before calling this, so a queued (not-yet-synced) write is safe —
    // it will land on the server on a later auto-sync cycle.
    async function syncWrite(method, path, body) {
        if (!window._serverAvailable) {
            queueOutboxWrite(method, path, body);
            return null;
        }
        try {
            return await fetchJson(`${API_BASE}${path}`, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: body !== undefined ? JSON.stringify(body) : undefined
            });
        } catch (e) {
            console.error(`Sync failed for ${method} ${path} — queued for retry`, e);
            queueOutboxWrite(method, path, body);
            return null;
        }
    }

    // Retries every queued write once. Entries that fail again stay queued
    // for the next cycle; entries that succeed are removed. Returns true if
    // at least one queued write landed, so the caller can refresh its view.
    async function flushOutbox() {
        const outbox = loadOutbox();
        if (!outbox.length) return false;
        const remaining = [];
        let syncedCount = 0;
        for (const entry of outbox) {
            try {
                const result = await fetchJson(`${API_BASE}${entry.path}`, {
                    method: entry.method,
                    headers: { 'Content-Type': 'application/json' },
                    body: entry.body !== null ? JSON.stringify(entry.body) : undefined
                });
                // A bill created while offline is stamped with a locally-guessed
                // invoice number. Now that it actually landed, swap that
                // provisional number for the real server-assigned one so print/
                // PDF/share and the bills list reference the authoritative bill.
                if (entry.method === 'POST' && entry.path === '/bills' && result && result.inv) {
                    const crid = entry.body && entry.body.clientRequestId;
                    const local = crid ? BILLS.find(b => b.clientRequestId === crid) : null;
                    if (local) {
                        Object.assign(local, result);
                        delete local._offline;
                        try { localStorage.setItem('fp_bills_offline', JSON.stringify(BILLS.filter(b => b._offline))); } catch(e) {}
                        if (typeof renderBills === 'function') renderBills();
                    }
                }
                syncedCount++;
            } catch (e) {
                remaining.push(entry);
            }
        }
        saveOutbox(remaining);
        if (syncedCount > 0) console.log(`[outbox] synced ${syncedCount} queued write${syncedCount === 1 ? '' : 's'}`);
        return syncedCount > 0;
    }

    window._serverAvailable = false;

    // Where auto-sync's next ?since= bills fetch starts. Memory only: a reload starts with a full fetch.
    let billsCursor = null;

    // GET /bills returns a plain array (older server, dev-server.js) or { bills, ... }.
    function billsFrom(res) {
        if (Array.isArray(res)) return res;
        return res && Array.isArray(res.bills) ? res.bills : null;
    }

    // Invoice numbers with a PUT/DELETE still waiting in the outbox (read only).
    function pendingBillInvs() {
        const invs = new Set();
        loadOutbox().forEach(e => {
            if ((e.method === 'PUT' || e.method === 'DELETE') && typeof e.path === 'string' && e.path.startsWith('/bills/')) {
                const raw = e.path.slice('/bills/'.length);
                try { invs.add(decodeURIComponent(raw)); } catch (err) { invs.add(raw); }
            }
        });
        return invs;
    }

    // Applies a ?since= response to BILLS; returns true if anything changed.
    // knownIds = _ids in BILLS when the request was sent, so a bill created here
    // while it was in flight isn't removed for missing from `ids`.
    function mergeBillChanges(changed, ids, knownIds) {
        const pending = pendingBillInvs();
        const live = new Set(ids.map(String));
        let didChange = false;
        changed.forEach(nb => {
            if (pending.has(nb.inv)) return;
            let i = BILLS.findIndex(b => b._id && String(b._id) === String(nb._id));
            if (i === -1 && nb.clientRequestId) i = BILLS.findIndex(b => b.clientRequestId === nb.clientRequestId);
            if (i === -1) {
                // Same spot the server's full list (sorted by createdAt, newest first) would give it.
                const at = BILLS.findIndex(b => String(b.createdAt || '') < String(nb.createdAt || ''));
                if (at === -1) BILLS.push(nb); else BILLS.splice(at, 0, nb);
                didChange = true;
            } else if (BILLS[i].updatedAt !== nb.updatedAt) {
                BILLS[i] = nb;
                didChange = true;
            }
        });
        for (let i = BILLS.length - 1; i >= 0; i--) {
            const b = BILLS[i];
            if (b._id && !b._offline && knownIds.has(String(b._id)) && !live.has(String(b._id))) {
                BILLS.splice(i, 1);
                didChange = true;
            }
        }
        if (didChange) invalidateBillsIndex();
        return didChange;
    }

    async function loadServerData() {
        // Each endpoint is fetched and caught independently so one slow/failed
        // request (bills is usually the largest payload) can't blank out the
        // others or force the whole app into offline mode.
        // Web mode has no staff/expenses/inventory/reports pages, so those
        // endpoints are skipped entirely — the arrays stay empty and every
        // consumer of them already guards on .length.
        const webMode = isWebMode();
        // 10s covers a Render cold start; the 2500ms default often didn't.
        const loadTimeout = { timeoutMs: 10000 };
        const [billsRes, customers, staff, expenses, inventory, activity, storeSettings, payments] = await Promise.all([
            // Bills is usually the largest payload, so it gets a longer timeout
            // than the other endpoints — otherwise it's the endpoint most
            // likely to trip the abort and disappear from the app.
            apiGet('/bills?withCursor=1&includeSyncState=1' + (webMode ? '&webMode=1' : ''), { timeoutMs: 45000 }).catch(e => { console.warn('Failed to load bills', e); return undefined; }),
            apiGet('/customers', loadTimeout).catch(e => { console.warn('Failed to load customers', e); return undefined; }),
            webMode ? Promise.resolve(undefined) : apiGet('/staff', loadTimeout).catch(e => { console.warn('Failed to load staff', e); return undefined; }),
            webMode ? Promise.resolve(undefined) : apiGet('/expenses', loadTimeout).catch(e => { console.warn('Failed to load expenses', e); return undefined; }),
            webMode ? Promise.resolve(undefined) : apiGet('/inventory', loadTimeout).catch(e => { console.warn('Failed to load inventory', e); return undefined; }),
            webMode ? Promise.resolve(undefined) : apiGet('/activity', loadTimeout).catch(e => { console.warn('Failed to load activity', e); return undefined; }),
            apiGet('/settings/store_settings', loadTimeout).catch(() => undefined),
            apiGet('/payments', loadTimeout).catch(e => { console.warn('Failed to load payments', e); return undefined; })
        ]);
        const bills = billsFrom(billsRes);
        if (bills && !Array.isArray(billsRes)) {
            billsCursor = billsRes.nextSince || null;
            if (billsRes.syncState && typeof billsRes.syncState === 'object') {
                lastServerStateHashes = billsRes.syncState;
            }
        }

        let anySucceeded = false;

        if (Array.isArray(bills)) {
            BILLS.length = 0; BILLS.push(...bills);
            anySucceeded = true;
        }
        if (Array.isArray(customers)) {
            CUSTOMERS.length = 0; CUSTOMERS.push(...customers);
            saveOfflineCustomers();
            anySucceeded = true;
        }
        if (Array.isArray(staff)) {
            STAFF.length = 0; STAFF.push(...staff);
            saveOfflineStaff();
            anySucceeded = true;
        }
        if (Array.isArray(expenses)) {
            EXPENSE_ENTRIES.length = 0; EXPENSE_ENTRIES.push(...expenses);
            anySucceeded = true;
        }
        if (Array.isArray(payments)) {
            window.CUSTOMER_PAYMENTS = groupPaymentsByCustomer(payments);
            try { localStorage.setItem('fp_customer_payments', JSON.stringify(window.CUSTOMER_PAYMENTS)); } catch(e) {}
            anySucceeded = true;
        } else {
            const stored = localStorage.getItem('fp_customer_payments');
            if (stored) window.CUSTOMER_PAYMENTS = JSON.parse(stored);
        }
        if (storeSettings) {
            STORE_SETTINGS = { ...STORE_SETTINGS, ...storeSettings };
            anySucceeded = true;
        } else {
            const stored = localStorage.getItem('fp_store_settings');
            if (stored) STORE_SETTINGS = { ...STORE_SETTINGS, ...JSON.parse(stored) };
        }
        if (Array.isArray(inventory)) {
            INVENTORY_ITEMS.length = 0;
            INVENTORY_ITEMS.push(...inventory);
            if (typeof window.saveInventoryData === 'function') window.saveInventoryData();
            anySucceeded = true;
        }
        if (Array.isArray(activity) && activity.length) {
            ACTIVITY_LOG.length = 0;
            ACTIVITY_LOG.push(...activity);
            anySucceeded = true;
        }

        window._serverAvailable = anySucceeded;
        if (!anySucceeded) {
            console.error('Unable to reach server on any endpoint — using offline mode');
        }
        populateSettingsUI();
        return Array.isArray(bills);
    }

    function populateSettingsUI() {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val !== undefined ? val : '';
        };
        setVal('store-name', STORE_SETTINGS.name);
        setVal('store-owner', STORE_SETTINGS.owner);
        setVal('store-phone', STORE_SETTINGS.phone);
        setVal('store-address', STORE_SETTINGS.address);
        setVal('store-city', STORE_SETTINGS.city);
        setVal('store-state', STORE_SETTINGS.state);
        setVal('store-pin', STORE_SETTINGS.pin);
        setVal('store-gst', STORE_SETTINGS.gst);
        setVal('store-pan', STORE_SETTINGS.pan);
        setVal('store-bank', STORE_SETTINGS.bank);
        setVal('store-cgst', STORE_SETTINGS.cgst);
        setVal('store-sgst', STORE_SETTINGS.sgst);
        setVal('store-terms', STORE_SETTINGS.terms);
        setVal('store-server-ip', localStorage.getItem('fp_server_ip') || '');
        
        // Restore Invoice phone toggle
        const invShowPhone = document.getElementById('inv-show-phone');
        if (invShowPhone) invShowPhone.checked = !!STORE_SETTINGS.showPhoneOnInvoice;
        
        if (typeof updateInvPreview === 'function') updateInvPreview();
        
        const gstInput = document.getElementById('gstInput');
        if (gstInput) {
            const gstInfo = getStoreGstInfo();
            gstInput.value = gstInfo.percent;
            if (typeof recalcSummary === 'function') recalcSummary();
        }
    }

    let _billsByCustomerMap = new Map();
    let _billsMapVersion = -1;
    let _billsDataVersion = 0;

    function invalidateBillsIndex() {
        _billsDataVersion++;
    }

    function getBillsCustomerMap() {
        if (_billsMapVersion === _billsDataVersion) return _billsByCustomerMap;
        const map = new Map();
        for (let i = 0; i < BILLS.length; i++) {
            const b = BILLS[i];
            const key = (b.customer || '').toLowerCase();
            let list = map.get(key);
            if (!list) { list = []; map.set(key, list); }
            list.push(b);
        }
        _billsByCustomerMap = map;
        _billsMapVersion = _billsDataVersion;
        return map;
    }

    function getBillsForCustomer(name, phone) {
        const candidates = getBillsCustomerMap().get((name || '').toLowerCase()) || [];
        const custPhone = (phone || '').replace(/\s/g, '');
        if (!custPhone) return candidates;
        return candidates.filter(b => !b.phone || b.phone.replace(/\s/g, '') === custPhone);
    }

    let billsCurrentPage = 1;
    let billsPageSize = 50;

    function getFilteredBills() {
        const q = (document.getElementById('bill-search-input')?.value || '').toLowerCase().trim();
        const s = (document.getElementById('bill-status-select')?.value || 'all').toLowerCase();
        const dateMode = document.getElementById('bill-date-mode')?.value || 'all';
        const specDate = document.getElementById('bill-filter-date')?.value || '';
        const startDate = document.getElementById('bill-filter-start')?.value || '';
        const endDate = document.getElementById('bill-filter-end')?.value || '';
        const specMonth = document.getElementById('bill-filter-month')?.value || '';

        const out = [];
        for (let i = BILLS.length - 1; i >= 0; i--) {
            const b = BILLS[i];
            const rowStatus = (b.status || 'Outstanding').toLowerCase();
            if (s && s !== 'all' && rowStatus !== s) continue;

            const rawDate = b.date || '';
            if (dateMode === 'single' && specDate && rawDate !== specDate) continue;
            if (dateMode === 'range' && ((startDate && rawDate < startDate) || (endDate && rawDate > endDate))) continue;
            if (dateMode === 'month' && specMonth && !rawDate.startsWith(specMonth)) continue;

            if (q) {
                const statusLabel = rowStatus.includes('paid') ? 'paid' : (rowStatus.includes('partial') ? 'partial' : 'outstanding');
                const hay = `${b.inv || ''} ${formatShortDate(b.date)} ${b.customer || ''} ${b.createdBy || ''} ${Number(b.total || 0).toLocaleString('en-IN')} ${Number(b.paid || 0).toLocaleString('en-IN')} ${statusLabel}`.toLowerCase();
                if (!hay.includes(q)) continue;
            }
            out.push(b);
        }
        return out;
    }

    function ensureBillsTbodyDelegation(tbody) {
        if (!tbody || tbody.dataset.sfDelegated === '1') return;
        tbody.dataset.sfDelegated = '1';
        tbody.addEventListener('click', e => {
            const editBtn = e.target.closest('.bill-edit-btn');
            if (editBtn) {
                e.stopPropagation();
                window.openEditBill(editBtn.dataset.inv);
                return;
            }
            const delBtn = e.target.closest('.bill-delete-btn');
            if (delBtn) {
                e.stopPropagation();
                window.deleteBill(delBtn.dataset.inv);
                return;
            }
            const tr = e.target.closest('tr.bill-row');
            if (tr && tr.dataset.inv) {
                window.openBillDetailsByName(tr.dataset.inv);
            }
        });
    }

    function renderBills() {
        const tbody = document.getElementById('bills-tbody');
        if (!tbody) return;
        ensureBillsTbodyDelegation(tbody);

        const filtered = getFilteredBills();
        const totalCount = filtered.length;
        const totalPages = Math.max(1, Math.ceil(totalCount / billsPageSize));
        if (billsCurrentPage > totalPages) billsCurrentPage = totalPages;
        if (billsCurrentPage < 1) billsCurrentPage = 1;

        const startIdx = (billsCurrentPage - 1) * billsPageSize;
        const pageItems = filtered.slice(startIdx, startIdx + billsPageSize);

        const infoEl = document.getElementById('bills-pagination-info');
        const indEl = document.getElementById('bills-page-indicator');
        const prevBtn = document.getElementById('bills-prev-page');
        const nextBtn = document.getElementById('bills-next-page');
        if (infoEl) {
            infoEl.textContent = totalCount
                ? `Showing ${startIdx + 1}–${startIdx + pageItems.length} of ${totalCount} bills`
                : 'Showing 0 bills';
        }
        if (indEl) indEl.textContent = `Page ${billsCurrentPage} of ${totalPages}`;
        if (prevBtn) prevBtn.disabled = billsCurrentPage <= 1;
        if (nextBtn) nextBtn.disabled = billsCurrentPage >= totalPages;

        tbody.innerHTML = '';
        if (!BILLS.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="text-center" style="color: var(--text-muted)">No bills yet. Create a new bill to populate this list.</td></tr>';
            return;
        }
        if (!pageItems.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="text-center" style="color: var(--text-muted)">No bills match current filters.</td></tr>';
            return;
        }

        const pencilSvg = sfIconHtml('pencil', 'w-4 h-4', 'color:var(--primary)');
        const trashSvg = sfIconHtml('trash-2', 'w-4 h-4', 'color:var(--rose)');
        const frag = document.createDocumentFragment();
        const isStaffMode = document.body.classList.contains('role-staff');

        for (let i = 0; i < pageItems.length; i++) {
            const b = pageItems[i];
            const tr = document.createElement('tr');
            tr.className = 'bill-row';
            tr.dataset.inv = b.inv;
            tr.dataset.status = b.status || 'Outstanding';
            tr.style.cursor = 'pointer';
            const st = (b.status || '').toLowerCase();
            const statusBadge = st.includes('paid') ? '<span class="badge badge-paid">Paid</span>' : (st.includes('partial') ? '<span class="badge badge-partial">Partial</span>' : '<span class="badge badge-outstanding">Outstanding</span>');
            const adminStyle = isStaffMode ? 'display:none;white-space:nowrap' : 'white-space:nowrap';
            tr.innerHTML = `<td class="font-mono font-bold" style="color: var(--primary)">${escapeHtml(b.inv)}</td>
      <td style="color: var(--text-muted)">${escapeHtml(formatShortDate(b.date))}</td>
      <td class="font-semibold">${escapeHtml(b.customer)}</td>
      <td><div class="flex items-center gap-2"><div class="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold" style="background: var(--gold-soft); color: var(--gold-strong); border: 1px solid #ecd99a">${escapeHtml((b.createdBy||'').charAt(0))}</div><span class="text-sm font-semibold">${escapeHtml(b.createdBy||'')}</span></div></td>
      <td class="tabular font-bold" style="text-align:right">₹ ${Number(b.total).toLocaleString('en-IN')}</td>
      <td class="tabular" style="text-align:right">₹ ${Number(b.paid).toLocaleString('en-IN')}</td>
      <td>${statusBadge}</td>
      <td class="admin-only-view" style="${adminStyle}"><button class="btn btn-ghost p-1 rounded bill-edit-btn" data-inv="${escapeHtml(b.inv)}" title="Edit bill">${pencilSvg}</button><button class="btn btn-ghost p-1 rounded bill-delete-btn" data-inv="${escapeHtml(b.inv)}" title="Delete bill">${trashSvg}</button></td>`;
            frag.appendChild(tr);
        }
        tbody.appendChild(frag);
    }

    window.deleteBill = async function(inv) {
        const isAdmin = !CURRENT_USER || CURRENT_USER.role === 'admin' || !document.body.classList.contains('role-staff');
        if (!isAdmin) {
            toast('Unauthorized! Only Admin can delete bills.', 'alert-circle');
            return;
        }
        var idx = BILLS.findIndex(function(b) { return b.inv === inv; });
        if (idx === -1) return;
        var bill = BILLS[idx];
        if (!confirm('Delete bill ' + inv + ' for ' + (bill.customer || '') + '?')) return;
        
        if (typeof window.restoreInventoryFromBill === 'function') {
            window.restoreInventoryFromBill(bill.items);
        }

        BILLS.splice(idx, 1);
        invalidateBillsIndex();
        scheduleOfflineBillsSave();
        await syncWrite('DELETE', '/bills/' + inv);

        if (currentCustomerData && currentCustomerData.bills) {
            currentCustomerData.bills = currentCustomerData.bills.filter(b => b.inv !== inv);
            refreshProfileStats();
            renderCustomerBills();
            renderLedger();
        }

        renderIfPageActive('bills');
        renderIfPageActive('reports');
        renderIfPageActive('customers');
        renderIfPageActive('dashboard');
        renderIfPageActive('gst-billing');
        logActivity('Bill Deleted', 'Deleted <span class="font-mono font-bold" style="color:var(--primary)">' + inv + '</span> for ' + (bill.customer || '') + ' · ₹ ' + Math.round(Number(bill.total) || 0).toLocaleString('en-IN'));
        toast('Bill ' + inv + ' deleted', 'check-circle');
    };

    window.restoreInventoryFromBill = function(billItems) {
        if (!billItems || !billItems.length || !INVENTORY_ITEMS.length) return;
        let restored = [];
        billItems.forEach(bi => {
            const biName = (bi.name || '').toLowerCase();
            if (!biName) return;
            const match = INVENTORY_ITEMS.find(inv => {
                const invName = (inv.name || '').toLowerCase();
                const invType = (inv.type || '').toLowerCase();
                return biName.includes(invName) || invName.includes(biName)
                    || (invType && (biName.includes(invType) || invType.includes(biName)));
            });
            if (match) {
                const restoreQty = parseFloat(bi.qty) || 0;
                match.qty = (parseFloat(match.qty) || 0) + restoreQty;
                restored.push({ name: match.name, restored: restoreQty, remaining: match.qty });
                syncWrite('PUT', '/inventory/' + (match._id || match.id), match);
            }
        });
        if (restored.length) {
            window.saveInventoryData();
            if (typeof window.renderInventoryTable === 'function') window.renderInventoryTable();
            if (typeof window.renderDashboardLowStock === 'function') window.renderDashboardLowStock();
        }
        return restored;
    };

    // Resolves the customer name/phone fallbacks the same way for every
    // print/PDF path (a bill printed from a customer profile may not carry
    // its own customer/phone if it predates that field).
    function resolveBillForPrint(bill) {
        return Object.assign({}, bill, {
            customer: bill.customer || (currentCustomerData ? currentCustomerData.name : 'Customer'),
            phone: bill.phone || (currentCustomerData ? currentCustomerData.phone : '')
        });
    }

    window.printBillByInvoice = async function(invId) {
        const bill = BILLS.find(b => b.inv === invId) || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }
        if (bill.type === 'GST') {
            await window.printGstInvoice(invId);
            return;
        }
        const logo = await ensureLogoBase64();
        window.SFBilling.printBill(resolveBillForPrint(bill), STORE_SETTINGS, logo);
    };

    window.downloadBillPDF = async function(invId) {
        const bill = BILLS.find(b => b.inv === invId) || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }
        if (bill.type === 'GST') {
            await window.downloadGstInvoicePDF(invId);
            return;
        }
        try {
            if (window.SFVendorLoader) await window.SFVendorLoader.ensurePdfLibs();
            const logo = await ensureLogoBase64();
            window.SFBilling.downloadBillPDF(resolveBillForPrint(bill), STORE_SETTINGS, logo);
            toast(`Invoice ${bill.inv} PDF downloaded`, 'check-circle');
        } catch (e) {
            console.error('Invoice PDF download failed', e);
            toast(e && e.message ? e.message : 'Failed to download PDF', 'alert-circle');
        }
    };

    window.shareBill = function(invId) {
        const bill = BILLS.find(b => b.inv === invId) || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) return;
        const text = `Invoice ${bill.inv} from ${STORE_SETTINGS.name} for ${bill.customer}. Total: Rs. ${bill.total}.`;
        if (navigator.share) {
            navigator.share({
                title: `Invoice ${bill.inv}`,
                text: text,
                url: window.location.href
            }).catch(e => console.log('Share failed', e));
        } else {
            navigator.clipboard.writeText(text);
            toast('Invoice details copied to clipboard!', 'check-circle');
        }
    };

    window.deleteCustomer = async function(id) {
        const customer = CUSTOMERS.find(c => String(c._id || c.id) === String(id));
        if (!customer) return;

        const custPhone = (customer.phone || '').replace(/\s/g,'');
        const bills = BILLS.filter(b => {
            if ((b.customer || '').toLowerCase() !== (customer.name || '').toLowerCase()) return false;
            if (custPhone && b.phone) return b.phone.replace(/\s/g,'') === custPhone;
            return true;
        });
        const outstanding = bills.reduce((sum, bill) => sum + Math.max(0, (parseFloat(bill.total) || 0) - (parseFloat(bill.paid) || 0)), 0);

        if (outstanding > 0) {
            if (confirm(`Cannot delete "${customer.name}" because outstanding balances exist.\n\nWould you like to ARCHIVE this customer instead?`)) {
                window.archiveCustomer(id, true);
            }
            return;
        }

        if (!confirm(`Are you sure you want to delete customer "${customer.name}"?`)) return;

        // Optimistic UI: remove the card from DOM immediately before server call
        const grid = document.getElementById('customer-grid');
        if (grid) {
            const cards = grid.querySelectorAll('.customer-card');
            cards.forEach(card => {
                if ((card.dataset.cname || '').toLowerCase() === (customer.name || '').toLowerCase()) {
                    card.remove();
                }
            });
        }

        const idx = CUSTOMERS.indexOf(customer);
        if (idx !== -1) CUSTOMERS.splice(idx, 1);
        saveOfflineCustomers();

        syncWrite('DELETE', '/customers/' + id).then(result => {
            if (result === null) toast('Customer deleted locally — will sync once reconnected', 'cloud-off');
        });

        logActivity('Customer Deleted', `Deleted customer <strong>${customer.name}</strong>`);
        toast('Customer deleted', 'check-circle');
        goto('customers');
        if (typeof updateDashboardStats === 'function') updateDashboardStats();
    };

    window.archiveCustomer = async function(id, archiveState = true) {
        const customer = CUSTOMERS.find(c => String(c._id || c.id) === String(id));
        if (!customer) return;

        const actionName = archiveState ? 'Archive' : 'Unarchive';
        if (!confirm(`Are you sure you want to ${actionName.toLowerCase()} customer "${customer.name}"?`)) return;

        customer.archived = archiveState;
        saveOfflineCustomers();
        await syncWrite('PUT', '/customers/' + id, { archived: archiveState });
        renderCustomerGrid();
        logActivity(`Customer ${archiveState ? 'Archived' : 'Unarchived'}`, `Marked customer <strong>${customer.name}</strong> as ${archiveState ? 'archived' : 'active'}`);
        toast(`Customer ${archiveState ? 'archived' : 'unarchived'}`, 'check-circle');
        
        // Refresh customer profile if open to ensure sync
        if (currentCustomerData && (currentCustomerData.name || '').toLowerCase() === (customer.name || '').toLowerCase()) {
            const cards = Array.from(document.querySelectorAll('#customer-grid .customer-card'));
            const card = cards.find(c => (c.dataset.cname || '').toLowerCase() === (customer.name || '').toLowerCase());
            if (card) {
                openCustomerProfile(card);
            }
        }
        
        if (archiveState) {
            goto('customers');
        }
    };

    window.deleteExpense = async function(id) {
        const isAdmin = !CURRENT_USER || CURRENT_USER.role === 'admin' || !document.body.classList.contains('role-staff');
        if (!isAdmin) {
            toast('Unauthorized! Only Admin can delete expenses.', 'alert-circle');
            return;
        }

        // Match by _id, id, or stringified version (handles MongoDB ObjectId vs local string)
        const expense = EXPENSE_ENTRIES.find(e => String(e._id || e.id || '') === String(id) || (e._id || e.id) === id);
        if (!expense) {
            toast('Expense not found — please refresh', 'alert-circle');
            return;
        }

        if (!confirm(`Delete expense of ₹${expense.amount} for "${expense.description || 'this item'}"?`)) return;

        // Optimistic UI: remove immediately
        const idx = EXPENSE_ENTRIES.indexOf(expense);
        if (idx !== -1) EXPENSE_ENTRIES.splice(idx, 1);

        // Remove from offline local storage if present
        try {
            const s = localStorage.getItem('fp_expenses_offline');
            if (s) {
                let arr = JSON.parse(s);
                if (Array.isArray(arr)) {
                    arr = arr.filter(e => String(e._id || e.id || '') !== String(id) && (e._id || e.id) !== id);
                    localStorage.setItem('fp_expenses_offline', JSON.stringify(arr));
                }
            }
        } catch(e) {
            console.error('Error removing offline expense from storage', e);
        }

        syncExpenseViews();
        if (typeof updateDashboardStats === 'function') updateDashboardStats();

        const serverId = expense._id || expense.id;
        syncWrite('DELETE', '/expenses/' + serverId).then(result => {
            if (result === null) toast('Expense deleted locally — will sync once reconnected', 'cloud-off');
        });

        logActivity('Expense Deleted', `Deleted expense of <strong>₹${expense.amount}</strong> for ${expense.description || 'unknown'}`);
        toast('Expense deleted', 'check-circle');
    };

    function renderReportsFromBills() {
        var today = localDateStr(new Date());
        if (rptStart) rptStart.value = today;
        if (rptEnd) rptEnd.value = today;
        generateReport();
    }

    async function saveBillToServer(bill) {
        if (!window._serverAvailable) {
            throw new Error('Server offline — saving locally');
        }
        const created = await apiPost('/bills', bill, { timeoutMs: 2500 });
        BILLS.push(created);
        invalidateBillsIndex();
        scheduleOfflineBillsSave();
        markPagesDirty('bills', 'customers', 'reports', 'dashboard', 'gst-billing');
        // Render only active page immediately
        renderIfPageActive(getActivePageId());
        setTimeout(async () => {
            try { await ensureCustomerExists(created.customer, created.phone); } catch(e){ console.error('ensureCustomerExists error', e); }
            updateReportStaffOptions();
            renderIfPageActive('customers');
            renderIfPageActive('reports');
            renderIfPageActive('dashboard');
        }, 0);
        return created;
    }

    async function saveCustomerToServer(data) {
        if (!window._serverAvailable) {
            if (!data.id && !data._id) data.id = 'cust_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
            CUSTOMERS.push(data);
            saveOfflineCustomers();
            renderCustomerGrid();
            queueOutboxWrite('POST', '/customers', data);
            return data;
        }
        try {
            const created = await apiPost('/customers', data, { timeoutMs: 2500 });
            CUSTOMERS.push(created);
            saveOfflineCustomers();
            renderCustomerGrid();
            return created;
        } catch(e) {
            if (!data.id && !data._id) data.id = 'cust_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
            CUSTOMERS.push(data);
            saveOfflineCustomers();
            renderCustomerGrid();
            queueOutboxWrite('POST', '/customers', data);
            return data;
        }
    }

    function saveOfflineStaff() {
        try { localStorage.setItem('fp_staff_offline', JSON.stringify(STAFF)); } catch(e) {}
    }

    function loadOfflineStaff() {
        try {
            var s = localStorage.getItem('fp_staff_offline');
            if (!s) return;
            var arr = JSON.parse(s);
            if (!Array.isArray(arr)) return;
            let dirty = false;
            arr.forEach(function(st) {
                if (!st.id && !st._id) {
                    st.id = 'staff_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
                    dirty = true;
                }
                if (!STAFF.find(function(ex) { return (ex.email || '').toLowerCase() === (st.email || '').toLowerCase(); })) {
                    STAFF.push(st);
                }
            });
            if (dirty) {
                saveOfflineStaff();
            }
        } catch(e) {}
    }

    async function saveStaffToServer(data) {
        try {
            const created = await apiPost('/staff', data);
            STAFF.push(created);
        } catch(e) {
            if (!data.id && !data._id) {
                data.id = 'staff_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
            }
            STAFF.push(data);
        }
        saveOfflineStaff();
        renderStaffGrid();
        return data;
    }

    async function saveExpenseToServer(entry) {
        const created = await apiPost('/expenses', entry);
        EXPENSE_ENTRIES.push(created);
        syncExpenseViews();
        return created;
    }

    function saveOfflineBill(bill) {
        try {
            const s = localStorage.getItem('fp_bills_offline');
            const arr = s ? JSON.parse(s) : [];
            arr.push(bill);
            localStorage.setItem('fp_bills_offline', JSON.stringify(arr));
        } catch (e) { console.error('saveOfflineBill', e); }
    }

    function saveOfflineExpense(entry) {
        try {
            const s = localStorage.getItem('fp_expenses_offline');
            const arr = s ? JSON.parse(s) : [];
            arr.push(entry);
            localStorage.setItem('fp_expenses_offline', JSON.stringify(arr));
        } catch (e) { console.error('saveOfflineExpense', e); }
    }

    function loadOfflineExpenses() {
        try {
            const s = localStorage.getItem('fp_expenses_offline');
            if (!s) return;
            const arr = JSON.parse(s);
            if (!Array.isArray(arr)) return;
            let dirty = false;
            arr.forEach(en => {
                en._offline = true;
                if (!en.id && !en._id) {
                    en.id = 'exp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
                    dirty = true;
                }
                EXPENSE_ENTRIES.push(en);
            });
            if (dirty) {
                localStorage.setItem('fp_expenses_offline', JSON.stringify(arr));
            }
        } catch (e) { console.error('loadOfflineExpenses', e); }
    }

    let _offlineBillsSaveTimer = null;
    function scheduleOfflineBillsSave() {
        if (_offlineBillsSaveTimer) clearTimeout(_offlineBillsSaveTimer);
        _offlineBillsSaveTimer = setTimeout(() => {
            _offlineBillsSaveTimer = null;
            saveOfflineBills();
        }, 150);
    }

    function saveOfflineBills() {
        try {
            localStorage.setItem('fp_bills_offline', JSON.stringify(BILLS));
        } catch (e) { console.error('saveOfflineBills', e); }
    }

    function flushPendingOfflineBillsSave() {
        if (_offlineBillsSaveTimer) {
            clearTimeout(_offlineBillsSaveTimer);
            _offlineBillsSaveTimer = null;
            saveOfflineBills();
        }
    }
    window.addEventListener('pagehide', flushPendingOfflineBillsSave);
    window.addEventListener('beforeunload', flushPendingOfflineBillsSave);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) flushPendingOfflineBillsSave();
    });

    function loadOfflineBills(serverBillsLoaded) {
        try {
            const existingInvs = new Set(BILLS.map(b => b.inv));
            let mergedAny = false;
            const keys = ['fp_bills_offline', 'fp_bills', 'fp_bills_backup'];
            keys.forEach(k => {
                const s = localStorage.getItem(k);
                if (!s) return;
                const arr = JSON.parse(s);
                if (!Array.isArray(arr)) return;
                arr.forEach(b => {
                    if (b && b.inv && !existingInvs.has(b.inv)) {
                        existingInvs.add(b.inv);
                        BILLS.push(b);
                        mergedAny = true;
                    }
                });
            });
            if (mergedAny) invalidateBillsIndex();
            // Only serialize full offline snapshot when server delivered fresh bills or offline entries merged
            if (serverBillsLoaded || mergedAny) scheduleOfflineBillsSave();
        } catch (e) { console.error('loadOfflineBills', e); }
    }

    function saveOfflineCustomers() {
        try {
            localStorage.setItem('fp_customers_offline', JSON.stringify(CUSTOMERS));
        } catch (e) { console.error('saveOfflineCustomers', e); }
    }

    function loadOfflineCustomers() {
        try {
            const s = localStorage.getItem('fp_customers_offline');
            if (!s) return;
            const arr = JSON.parse(s);
            if (!Array.isArray(arr)) return;
            const existingNames = new Set(CUSTOMERS.map(c => (c.name || '').toLowerCase()));
            let dirty = false;
            arr.forEach(c => {
                if (!c.id && !c._id) {
                    c.id = 'cust_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
                    dirty = true;
                }
                const key = (c.name || '').toLowerCase();
                if (!existingNames.has(key)) {
                    existingNames.add(key);
                    CUSTOMERS.push(c);
                }
            });
            if (dirty) {
                saveOfflineCustomers();
            }
        } catch (e) { console.error('loadOfflineCustomers', e); }
    }

    async function ensureCustomerExists(name, phone) {
        if (!name) return;
        var nameMatch = CUSTOMERS.filter(c => (c.name || '').toLowerCase() === (name || '').toLowerCase());
        var exists = null;
        if (phone) {
            exists = nameMatch.find(c => (c.phone || '').replace(/\s/g,'') === phone.replace(/\s/g,''));
            if (!exists && nameMatch.length) {
                exists = nameMatch.find(c => !c.phone);
                if (exists) {
                    exists.phone = phone;
                    saveOfflineCustomers();
                    if (exists._id || exists.id) {
                        syncWrite('PUT', '/customers/' + (exists._id || exists.id), { phone: phone });
                    }
                }
            }
        } else {
            exists = nameMatch[0] || null;
        }
        if (exists) return exists;
        const newCust = stampRecord({ name: name, phone: phone || '' });
        newCust.id = 'cust_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        try {
            const created = await saveCustomerToServer(newCust);
            saveOfflineCustomers();
            return created;
        } catch (e) {
            try {
                CUSTOMERS.push(newCust);
                saveOfflineCustomers();
                renderCustomerGrid();
                return newCust;
            } catch (e2) { console.error('ensureCustomerExists fallback failed', e2); }
        }
    }

    function addBill(b) {
        BILLS.push(b);
        invalidateBillsIndex();
        if (b._offline) saveOfflineBill(b);
        else scheduleOfflineBillsSave();
        // Ensure customer exists locally (non-blocking)
        ensureCustomerExists(b.customer, b.phone).then(() => {
            renderIfPageActive('customers');
        }).catch(e => { console.error('ensureCustomerExists error', e); });
        markPagesDirty('bills', 'reports', 'dashboard', 'gst-billing');
        renderIfPageActive('bills');
        renderIfPageActive('reports');
        updateReportStaffOptions();
        renderIfPageActive('dashboard');
    }

    let customersCurrentPage = 1;
    const CUSTOMERS_PAGE_SIZE = 24;

    function buildCustomerCard(customer) {
        const bills = getBillsForCustomer(customer.name, customer.phone);
        let lifetime = 0;
        let outstanding = 0;
        let latestBill = null;
        let latestTs = -Infinity;
        for (let i = 0; i < bills.length; i++) {
            const bill = bills[i];
            const t = parseFloat(bill.total) || 0;
            const p = parseFloat(bill.paid) || 0;
            lifetime += t;
            if (t - p > 0) outstanding += (t - p);
            const ts = bill.date ? new Date(bill.date).getTime() : NaN;
            if (!latestBill || (!isNaN(ts) && ts > latestTs)) {
                latestBill = bill;
                if (!isNaN(ts)) latestTs = ts;
            }
        }
        const orders = bills.length;
        const last = latestBill ? formatShortDate(latestBill.date) : '—';
        const card = document.createElement('div');
        card.className = 'customer-card';
        card.dataset.cname = customer.name;
        card.dataset.cphone = customer.phone || '—';
        card.dataset.cltv = lifetime.toLocaleString('en-IN');
        card.dataset.coutstanding = outstanding.toLocaleString('en-IN');
        card.dataset.corders = orders;
        card.dataset.clast = last;
        const userSvg = sfIconHtml('user', 'w-5 h-5');
        const phoneSvg = sfIconHtml('phone', 'w-3 h-3');
        const eyeSvg = sfIconHtml('eye', 'w-3.5 h-3.5');
        card.innerHTML = `
            <div class="flex items-center gap-3 mb-4">
                <div class="customer-avatar">${userSvg}</div>
                <div>
                    <div class="font-serif font-bold text-lg">${escapeHtml(customer.name)}</div>
                    <div class="text-sm font-mono flex items-center gap-1" style="color: var(--text-muted)">
                        ${phoneSvg} ${escapeHtml(customer.phone || '—')}
                    </div>
                </div>
            </div>
            <div class="text-xs font-bold uppercase tracking-widest mb-1" style="color: var(--text-muted)">Lifetime Value</div>
            <div class="font-serif font-bold text-2xl mb-1" style="color: var(--gold-strong)">₹ ${lifetime.toLocaleString('en-IN')}</div>
            <div class="text-xs font-semibold mb-3" style="color: var(--rose-text)">Outstanding: ₹ ${outstanding.toLocaleString('en-IN')}</div>
            <div class="flex items-center justify-between text-xs" style="color: var(--text-muted)">
                <span>${orders} orders</span><span>Last: ${escapeHtml(last)}</span>
            </div>
            <button class="btn btn-primary w-full mt-4 text-sm view-profile-btn">${eyeSvg} View Profile</button>`;
        return card;
    }

    function ensureCustomerGridDelegation(grid) {
        if (!grid || grid.dataset.sfDelegated === '1') return;
        grid.dataset.sfDelegated = '1';
        grid.addEventListener('click', e => {
            const btn = e.target.closest('.view-profile-btn');
            if (!btn) return;
            const card = btn.closest('.customer-card');
            if (card) openCustomerProfile(card);
        });
    }

    function getFilteredCustomers() {
        const showArchived = document.getElementById('show-archived-customers')?.checked;
        const q = (document.getElementById('customer-search-input')?.value || '').toLowerCase().trim();
        return CUSTOMERS.filter(c => {
            if (!showArchived && c.archived) return false;
            if (!q) return true;
            const hay = `${c.name || ''} ${c.phone || ''} ${c.gst || ''} ${c.email || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }

    function renderCustomerGrid() {
        const grid = document.getElementById('customer-grid');
        if (!grid) return;
        ensureCustomerGridDelegation(grid);

        const filtered = getFilteredCustomers();
        const totalCount = filtered.length;
        const totalPages = Math.max(1, Math.ceil(totalCount / CUSTOMERS_PAGE_SIZE));
        if (customersCurrentPage > totalPages) customersCurrentPage = totalPages;
        if (customersCurrentPage < 1) customersCurrentPage = 1;

        const startIdx = (customersCurrentPage - 1) * CUSTOMERS_PAGE_SIZE;
        const pageItems = filtered.slice(startIdx, startIdx + CUSTOMERS_PAGE_SIZE);

        const infoEl = document.getElementById('customers-pagination-info');
        const indEl = document.getElementById('customers-page-indicator');
        const prevBtn = document.getElementById('customers-prev-page');
        const nextBtn = document.getElementById('customers-next-page');
        if (infoEl) {
            infoEl.textContent = totalCount
                ? `Showing ${startIdx + 1}–${startIdx + pageItems.length} of ${totalCount} customers`
                : 'Showing 0 customers';
        }
        if (indEl) indEl.textContent = `Page ${customersCurrentPage} of ${totalPages}`;
        if (prevBtn) prevBtn.disabled = customersCurrentPage <= 1;
        if (nextBtn) nextBtn.disabled = customersCurrentPage >= totalPages;

        grid.innerHTML = '';
        if (!pageItems.length) {
            grid.innerHTML = '<div class="text-center" style="color:var(--text-muted);grid-column:1/-1;padding:32px">No customers found.</div>';
        } else {
            // Prime index once in O(M) before rendering 24 cards
            getBillsCustomerMap();
            const frag = document.createDocumentFragment();
            pageItems.forEach(c => frag.appendChild(buildCustomerCard(c)));
            grid.appendChild(frag);
        }

        if (getActivePageId() === 'new-bill' || getActivePageId() === 'gst-billing') {
            if (typeof updateCustomerSuggestions === 'function') updateCustomerSuggestions();
        } else {
            DIRTY_PAGES.add('new-bill-suggestions');
        }
    }

    function buildStaffCard(staff) {
        const card = document.createElement('div');
        card.className = 'customer-card';
        const initials = (staff.name || staff.email || 'U').charAt(0).toUpperCase();
        const roleBadge = staff.role === 'admin' ? '<span class="badge badge-admin"><i data-lucide="shield" class="w-3 h-3"></i> Admin</span>' : '<span class="badge badge-staff"><i data-lucide="user" class="w-3 h-3"></i> Staff</span>';
        
        const isAdmin = document.body.classList.contains('role-admin');
        const activeBadge = (!isAdmin) ? `<span class="badge ${staff.active !== false ? 'badge-paid' : 'badge-outstanding'}">${staff.active !== false ? 'Active' : 'Inactive'}</span>` : '';
        const actionsHtml = isAdmin ? `
            <div class="flex items-center gap-2 pt-3" style="border-top: 1px solid var(--border)">
                <label class="switch"><input type="checkbox" ${staff.active !== false ? 'checked' : ''} /><span class="switch-slider"></span></label>
                <span class="text-sm font-semibold" style="color: ${staff.active !== false ? 'var(--emerald-text)' : 'var(--rose-text)'}">${staff.active !== false ? 'Active' : 'Inactive'}</span>
                <button class="btn-ghost p-1.5 rounded ml-auto staff-edit-btn admin-only-view"><i data-lucide="edit-2" class="w-4 h-4" style="color: var(--primary)"></i></button>
                <button class="btn-ghost p-1.5 rounded staff-delete-btn admin-only-view"><i data-lucide="trash-2" class="w-4 h-4" style="color: var(--rose)"></i></button>
            </div>
        ` : '';

        card.innerHTML = `
            <div class="flex items-start justify-between mb-4">
                <div class="flex items-center gap-3">
                    <div class="customer-avatar" style="background: var(--gold-soft); color: var(--gold-strong); font-weight: 700">${escapeHtml(initials)}</div>
                    <div>
                        <div class="font-serif font-bold text-lg">${escapeHtml(staff.name)}</div>
                        <div class="text-xs font-mono" style="color: var(--text-muted)">${escapeHtml(staff.email)}</div>
                    </div>
                </div>
            </div>
            <div class="flex items-center gap-2 mb-4">
                ${roleBadge}
                ${activeBadge}
            </div>
            <div class="grid grid-cols-3 gap-3 mb-4">
                <div>
                    <div class="text-xs font-bold uppercase tracking-widest" style="color: var(--text-muted)">Bills</div>
                    <div class="font-serif font-bold text-xl">${staff.stats?.bills || 0}</div>
                </div>
                <div>
                    <div class="text-xs font-bold uppercase tracking-widest" style="color: var(--text-muted)">Counter</div>
                    <div class="font-serif font-bold text-xl" style="color: var(--coral-text)">${staff.stats?.counter || 0}</div>
                </div>
                <div>
                    <div class="text-xs font-bold uppercase tracking-widest" style="color: var(--text-muted)">Normal</div>
                    <div class="font-serif font-bold text-xl" style="color: var(--primary)">${staff.stats?.normal || 0}</div>
                </div>
            </div>
            <div class="grid grid-cols-2 gap-3 mb-4 pt-3" style="border-top: 1px solid var(--border)">
                <div>
                    <div class="text-xs font-bold uppercase tracking-widest" style="color: var(--text-muted)">Revenue Generated</div>
                    <div class="font-serif font-bold text-xl mt-0.5" style="color: var(--gold-strong)">₹ ${staff.stats?.revenue?.toLocaleString('en-IN') || 0}</div>
                </div>
                <div>
                    <div class="text-xs font-bold uppercase tracking-widest" style="color: var(--text-muted)">Last Active</div>
                    <div class="font-serif font-bold text-base mt-0.5" style="color: var(--emerald-text)">${staff.lastActive || 'Just now'}</div>
                </div>
            </div>
            ${actionsHtml}`;

        card.querySelector('.staff-edit-btn')?.addEventListener('click', () => openEditStaffModal(staff));
        card.querySelector('.staff-delete-btn')?.addEventListener('click', () => deleteStaffMember(staff));
        const toggle = card.querySelector('input[type="checkbox"]');
        toggle?.addEventListener('change', async () => {
            staff.active = toggle.checked;
            saveOfflineStaff();
            await syncWrite('PUT', '/staff/' + (staff._id || staff.id), { active: staff.active });
            renderStaffGrid();
        });
        return card;
    }

    function openEditStaffModal(staff) {
        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Edit Staff</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Update staff account details</div>
            <div class="space-y-4">
                <div><label class="label">Full Name <span style="color:var(--rose)">*</span></label>
                    <input class="input" id="es-name" value="${escapeHtml(staff.name || '')}" /></div>
                <div><label class="label">Email</label>
                    <input class="input" id="es-email" value="${escapeHtml(staff.email || '')}" /></div>
                <div><label class="label">Role</label>
                    <select class="select" id="es-role">
                        <option value="staff" ${staff.role === 'staff' ? 'selected' : ''}>Staff</option>
                        <option value="admin" ${staff.role === 'admin' ? 'selected' : ''}>Admin</option>
                    </select></div>
                <div><label class="label">New Password (leave blank to keep current)</label>
                    <input class="input" id="es-pass" type="password" placeholder="••••••••" /></div>
                <button class="btn btn-primary w-full mt-2" onclick="saveEditStaff('${escapeJsAttr(staff.email)}')"><i data-lucide="check" class="w-4 h-4"></i> Save Changes</button>
            </div>
        `);
    }

    window.saveEditStaff = async function(originalEmail) {
        var match = STAFF.find(s => (s.email || '').toLowerCase() === (originalEmail || '').toLowerCase());
        if (!match) { toast('Staff not found', 'alert-circle'); return; }
        var name = document.getElementById('es-name')?.value.trim();
        var email = document.getElementById('es-email')?.value.trim();
        var role = document.getElementById('es-role')?.value || 'staff';
        var pass = document.getElementById('es-pass')?.value.trim();
        if (!name) { toast('Name is required', 'alert-circle'); return; }
        match.name = name;
        match.email = email;
        match.role = role;
        if (pass) match.password = pass;

        saveOfflineStaff();
        await syncWrite('PUT', '/staff/' + (match._id || match.id), {
            name: match.name,
            email: match.email,
            role: match.role,
            ...(pass ? { password: match.password } : {})
        });

        renderStaffGrid();
        document.getElementById('modalOverlay').style.display = 'none';
        toast('Staff "' + name + '" updated', 'check-circle');
        logActivity('Staff Updated', 'Updated <strong>' + name + '</strong> account details');
    };

    async function deleteStaffMember(staff) {
        if (!confirm('Delete staff member "' + staff.name + '"?')) return;

        await syncWrite('DELETE', '/staff/' + (staff._id || staff.id));

        var idx = STAFF.indexOf(staff);
        if (idx !== -1) {
            STAFF.splice(idx, 1);
            saveOfflineStaff();
            renderStaffGrid();
            toast('"' + staff.name + '" deleted', 'check-circle');
            logActivity('Staff Deleted', 'Removed <strong>' + staff.name + '</strong> from staff');
        }
    }

    function renderStaffGrid() {
        const usersPanel = document.getElementById('staff-panel-users');
        if (!usersPanel) return;
        usersPanel.innerHTML = '<div class="grid grid-cols-2 gap-4" id="staff-users-grid"></div>';
        const grid = usersPanel.querySelector('#staff-users-grid');
        if (!grid) return;
        if (!STAFF.length) {
            grid.innerHTML = '<div class="text-center" style="color:var(--text-muted);grid-column:1/-1;padding:32px">No staff users yet.</div>';
            return;
        }
        STAFF.forEach(user => grid.appendChild(buildStaffCard(user)));
        try { if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [grid] }); } catch (e) { console.error('lucide.createIcons scoped pass failed', e); }
    }

    function updateReportStaffOptions() {
        var sel = document.getElementById('rpt-staff');
        if (!sel) return;
        var current = sel.value || 'all';
        sel.innerHTML = '<option value="all">All</option>';
        var names = new Set();
        STAFF.forEach(function(s) { if (s.name) names.add(s.name); });
        BILLS.forEach(function(b) { if (b.createdBy) names.add(b.createdBy); });
        names.forEach(function(name) {
            var opt = document.createElement('option');
            opt.value = name.toLowerCase();
            opt.textContent = name;
            sel.appendChild(opt);
        });
        sel.value = current;
        var actSel = document.getElementById('activity-filter-staff');
        if (actSel) {
            var actCurrent = actSel.value || '';
            actSel.innerHTML = '<option value="">All Staff</option>';
            names.forEach(function(name) {
                var opt = document.createElement('option');
                opt.value = name;
                opt.textContent = name;
                actSel.appendChild(opt);
            });
            actSel.value = actCurrent;
        }
    }

    function resetNewBillForm() {
        // Clear edit mode state
        EDIT_BILL_ID = null;
        // Fresh idempotency key for the next create attempt
        newBillClientRequestId = generateClientRequestId();
        const genBtn = document.getElementById('generateBillBtn');
        if (genBtn) {
            genBtn.innerHTML = '<i data-lucide="save" class="w-5 h-5"></i> Generate Bill';
            lucide.createIcons({ nodes: [genBtn] });
        }
        const editBanner = document.getElementById('edit-mode-banner');
        if (editBanner) editBanner.style.display = 'none';

        const fields = ['custName','custPhone','shipTo','billTo','billingNotes'];
        fields.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        const billDateEl = document.getElementById('billDate'); if (billDateEl) billDateEl.value = localDateStr(new Date());
        const overrideSel = document.getElementById('billReportTypeOverride'); if (overrideSel) overrideSel.value = 'auto';
        const discount = document.getElementById('discountInput'); if (discount) discount.value = '0';
        // Always use the GST value from Settings (CGST + SGST) — never hardcode
        const gst = document.getElementById('gstInput'); if (gst) gst.value = (typeof getStoreGstInfo === 'function') ? getStoreGstInfo().percent : 18;
        document.getElementById('paidInput') && (document.getElementById('paidInput').value = '');
        document.getElementById('cashPaidInput') && (document.getElementById('cashPaidInput').value = '');
        document.getElementById('onlinePaidInput') && (document.getElementById('onlinePaidInput').value = '');
        document.querySelectorAll('#paymentModePills button').forEach(btn => btn.classList.toggle('active', btn.dataset.payment === 'single'));
        updatePaymentModeFields();
        const container = document.getElementById('lineItemsContainer');
        if (container) {
            container.innerHTML = '';
            const defaultRows = [
                {name:'',qty:'',price:'',unit:''}
            ];
            defaultRows.forEach((item, index) => {
                const row = buildLineItemRow(item.name, item.qty, item.price, item.unit);
                container.appendChild(row);
            });
            updateLineItemNumbers();
        }
        recalcSummary();
    }

    /* ============================================================
       EDIT BILL ENGINE
       EDIT_BILL_ID: null = create mode, 'INV-XXXXX' = edit mode
    ============================================================ */
    let EDIT_BILL_ID = null;

    /** Shared helper: refresh only visible view after any bill mutation (lazy-mark hidden pages) */
    function refreshAllViews() {
        invalidateBillsIndex();
        markPagesDirty('bills', 'reports', 'customers', 'dashboard', 'inventory', 'gst-billing');
        renderIfPageActive(getActivePageId());
        if (currentCustomerData) {
            refreshProfileStats();
            renderCustomerBills();
            renderLedger();
        }
    }

    /** PUT updated bill to server; queues for retry if the write fails or is offline */
    async function updateBillOnServer(inv, updatedBill) {
        return syncWrite('PUT', '/bills/' + encodeURIComponent(inv), updatedBill);
    }

    /**
     * Open an existing bill in edit mode.
     * Pre-fills the billing form and sets EDIT_BILL_ID.
     */
    window.openEditBill = function(invId) {
        const bill = BILLS.find(b => b.inv === invId)
                  || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) { toast('Bill not found', 'alert-circle'); return; }

        // Full live bill from BILLS array (has all fields)
        const liveBill = BILLS.find(b => b.inv === invId) || bill;

        if (liveBill.type === 'GST' && isWebMode()) {
            toast('Edit GST bills in the desktop app', 'alert-circle');
            return;
        }

        // Close any open modal first
        if (typeof closeModal === 'function') closeModal();

        if (liveBill.type === 'GST') {
            window.openEditGstBill(invId);
            return;
        }

        // Navigate to billing page
        goto('new-bill');

        // Small delay so DOM is visible before we populate
        setTimeout(() => {
            // Reset to clean state (this also clears any prior EDIT_BILL_ID)
            resetNewBillForm();

            // Set edit mode AFTER reset
            EDIT_BILL_ID = invId;

            // Show edit banner
            const editBanner = document.getElementById('edit-mode-banner');
            if (editBanner) { editBanner.style.display = 'flex'; }
            const editInvId = document.getElementById('edit-mode-inv-id');
            if (editInvId) editInvId.textContent = invId;

            // Switch button label
            const genBtn = document.getElementById('generateBillBtn');
            if (genBtn) {
                genBtn.innerHTML = '<i data-lucide="save" class="w-5 h-5"></i> Save Changes';
                lucide.createIcons({ nodes: [genBtn] });
            }

            // --- Populate customer fields ---
            const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
            setVal('custName',     liveBill.customer);
            setVal('custPhone',    liveBill.phone);
            setVal('shipTo',       liveBill.shipTo);
            setVal('billTo',       liveBill.billTo);
            setVal('billingNotes', liveBill.notes || '');
            setVal('billDate',     liveBill.date || localDateStr(new Date()));
            setVal('discountInput', liveBill.discountAmount || liveBill.discount || 0);
            setVal('gstInput',     liveBill.gstPercent || liveBill.gst_percent || (typeof getStoreGstInfo === 'function' ? getStoreGstInfo().percent : 18));

            // --- Populate payment fields ---
            const paid = parseFloat(liveBill.paid) || 0;
            setVal('paidInput', paid);
            setVal('cashPaidInput', 0);
            setVal('onlinePaidInput', 0);

            // --- Populate line items ---
            const container = document.getElementById('lineItemsContainer');
            if (container) {
                container.innerHTML = '';
                let parsedItems = liveBill.items || [];
                if (typeof parsedItems === 'string') {
                    try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
                }
                if (!parsedItems.length) parsedItems = [{ name: '', qty: '', price: '', unit: '', report_type_override: 'auto' }];
                parsedItems.forEach(item => {
                    const row = buildLineItemRow(
                        item.name || '',
                        (item.qty === undefined || item.qty === null || item.qty === '') ? '' : item.qty,
                        (item.price === undefined || item.price === null || item.price === '') ? '' : item.price,
                        item.unit  || '',
                        item.report_type_override || item.reportTypeOverride || 'auto'
                    );
                    if (item.name) row.dataset.keepPrice = '1';
                    container.appendChild(row);
                });
                updateLineItemNumbers();
            }

            recalcSummary();
            if (typeof lucide !== 'undefined') {
                const newBillPage = document.getElementById('page-new-bill');
                if (newBillPage) lucide.createIcons({ nodes: [newBillPage] });
            }
            toast('Editing ' + invId + ' — make changes and click Save Changes', 'pencil');
        }, 80);
    };

    /** Cancel edit — reset form and go back to Bills */
    window.cancelEditBill = function() {
        EDIT_BILL_ID = null;
        resetNewBillForm();
        goto('bills');
        toast('Edit cancelled', 'x-circle');
    };

    /**
     * Save an edited bill — called when generateBillBtn is clicked in edit mode.
     * Preserves inv, createdBy, createdAt. Date is editable via the Bill Date field.
     * Handles inventory: restore original → deduct updated.
     */
    async function saveEditedBill() {
        const custName = document.getElementById('custName')?.value?.trim();
        const custPhone = document.getElementById('custPhone')?.value?.trim();
        const shipTo = document.getElementById('shipTo')?.value?.trim();
        const billTo = document.getElementById('billTo')?.value?.trim();
        const notes = document.getElementById('billingNotes')?.value?.trim();

        if (!custName) { toast('Please enter customer name', 'alert-circle'); return; }

        // Find original bill
        const originalBillIdx = BILLS.findIndex(b => b.inv === EDIT_BILL_ID);
        if (originalBillIdx === -1) { toast('Original bill not found', 'alert-circle'); return; }
        const originalBill = BILLS[originalBillIdx];

        // Read all line items
        const items = readLineItemsFromDOM();
        if (!items) return;

        const subtotal = parseFloat((document.getElementById('previewSubtotal')?.textContent || '').replace(/[^0-9.-]+/g,'')) || 0;
        const gstPercent = parseFloat(document.getElementById('gstInput')?.value) || 0;
        const gstAmount = parseFloat((document.getElementById('previewGst')?.textContent || '').replace(/[^0-9.-]+/g,'')) || 0;
        const total = parseFloat((document.getElementById('previewTotal')?.textContent || '').replace(/[^0-9.-]+/g,'')) || (subtotal + gstAmount);
        const discount = parseFloat(document.getElementById('discountInput')?.value) || 0;
        
        // Determine overall bill type: 'Counter' if any item is counter, else 'Normal'
        let type = 'Normal';
        const hasCounter = items.some(i => {
            const ov = i.report_type_override || i.reportTypeOverride || 'auto';
            if (ov === 'counter') return true;
            if (ov === 'normal') return false;
            return isCounterItem(i.name);
        });
        if (hasCounter) type = 'Counter';

        const paidInfo = getTotalPaid();
        const paid = paidInfo.total;
        const status = paid >= total ? 'Paid' : (paid > 0 ? 'Partial' : 'Outstanding');

        const details = getBillSheetDetails(items);
        const billDateVal = document.getElementById('billDate')?.value || originalBill.date;
        // Build updated bill — preserve all original metadata
        const updatedBill = Object.assign({}, originalBill, {
            customer: custName,
            phone: custPhone,
            shipTo,
            billTo,
            notes,
            date: billDateVal,
            items,
            subtotal,
            discountAmount: discount,
            gst: gstAmount,
            gstPercent,
            total,
            paid,
            status,
            type,
            printing_type: details.printing_type,
            sheet_quantity: details.sheet_quantity,
            calculated_sheet_count: details.calculated_sheet_count,
            calculatedSheetCount: details.calculated_sheet_count,
            report_type_override: 'auto',
            reportTypeOverride: 'auto'
        });
        // Stamp update fields without overwriting creation fields
        stampRecord(updatedBill, true);

        // --- Inventory: restore original, then deduct updated ---
        if (typeof window.restoreInventoryFromBill === 'function') {
            window.restoreInventoryFromBill(originalBill.items || []);
        }
        if (typeof window.deductInventoryFromBill === 'function') {
            window.deductInventoryFromBill(items);
        }

        // --- Update BILLS array in-place ---
        BILLS[originalBillIdx] = updatedBill;

        // --- Persist ---
        try {
            await updateBillOnServer(EDIT_BILL_ID, updatedBill);
        } catch(e) {
            console.error('saveEditedBill persist error:', e);
        }

        // If the bill was originally offline, keep it marked so
        if (originalBill._offline) {
            updatedBill._offline = true;
            try {
                localStorage.setItem('fp_bills_offline',
                    JSON.stringify(BILLS.filter(b => b._offline)));
            } catch(e) {}
        }

        // Capture inv before reset clears it
        const savedInv = EDIT_BILL_ID;

        // --- Reset form ---
        resetNewBillForm(); // also clears EDIT_BILL_ID

        // --- Refresh all views ---
        refreshAllViews();

        // --- Log activity ---
        logActivity('Bill Edited', 'Updated <span class="font-mono font-bold" style="color:var(--primary)">' + savedInv + '</span> for ' + custName + ' · ₹ ' + Math.round(total).toLocaleString('en-IN'));

        // --- Items HTML for modal ---
        const itemsHtml = items.map(item => {
            const detail = `${item.qty || 0} ${item.unit || ''} × ₹${(item.price || 0).toLocaleString('en-IN')} = ₹${(item.amount || 0).toLocaleString('en-IN')}`;
            return `<div class="flex justify-between items-center py-1 text-sm border-b border-gray-100 last:border-b-0" style="border-color:var(--border)">
                        <span class="font-medium">${item.name}</span>
                        <span class="tabular-nums text-xs" style="color:var(--text-muted)">${detail}</span>
                    </div>`;
        }).join('');

        const totalText = document.getElementById('previewTotal')?.textContent || ('₹ ' + total.toLocaleString('en-IN'));

        // --- Success modal ---
        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Bill Updated!</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Changes saved to invoice <span class="font-mono font-bold" style="color:var(--primary)">${savedInv}</span></div>
            <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice #</span><span class="font-mono font-bold" style="color:var(--primary)">${savedInv}</span></div>
                <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Customer</span><span class="font-semibold">${custName}</span></div>
                <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Contact</span><span class="font-mono">${custPhone || '—'}</span></div>
                <div class="mt-3 pt-3 border-t" style="border-color:var(--border)">
                    <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Items</div>
                    <div class="max-h-36 overflow-y-auto space-y-1 pr-1">${itemsHtml || '<div class="text-xs" style="color:var(--text-subtle)">No items</div>'}</div>
                </div>
                <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">${totalText}</span></div>
            </div>
            <div class="grid grid-cols-2 gap-2 mb-3">
                <button class="btn btn-secondary text-sm" onclick="window.printBillByInvoice('${savedInv}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print</button>
                <button class="btn btn-secondary text-sm" onclick="window.downloadBillPDF('${savedInv}');closeModal()"><i data-lucide="download" class="w-4 h-4"></i> PDF</button>
            </div>
            <button class="btn btn-primary w-full" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
        `);
        toast('Bill ' + savedInv + ' updated', 'check-circle');
    }

    // Loads server + offline-cached data and renders every view. Shared by
    // initializeApp (session restored via a still-valid cookie) and
    // loginSuccess (fresh interactive login) so both paths populate the app
    // the same way.
    async function loadAppData() {
        const serverBillsLoaded = await loadServerData();
        invalidateBillsIndex();
        // load any locally-saved offline bills to merge with server data
        loadOfflineBills(serverBillsLoaded);
        // load any offline-saved customers, staff, and activity log
        loadOfflineCustomers();
        loadOfflineStaff();
        loadActivityLog();
        // load any offline-saved expenses
        loadOfflineExpenses();

        // Mark all views dirty, then render ONLY the active landing page cleanly
        markPagesDirty();
        DIRTY_PAGES.add('new-bill-suggestions');

        updateReportStaffOptions();

        // Load settings and inventory data
        if (typeof loadShortcutItems === 'function') await loadShortcutItems();
        if (typeof loadDropdownSettings === 'function') await loadDropdownSettings();
        if (typeof loadPricingSettings === 'function') await loadPricingSettings();
        if (typeof updateGstUnitsDatalist === 'function') updateGstUnitsDatalist();
        if (typeof loadInventoryData === 'function') loadInventoryData();
        if (typeof updatePOSDatalist === 'function') updatePOSDatalist();

        const targetPage = localStorage.getItem('fp_active_page') || 'dashboard';
        renderPageContent(targetPage);
        seedInitialSyncHashes();
        if (!LOGO_BASE64) setTimeout(() => { ensureLogoBase64(); }, 1500);
        if (window.SFVendorLoader && navigator.onLine !== false) {
            setTimeout(() => { window.SFVendorLoader.ensurePdfLibs({ silent: true }).catch(() => {}); }, 5000);
        }
    }

    function computeSyncSnapshotHash(customers, staff, expenses, inventory, activity, storeSettings, payments) {
        return JSON.stringify({
            customers: (customers || []).map(c => ({ id: c._id || c.id, updated: c.updatedAt || '' })),
            staff: (staff || []).map(s => ({ id: s._id || s.id, updated: s.updatedAt || '' })),
            expenses: (expenses || []).map(e => ({ id: e._id || e.id, updated: e.updatedAt || '' })),
            inventory: (inventory || []).map(i => ({ id: i._id || i.id, qty: i.qty, updated: i.updatedAt || '' })),
            activity: (activity || []).map(a => ({ id: a._id || a.id, updated: a.updatedAt || a.createdAt || '' })),
            settings: storeSettings ? (storeSettings.updatedAt || JSON.stringify(storeSettings)) : '',
            payments: (payments || []).map(p => ({ id: p._id || p.id, updated: p.updatedAt || '' }))
        });
    }

    function seedInitialSyncHashes() {
        const allPayments = Object.values(window.CUSTOMER_PAYMENTS || {}).flat();
        lastSyncHash = computeSyncSnapshotHash(CUSTOMERS, STAFF, EXPENSE_ENTRIES, INVENTORY_ITEMS, ACTIVITY_LOG, STORE_SETTINGS, allPayments);
        lastBillsHash = JSON.stringify(BILLS.map(b => ({ inv: b.inv, updated: b.updatedAt || b.lastUpdatedAt || '' })));
    }

    async function initializeApp() {
        // Restore the session from the httpOnly auth cookie, if still valid,
        // instead of trusting anything client-side. No cookie / an expired
        // one means GET /api/me 401s and the login page (shown by default) stays up.
        let user = null;
        try {
            user = await apiGet('/me', { timeoutMs: 5000 });
        } catch (e) {
            user = null;
        }

        if (user) {
            await loginSuccess(user);
        }

        // Start auto-sync polling loop
        startAutoSync();
    }

    function renderActivePageViews() {
        markPagesDirty();
        DIRTY_PAGES.add('new-bill-suggestions');
        const activePage = getActivePageId();
        renderPageContent(activePage);

        if (currentCustomerData) {
            currentCustomerData.payments = window.CUSTOMER_PAYMENTS[currentCustomerData.name] || [];
            refreshProfileStats();
            renderCustomerBills();
            renderLedger();
        }

        updateReportStaffOptions();
        if (typeof updatePOSDatalist === 'function') updatePOSDatalist();
    }

    let lastSyncHash = '';
    let lastBillsHash = '';
    let lastServerStateHashes = null;
    let syncCycleCounter = 0;
    let isAutoSyncing = false;
    function startAutoSync() {
        // Tracked so visibilitychange / online events can trigger an immediate cycle without
        // leaving the previously-scheduled one to also fire later and spawn a
        // second, parallel polling chain.
        let pendingTimer = null;
        const scheduleNext = (delay) => {
            if (pendingTimer) clearTimeout(pendingTimer);
            pendingTimer = setTimeout(runCycle, delay);
        };

        const runFullReconciliation = async (webMode, isAdmin, syncTimeout, billsTimeout) => {
            const billsPath = billsCursor ? '/bills?since=' + encodeURIComponent(billsCursor) : '/bills?withCursor=1';
            const knownBillIds = new Set(BILLS.filter(b => b._id).map(b => String(b._id)));
            const [billsRes, customers, staff, expenses, inventory, activity, storeSettings, payments, pricing] = await Promise.all([
                apiGet(billsPath, billsTimeout).catch(() => null),
                apiGet('/customers', syncTimeout).catch(() => null),
                (webMode || !isAdmin) ? Promise.resolve(null) : apiGet('/staff', syncTimeout).catch(() => null),
                webMode ? Promise.resolve(null) : apiGet('/expenses', syncTimeout).catch(() => null),
                webMode ? Promise.resolve(null) : apiGet('/inventory', syncTimeout).catch(() => null),
                webMode ? Promise.resolve(null) : apiGet('/activity', syncTimeout).catch(() => null),
                apiGet('/settings/store_settings', syncTimeout).catch(() => null),
                apiGet('/payments', syncTimeout).catch(() => null),
                apiGet('/settings/pricing_db', syncTimeout).catch(() => null)
            ]);
            const bills = billsFrom(billsRes);
            const serverOk = Array.isArray(bills) || Array.isArray(customers);
            if (!serverOk) return false;

            if (pricing && typeof window.applyPricingSettings === 'function') window.applyPricingSettings(pricing);
            let billsChanged = false;
            if (bills) {
                if (Array.isArray(billsRes.ids)) {
                    billsChanged = mergeBillChanges(bills, billsRes.ids, knownBillIds);
                } else {
                    const billsHash = JSON.stringify(bills.map(b => ({ inv: b.inv, updated: b.updatedAt || b.lastUpdatedAt || '' })));
                    if (billsHash !== lastBillsHash) { BILLS.length = 0; BILLS.push(...bills); invalidateBillsIndex(); billsChanged = true; }
                    lastBillsHash = billsHash;
                }
                if (billsRes.nextSince) billsCursor = billsRes.nextSince;
            }
            const currentHash = computeSyncSnapshotHash(customers, staff, expenses, inventory, activity, storeSettings, payments);
            if (lastSyncHash !== currentHash) {
                if (Array.isArray(customers)) { CUSTOMERS.length = 0; CUSTOMERS.push(...customers); saveOfflineCustomers(); }
                if (Array.isArray(staff)) { STAFF.length = 0; STAFF.push(...staff); saveOfflineStaff(); }
                if (Array.isArray(expenses)) { EXPENSE_ENTRIES.length = 0; EXPENSE_ENTRIES.push(...expenses); }
                if (Array.isArray(payments)) {
                    window.CUSTOMER_PAYMENTS = groupPaymentsByCustomer(payments);
                    try { localStorage.setItem('fp_customer_payments', JSON.stringify(window.CUSTOMER_PAYMENTS)); } catch(e) {}
                }
                if (storeSettings) { STORE_SETTINGS = { ...STORE_SETTINGS, ...storeSettings }; populateSettingsUI(); }
                if (Array.isArray(inventory)) { INVENTORY_ITEMS.length = 0; INVENTORY_ITEMS.push(...inventory); }
                if (Array.isArray(activity) && activity.length) { ACTIVITY_LOG.length = 0; ACTIVITY_LOG.push(...activity); }
            }
            if (billsChanged || lastSyncHash !== currentHash) renderActivePageViews();
            lastSyncHash = currentHash;
            return true;
        };

        const runCycle = async (opts = {}) => {
            if (isAutoSyncing) return;
            // Nothing to sync while logged out — and every /api/* call would
            // just 401 — so skip the cycle entirely until a session exists.
            if (!CURRENT_USER) {
                scheduleNext(10000);
                return;
            }
            // Skip while the tab is in the background — nothing is watching it,
            // and it just burns battery/data. visibilitychange (below) runs a
            // cycle immediately when the tab comes back, so nothing is missed.
            if (document.hidden && !opts.force) {
                scheduleNext(20000);
                return;
            }
            isAutoSyncing = true;
            try {
                // Drain any writes that failed earlier (or were made while offline)
                const replayedOutbox = await flushOutbox();
                const syncTimeout = { timeoutMs: 8000 };
                const billsTimeout = { timeoutMs: 45000 };
                const webMode = isWebMode();
                const isAdmin = CURRENT_USER.role === 'admin';

                syncCycleCounter++;
                const forceFull = Boolean(opts.forceFull) || !window._serverAvailable || (syncCycleCounter % 10 === 0);

                // Fast path: 1 lightweight /api/sync/state digest check (~400 bytes)
                const syncState = await apiGet('/sync/state' + (webMode ? '?webMode=1' : ''), syncTimeout).catch(() => null);

                if (syncState && typeof syncState === 'object' && !syncState.error && lastServerStateHashes && !forceFull) {
                    if (!window._serverAvailable) {
                        window._serverAvailable = true;
                        console.log('Server connection restored!');
                    }

                    const prev = lastServerStateHashes;
                    const changed = {
                        bills: replayedOutbox || syncState.bills !== prev.bills,
                        customers: syncState.customers !== prev.customers,
                        payments: syncState.payments !== prev.payments,
                        storeSettings: syncState.storeSettings !== prev.storeSettings,
                        pricing: syncState.pricing !== prev.pricing,
                        staff: !webMode && isAdmin && syncState.staff !== undefined && syncState.staff !== prev.staff,
                        expenses: !webMode && syncState.expenses !== undefined && syncState.expenses !== prev.expenses,
                        inventory: !webMode && syncState.inventory !== undefined && syncState.inventory !== prev.inventory,
                        activity: !webMode && syncState.activity !== undefined && syncState.activity !== prev.activity
                    };

                    const anyChanged = Object.values(changed).some(Boolean);
                    if (anyChanged) {
                        const billsPath = billsCursor ? '/bills?since=' + encodeURIComponent(billsCursor) : '/bills?withCursor=1';
                        const knownBillIds = new Set(BILLS.filter(b => b._id).map(b => String(b._id)));
                        const [billsRes, customers, staff, expenses, inventory, activity, storeSettings, payments, pricing] = await Promise.all([
                            changed.bills ? apiGet(billsPath, billsTimeout).catch(() => null) : Promise.resolve(null),
                            changed.customers ? apiGet('/customers', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.staff ? apiGet('/staff', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.expenses ? apiGet('/expenses', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.inventory ? apiGet('/inventory', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.activity ? apiGet('/activity', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.storeSettings ? apiGet('/settings/store_settings', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.payments ? apiGet('/payments', syncTimeout).catch(() => null) : Promise.resolve(null),
                            changed.pricing ? apiGet('/settings/pricing_db', syncTimeout).catch(() => null) : Promise.resolve(null)
                        ]);

                        let shouldRender = false;
                        const bills = billsFrom(billsRes);
                        if (bills) {
                            if (Array.isArray(billsRes.ids)) {
                                if (mergeBillChanges(bills, billsRes.ids, knownBillIds)) shouldRender = true;
                            } else {
                                const billsHash = JSON.stringify(bills.map(b => ({ inv: b.inv, updated: b.updatedAt || b.lastUpdatedAt || '' })));
                                if (billsHash !== lastBillsHash) { BILLS.length = 0; BILLS.push(...bills); invalidateBillsIndex(); shouldRender = true; }
                                lastBillsHash = billsHash;
                            }
                            if (billsRes.nextSince) billsCursor = billsRes.nextSince;
                        }
                        if (Array.isArray(customers)) { CUSTOMERS.length = 0; CUSTOMERS.push(...customers); saveOfflineCustomers(); shouldRender = true; }
                        if (Array.isArray(staff)) { STAFF.length = 0; STAFF.push(...staff); saveOfflineStaff(); shouldRender = true; }
                        if (Array.isArray(expenses)) { EXPENSE_ENTRIES.length = 0; EXPENSE_ENTRIES.push(...expenses); shouldRender = true; }
                        if (Array.isArray(payments)) {
                            window.CUSTOMER_PAYMENTS = groupPaymentsByCustomer(payments);
                            try { localStorage.setItem('fp_customer_payments', JSON.stringify(window.CUSTOMER_PAYMENTS)); } catch(e) {}
                            shouldRender = true;
                        }
                        if (storeSettings) { STORE_SETTINGS = { ...STORE_SETTINGS, ...storeSettings }; populateSettingsUI(); shouldRender = true; }
                        if (Array.isArray(inventory)) { INVENTORY_ITEMS.length = 0; INVENTORY_ITEMS.push(...inventory); shouldRender = true; }
                        if (Array.isArray(activity) && activity.length) { ACTIVITY_LOG.length = 0; ACTIVITY_LOG.push(...activity); shouldRender = true; }
                        if (pricing && typeof window.applyPricingSettings === 'function') window.applyPricingSettings(pricing);

                        if (shouldRender) renderActivePageViews();
                    }
                    lastServerStateHashes = syncState;
                } else {
                    // Initial baseline, periodic full-reconciliation fallback, offline recovery, or legacy server fallback
                    const serverOk = await runFullReconciliation(webMode, isAdmin, syncTimeout, billsTimeout);
                    if (serverOk && !window._serverAvailable) {
                        window._serverAvailable = true;
                        console.log('Server connection restored!');
                    } else if (!serverOk && window._serverAvailable) {
                        window._serverAvailable = false;
                    }
                    if (syncState && typeof syncState === 'object' && !syncState.error) {
                        lastServerStateHashes = syncState;
                    }
                }
            } catch(e) {
                if (window._serverAvailable) {
                    console.warn('Server connection lost during auto-sync', e);
                    window._serverAvailable = false;
                }
            } finally {
                isAutoSyncing = false;
                const nextInterval = window._serverAvailable ? 20000 : 10000;
                scheduleNext(nextInterval);
            }
        };

        // Run a cycle right away when the tab regains visibility or network comes back online
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) runCycle();
        });
        window.addEventListener('online', () => {
            if (CURRENT_USER) runCycle({ forceFull: true });
        });
        window._runAutoSyncNow = () => runCycle();

        // Delay initial poll to the regular 20s cadence (initial data was just loaded
        // by loadAppData()). If offline writes remain in the outbox from a previous
        // session, flush them immediately without re-downloading all collections.
        if (CURRENT_USER && loadOutbox().length > 0) {
            flushOutbox().then(didSync => {
                if (didSync) runCycle({ forceFull: true });
            }).catch(() => {});
        }
        scheduleNext(CURRENT_USER ? 20000 : 10000);
    }

    initializeApp();

    /* ============================================================
       STAFF PAGE — Add Staff + Edit + Delete + Toggle Active
    ============================================================ */
    const addStaffBtn = document.querySelector('#page-staff .page-header .btn.btn-primary');
    if (addStaffBtn) {
        addStaffBtn.addEventListener('click', () => openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Add New Staff</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Create a staff account</div>
            <div class="space-y-4">
                <div><label class="label">Full Name <span style="color:var(--rose)">*</span></label>
                    <input class="input" id="ns-name" placeholder="Staff member's name" /></div>
                <div><label class="label">Email</label><input class="input" id="ns-email" placeholder="email@printshop.com" /></div>
                <div><label class="label">Role</label>
                    <select class="select" id="ns-role">
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
                <div><label class="label">Temporary Password <span style="color:var(--rose)">*</span></label>
                    <input class="input" type="password" id="ns-pass" placeholder="Min 8 characters" /></div>
                <button class="btn btn-primary w-full mt-2" onclick="saveNewStaff()"><i data-lucide="user-plus" class="w-4 h-4"></i> Create Account</button>
            </div>
        `));
    }

    async function saveNewStaff() {
        const name = document.getElementById('ns-name')?.value.trim();
        const email = document.getElementById('ns-email')?.value.trim();
        const role = document.getElementById('ns-role')?.value || 'staff';
        const pass = document.getElementById('ns-pass')?.value.trim();
        if (!name) { toast('Name is required', 'alert-circle'); return; }
        if (!pass || pass.length < 8) { toast('Password must be at least 8 characters', 'alert-circle'); return; }
        try {
            await saveStaffToServer(stampRecord({ name, email, password: pass, role, active: true }));
            document.getElementById('modalOverlay').style.display = 'none';
            toast(`Staff "${name}" added successfully`, 'check-circle');
            logActivity('Staff Added', 'Created account for <strong>' + name + '</strong> (' + role + ')');
        } catch (e) {
            console.error(e);
            toast('Unable to save staff', 'alert-circle');
        }
    }



    /* ============================================================
       STAFF — tab switching (Users / Activity Logs)
    ============================================================ */
    const staffTabs = document.getElementById('staff-tabs');
    if (staffTabs) {
        staffTabs.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => {
                staffTabs.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const key = btn.dataset.staffTab;
                ['users','activity'].forEach(k => {
                    const panel = document.getElementById('staff-panel-' + k);
                    if (panel) panel.style.display = (k === key) ? '' : 'none';
                });
            });
        });
    }

    /* ============================================================
       ACTIVITY LOG — live search + filters
    ============================================================ */
    function filterActivityLog() {
        const q      = (document.getElementById('activity-search')?.value || '').toLowerCase();
        const staff  = (document.getElementById('activity-filter-staff')?.value || '').toLowerCase();
        const action = (document.getElementById('activity-filter-type')?.value || '').toLowerCase();
        document.querySelectorAll('#activity-tbody tr').forEach(row => {
            const rowStaff  = (row.dataset.staff  || '').toLowerCase();
            const rowAction = (row.dataset.action || '').toLowerCase();
            const rowText   = row.textContent.toLowerCase();
            const matchQ = !q      || rowText.includes(q);
            const matchS = !staff  || rowStaff.includes(staff);
            const matchA = !action || rowAction.includes(action);
            row.style.display = (matchQ && matchS && matchA) ? '' : 'none';
        });
    }
    document.getElementById('activity-search')?.addEventListener('input', filterActivityLog);
    document.getElementById('activity-filter-staff')?.addEventListener('change', filterActivityLog);
    document.getElementById('activity-filter-type')?.addEventListener('change', filterActivityLog);

    window.exportActivityCSV = function() {
        const headers = ['Timestamp','Staff','Action','Details','IP'];
        const rows = [...document.querySelectorAll('#activity-tbody tr')]
            .filter(r => r.style.display !== 'none')
            .map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
        const csv = [headers, ...rows].map(r => r.map(c => `"${c.replace(/"/g,'""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type:'text/csv' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a'); a.href=url; a.download='activity_log.csv'; a.click();
        URL.revokeObjectURL(url);
        toast('Activity log exported');
    };

    /* ============================================================
       SETTINGS — Tab switching
    ============================================================ */
    const settingsTabs = document.getElementById('settings-tabs');
    if (settingsTabs) {
        settingsTabs.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => {
                settingsTabs.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const key = btn.dataset.settingsTab;
                ['store','rates','invoice','dropdowns','pricing'].forEach(k => {
                    const panel = document.getElementById('settings-panel-' + k);
                    if (panel) panel.style.display = (k === key) ? '' : 'none';
                });
                if (key === 'dropdowns') {
                    if (typeof renderSettingsShortcuts === 'function') renderSettingsShortcuts();
                    if (typeof renderSettingsDropdownLists === 'function') renderSettingsDropdownLists();
                }
                if (key === 'pricing' && typeof renderPricingSettings === 'function') renderPricingSettings();
            });
        });
    }

    /* ============================================================
       SETTINGS — Paper rates: add/delete rows
    ============================================================ */
    function bindPaperDeleteBtns() {
        document.querySelectorAll('#paper-rates-list .del-paper-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const row = btn.closest('.grid');
                const name = row.querySelector('input')?.value || 'paper';
                row.remove();
                toast(`"${name}" removed`);
            });
        });
    }
    bindPaperDeleteBtns();

    document.getElementById('add-paper-btn')?.addEventListener('click', () => {
        const container = document.getElementById('paper-rates-list');
        if (!container) return;
        const row = document.createElement('div');
        row.className = 'grid grid-cols-12 gap-2 items-center';
        row.innerHTML = `
            <input class="input col-span-6" placeholder="Paper name (e.g. A4 100gsm)" />
            <input class="input col-span-3 text-right tabular" value="1.00" type="number" min="0" step="0.01" />
            <select class="select col-span-2"><option>sheet</option><option>sqft</option><option>meter</option></select>
            <button class="btn-ghost p-2 rounded col-span-1 justify-self-center del-paper-btn"><i data-lucide="trash-2" class="w-4 h-4" style="color:var(--rose)"></i></button>`;
        row.querySelector('.del-paper-btn').addEventListener('click', () => { row.remove(); toast('Paper removed'); });
        container.appendChild(row);
        lucide.createIcons({ nodes: [row] });
        row.querySelector('input').focus();
        toast('New paper row added');
    });

    /* ============================================================
       SETTINGS — Save store settings + live invoice preview
    ============================================================ */
    window.updateInvPreview = function() {
        const name = document.getElementById('store-name')?.value || 'Print Shop';
        const phone = document.getElementById('store-phone')?.value || '';
        const addr = (document.getElementById('store-address')?.value || '').split('\n')[0];
        const gst = document.getElementById('store-gst')?.value || '';
        const initial = name.charAt(0).toUpperCase();

        const previewLogo = document.getElementById('inv-preview-logo');
        const previewName = document.getElementById('inv-preview-name');
        const previewPhone = document.getElementById('inv-preview-phone');
        const previewAddr = document.getElementById('inv-preview-addr');
        const previewGst = document.getElementById('inv-preview-gst');
        const logoEl = document.getElementById('logo-preview');

        if (previewLogo) previewLogo.textContent = initial;
        if (previewName) previewName.textContent = name;
        if (previewPhone) previewPhone.textContent = phone;
        if (previewAddr) previewAddr.textContent = addr;
        if (previewGst) previewGst.textContent = gst ? `GST: ${gst}` : '';
        if (logoEl && !logoEl.querySelector('img')) logoEl.textContent = initial;
    };

    window.saveStoreSettings = async function() {
        const getVal = id => document.getElementById(id)?.value.trim();
        STORE_SETTINGS.name = getVal('store-name') || 'Friends Printing';
        STORE_SETTINGS.owner = getVal('store-owner') || 'Admin';
        STORE_SETTINGS.phone = getVal('store-phone') || '';
        STORE_SETTINGS.address = getVal('store-address') || '';
        STORE_SETTINGS.city = getVal('store-city') || '';
        STORE_SETTINGS.state = getVal('store-state') || '';
        STORE_SETTINGS.pin = getVal('store-pin') || '';
        STORE_SETTINGS.gst = getVal('store-gst') || '';
        STORE_SETTINGS.pan = getVal('store-pan') || '';
        STORE_SETTINGS.bank = getVal('store-bank') || '';
        STORE_SETTINGS.cgst = parseFloat(getVal('store-cgst')) || 0;
        STORE_SETTINGS.sgst = parseFloat(getVal('store-sgst')) || 0;
        STORE_SETTINGS.terms = getVal('store-terms') || '';

        const serverIp = getVal('store-server-ip');
        if (serverIp) {
            localStorage.setItem('fp_server_ip', serverIp);
        } else {
            localStorage.removeItem('fp_server_ip');
        }

        localStorage.setItem('fp_store_settings', JSON.stringify(STORE_SETTINGS));
        await syncWrite('PUT', '/settings/store_settings', { value: STORE_SETTINGS });

        // Reflect in sidebar brand
        const brandName = document.querySelector('.brand-name');
        if (brandName) brandName.textContent = STORE_SETTINGS.name;

        // Reflect user info in sidebar and mobile nav
        const isAdmin = document.body.classList.contains('role-admin');
        if (isAdmin) {
            const userNameEl = document.getElementById('userName');
            const userAvatarEl = document.getElementById('userAvatar');
            const greetNameEl = document.getElementById('greetName');
            if (userNameEl) userNameEl.textContent = STORE_SETTINGS.owner;
            if (userAvatarEl) userAvatarEl.textContent = STORE_SETTINGS.owner.charAt(0).toUpperCase();
            if (greetNameEl) greetNameEl.textContent = STORE_SETTINGS.owner.split(' ')[0];
            const mobileAvatar = document.getElementById('mobileUserAvatar');
            const mobileName = document.getElementById('mobileUserName');
            if (mobileAvatar) mobileAvatar.textContent = STORE_SETTINGS.owner.charAt(0).toUpperCase();
            if (mobileName) mobileName.textContent = STORE_SETTINGS.owner;
        }

        // Update active GST input value in POS Billing page
        const gstInput = document.getElementById('gstInput');
        if (gstInput) {
            const gstInfo = getStoreGstInfo();
            gstInput.value = gstInfo.percent;
            if (typeof recalcSummary === 'function') recalcSummary();
        }

        updateInvPreview();
        if (typeof updateDashboardStats === 'function') updateDashboardStats();
        toast('Store settings saved. Please reload page if you updated the Server IP.', 'check-circle');
    };

    window.saveInvoiceSettings = function() {
        const invShowPhone = document.getElementById('inv-show-phone');
        STORE_SETTINGS.showPhoneOnInvoice = invShowPhone ? invShowPhone.checked : false;
        localStorage.setItem('fp_store_settings', JSON.stringify(STORE_SETTINGS));
        syncWrite('PUT', '/settings/store_settings', { value: STORE_SETTINGS });
        toast('Invoice settings saved', 'check-circle');
    };

    window.handleLogoUpload = function(input) {
        const file = input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = e => {
            const logoEl = document.getElementById('logo-preview');
            const previewLogo = document.getElementById('inv-preview-logo');
            if (logoEl) {
                const img = document.createElement('img');
                img.src = String(e.target.result || '');
                img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
                logoEl.innerHTML = '';
                logoEl.appendChild(img);
            }
            if (previewLogo) {
                const img = document.createElement('img');
                img.src = String(e.target.result || '');
                img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
                previewLogo.innerHTML = '';
                previewLogo.appendChild(img);
            }
            toast('Logo uploaded');
        };
        reader.readAsDataURL(file);
    };

    window.resetLogo = function() {
        const name = document.getElementById('store-name')?.value || 'Print Shop';
        const initial = name.charAt(0).toUpperCase();
        const logoEl = document.getElementById('logo-preview');
        const previewLogo = document.getElementById('inv-preview-logo');
        if (logoEl) logoEl.textContent = initial;
        if (previewLogo) previewLogo.textContent = initial;
        toast('Logo reset to default');
    };

    /* ============================================================
       BILLS — Click row to view bill detail + status management
    ============================================================ */
    function getBadgeHtml(status) {
        if (status === 'paid') return `<span class="badge badge-paid">Paid</span>`;
        if (status === 'partial') return `<span class="badge badge-partial">Partial</span>`;
        return `<span class="badge badge-outstanding">Outstanding</span>`;
    }

    window.recordBillPayment = function(inv, total, currentPaid) {
        const amount = parseFloat(document.getElementById('bill-pay-amount')?.value || 0);
        const mode = document.getElementById('bill-pay-mode')?.value || 'Cash';
        if (!amount || amount <= 0) { toast('Enter a valid amount', 'alert-circle'); return; }
        const newPaid = Math.min(currentPaid + amount, total);
        const newStatus = (total - newPaid) <= 0 ? 'paid' : 'partial';
        syncBillPayment(inv, newPaid, newStatus);
        toast(`₹${amount.toLocaleString('en-IN')} recorded via ${mode}`, 'check-circle');
        document.getElementById('modalOverlay').style.display = 'none';
    };

    window.markBillPaid = function(inv, total) {
        syncBillPayment(inv, total, 'paid');
        toast(`${inv} marked as Paid`, 'check-circle');
        document.getElementById('modalOverlay').style.display = 'none';
    };

    async function syncBillPayment(inv, newPaid, newStatus) {
        // Update global BILLS array
        const globalBill = BILLS.find(b => b.inv === inv);
        if (globalBill) {
            globalBill.paid = newPaid;
            globalBill.status = newStatus;
            try {
                await updateBillOnServer(inv, globalBill);
            } catch(e) {
                console.error('syncBillPayment: server update failed for ' + inv, e);
            }
        }
        // Update Bills tab table row (or re-render active page)
        updateBillRowInTable(inv, newPaid, newStatus);
        invalidateBillsIndex();
        // Update customer data if profile is open
        if (currentCustomerData) {
            const cb = currentCustomerData.bills.find(b => b.inv === inv);
            if (cb) {
                cb.paid = newPaid;
                cb.status = newStatus;
            }
            refreshProfileStats();
            renderCustomerBills();
            renderLedger();
        }
        // Refresh customer card / dashboard / report metrics lazily when hidden
        markPagesDirty('customers', 'dashboard', 'reports', 'gst-billing');
        renderIfPageActive('customers');
        renderIfPageActive('dashboard');
        renderIfPageActive('reports');
    }

    function updateBillRowInTable(inv, newPaid, newStatus) {
        const tbody = document.getElementById('bills-tbody');
        const row = tbody ? Array.from(tbody.querySelectorAll('tr.bill-row')).find(r => r.dataset.inv === inv) : null;
        if (row) {
            row.dataset.status = newStatus;
            const cells = row.querySelectorAll('td');
            if (cells[5]) cells[5].innerHTML = `₹ ${newPaid.toLocaleString('en-IN')}`;
            if (cells[6]) cells[6].innerHTML = getBadgeHtml(newStatus);
        }
        if (getActivePageId() === 'bills') {
            renderBills();
        } else {
            DIRTY_PAGES.add('bills');
        }
    }

    /* Bills search/filter & pagination */
    const billsSearchInput = document.getElementById('bill-search-input');
    const billsStatusSelect = document.getElementById('bill-status-select');
    const billDateMode = document.getElementById('bill-date-mode');

    window.filterBills = function(resetPage = true) {
        if (resetPage !== false) billsCurrentPage = 1;
        renderBills();
    };

    attachDebouncedSearch(billsSearchInput, () => window.filterBills(true));
    billsStatusSelect?.addEventListener('change', () => window.filterBills(true));

    document.getElementById('bills-page-size')?.addEventListener('change', e => {
        billsPageSize = Math.max(1, parseInt(e.target.value, 10) || 50);
        billsCurrentPage = 1;
        renderBills();
    });
    document.getElementById('bills-prev-page')?.addEventListener('click', () => {
        if (billsCurrentPage > 1) { billsCurrentPage--; renderBills(); }
    });
    document.getElementById('bills-next-page')?.addEventListener('click', () => {
        billsCurrentPage++;
        renderBills();
    });
    
    billDateMode?.addEventListener('change', () => {
        const mode = billDateMode.value;
        document.getElementById('bill-date-all')?.classList.add('hidden');
        document.getElementById('bill-filter-date')?.classList.add('hidden');
        document.getElementById('bill-filter-range-container')?.classList.add('hidden');
        document.getElementById('bill-filter-month')?.classList.add('hidden');

        if (mode === 'all') {
            document.getElementById('bill-date-all')?.classList.remove('hidden');
        } else if (mode === 'single') {
            document.getElementById('bill-filter-date')?.classList.remove('hidden');
        } else if (mode === 'range') {
            document.getElementById('bill-filter-range-container')?.classList.remove('hidden');
        } else if (mode === 'month') {
            document.getElementById('bill-filter-month')?.classList.remove('hidden');
        }
        window.filterBills();
    });

    document.getElementById('bill-filter-date')?.addEventListener('input', window.filterBills);
    document.getElementById('bill-filter-start')?.addEventListener('input', window.filterBills);
    document.getElementById('bill-filter-end')?.addEventListener('input', window.filterBills);
    document.getElementById('bill-filter-month')?.addEventListener('input', window.filterBills);

    /* ============================================================
       CUSTOMER PROFILE — full-page dashboard
    ============================================================ */

    const DEMO_PAYMENTS = {};

    let currentCustomerData = null;
    let currentCustomerCard = null;

    function openCustomerProfile(card) {
        currentCustomerCard = card;
        const name = card.dataset.cname;
        const phone = card.dataset.cphone;

        // O(1) indexed Map lookup preserving exact duplicate-name + phone disambiguation
        const bills = getBillsForCustomer(name, phone === '—' ? '' : phone).map(b => ({
            inv: b.inv,
            date: b.date,
            dateDisplay: formatShortDate(b.date),
            total: b.total,
            paid: b.paid,
            status: b.status,
            items: b.items
        }));

        const orders = bills.length;

        if (!window.CUSTOMER_PAYMENTS) {
            window.CUSTOMER_PAYMENTS = {};
            try {
                const stored = localStorage.getItem('fp_customer_payments');
                if (stored) window.CUSTOMER_PAYMENTS = JSON.parse(stored);
            } catch(e) {}
        }
        if (!window.CUSTOMER_PAYMENTS[name]) {
            window.CUSTOMER_PAYMENTS[name] = [...(DEMO_PAYMENTS[name] || [])];
        }

        currentCustomerData = { name, phone, orders, bills, payments: window.CUSTOMER_PAYMENTS[name] };

        const nameEl = document.getElementById('profileCustomerName');
        if (nameEl) nameEl.textContent = name;
        const phoneEl = document.getElementById('profileCustomerPhone');
        if (phoneEl) phoneEl.textContent = phone;
        const ordersEl = document.getElementById('profileTotalOrders');
        if (ordersEl) ordersEl.textContent = orders;
        const billCountEl = document.getElementById('profileBillCount');
        if (billCountEl) billCountEl.textContent = bills.length + ' BILLS';

        // Configure Archive & Delete actions
        const customerObj = CUSTOMERS.find(c => (c.name || '').toLowerCase() === (name || '').toLowerCase());
        const archiveBtn = document.getElementById('profileArchiveBtn');
        if (archiveBtn) {
            const isArchived = customerObj ? customerObj.archived : false;
            archiveBtn.innerHTML = isArchived ? `<i data-lucide="archive-restore" class="w-4 h-4"></i> Unarchive` : `<i data-lucide="archive" class="w-4 h-4"></i> Archive`;
            archiveBtn.onclick = () => {
                if (customerObj) {
                    window.archiveCustomer(customerObj._id || customerObj.id, !isArchived);
                }
            };
        }
        const deleteBtn = document.getElementById('profileDeleteBtn');
        if (deleteBtn) {
            deleteBtn.onclick = () => {
                if (customerObj) {
                    window.deleteCustomer(customerObj._id || customerObj.id);
                }
            };
        }
        const statementBtn = document.getElementById('profileStatementBtn');
        if (statementBtn) {
            statementBtn.onclick = () => {
                if (window.SFCustomerReportsUI && typeof window.SFCustomerReportsUI.openFromCustomerProfile === 'function') {
                    window.SFCustomerReportsUI.openFromCustomerProfile(customerObj || { name, phone });
                }
            };
        }
        const actionContainer = document.getElementById('profile-action-buttons');
        if (actionContainer) lucide.createIcons({ nodes: [actionContainer] });

        refreshProfileStats();
        renderCustomerBills();
        renderLedger();
        goto('customer-profile');
    }

    function refreshProfileStats() {
        if (!currentCustomerData) return;
        const lifetimeBilled = currentCustomerData.bills.reduce((s, b) => s + (parseFloat(b.total) || 0), 0);
        const totalPaid = currentCustomerData.bills.reduce((s, b) => s + (parseFloat(b.paid) || 0), 0);
        const outstanding = currentCustomerData.bills.reduce((s, b) => s + Math.max(0, (parseFloat(b.total) || 0) - (parseFloat(b.paid) || 0)), 0);
        
        const lifetimeBilledEl = document.getElementById('profileLifetimeBilled');
        if (lifetimeBilledEl) lifetimeBilledEl.textContent = '₹ ' + lifetimeBilled.toLocaleString('en-IN');
        
        const totalPaidEl = document.getElementById('profileTotalPaid');
        if (totalPaidEl) totalPaidEl.textContent = '₹ ' + totalPaid.toLocaleString('en-IN');
        
        const outstandingBalanceEl = document.getElementById('profileOutstandingBalance');
        if (outstandingBalanceEl) outstandingBalanceEl.textContent = outstanding > 0 ? '₹ ' + outstanding.toLocaleString('en-IN') : '₹ 0';

        // Hide delete option if there are outstanding balances
        const deleteBtn = document.getElementById('profileDeleteBtn');
        if (deleteBtn) {
            deleteBtn.style.display = outstanding > 0 ? 'none' : '';
        }
    }

    function renderCustomerBills() {
        if (!currentCustomerData) return;
        const tbody = document.getElementById('profileBillsTable');
        if (!tbody) return;
        tbody.innerHTML = '';
        if (!currentCustomerData.bills.length) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--text-muted)">No bills yet</td></tr>';
            return;
        }
        currentCustomerData.bills.forEach(bill => {
            const total = parseFloat(bill.total) || 0;
            const paid = parseFloat(bill.paid) || 0;
            const due = total - paid;
            const status = (bill.status || (due <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding')).toLowerCase();
            const badgeClass = status === 'paid' ? 'badge-paid' : status === 'partial' ? 'badge-partial' : 'badge-outstanding';
            const dueDisplay = due > 0 ? '₹&nbsp;' + due.toLocaleString('en-IN') : '—';
            const dueColor = due > 0 ? 'var(--rose-text)' : 'var(--text-muted)';
            const row = document.createElement('tr');
            row.style.cursor = 'pointer';
            row.dataset.type = bill.type || 'Normal';
            row.innerHTML = `
                <td><span class="font-mono font-bold" style="color:var(--primary);font-size:12px">${escapeHtml(bill.inv)}</span></td>
                <td style="color:var(--text-muted);font-size:13px;white-space:nowrap">${escapeHtml(bill.dateDisplay || bill.date)}</td>
                <td class="tabular font-semibold" style="text-align:right">₹&nbsp;${total.toLocaleString('en-IN')}</td>
                <td class="tabular" style="text-align:right;color:var(--emerald-text)">₹&nbsp;${paid.toLocaleString('en-IN')}</td>
                <td class="tabular font-semibold" style="text-align:right;color:${dueColor}">${dueDisplay}</td>
                <td><span class="badge ${badgeClass}" style="font-size:10px;padding:3px 9px;text-transform:capitalize">${escapeHtml(status.charAt(0).toUpperCase()+status.slice(1))}</span></td>
                <td style="white-space:nowrap">
                    <button class="btn btn-ghost p-1" title="Edit bill" onclick="event.stopPropagation();window.openEditBill('${escapeJsAttr(bill.inv)}')"><i data-lucide="pencil" class="w-3.5 h-3.5" style="color:var(--primary)"></i></button>
                    <button class="btn btn-ghost p-1" title="View bill" onclick="event.stopPropagation();window.openBillDetailsByName('${escapeJsAttr(bill.inv)}')"><i data-lucide="eye" class="w-3.5 h-3.5" style="color:var(--text-muted)"></i></button>
                </td>
            `;
            lucide.createIcons({ nodes: [row] });
            tbody.appendChild(row);
        });
    }

    function formatLedgerDate(isoDate) {
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        const d = new Date(isoDate + 'T00:00:00');
        return String(d.getDate()).padStart(2,'0') + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
    }

    function renderLedger() {
        if (!currentCustomerData) return;
        const container = document.getElementById('profileLedger');
        if (!container) return;
        container.innerHTML = '';

        const entries = [];
        currentCustomerData.bills.forEach(bill => {
            entries.push({
                type: 'bill',
                sortDate: bill.date,
                displayDate: bill.dateDisplay || bill.date,
                label: bill.inv,
                amount: parseFloat(bill.total) || 0,
                sub: 'billed'
            });
        });
        currentCustomerData.payments.forEach(p => {
            entries.push({
                type: 'payment',
                sortDate: p.date,
                displayDate: formatLedgerDate(p.date),
                label: 'Payment',
                amount: parseFloat(p.amount) || 0,
                sub: p.notes || p.method || ''
            });
        });

        entries.sort((a, b) => new Date(a.sortDate) - new Date(b.sortDate));

        if (!entries.length) {
            container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted)">No entries yet</div>';
            return;
        }

        entries.forEach((entry, i) => {
            const isBill = entry.type === 'bill';
            const iconColor = isBill ? 'var(--rose-text)' : 'var(--emerald-text)';
            const iconBg   = isBill ? 'var(--rose-soft)'  : 'var(--emerald-soft)';
            const amountColor = isBill ? 'var(--rose-text)' : 'var(--emerald-text)';
            const sign = isBill ? '+' : '−';
            const isLast = i === entries.length - 1;

            const div = document.createElement('div');
            div.style.cssText = `display:flex;align-items:center;gap:12px;padding:12px 0;${isLast ? '' : 'border-bottom:1px solid var(--border)'}`;
            div.innerHTML = `
                <div style="width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:${iconBg};color:${iconColor}">
                    <i data-lucide="${isBill ? 'arrow-up-right' : 'arrow-down-left'}" style="width:15px;height:15px"></i>
                </div>
                <div style="flex:1;min-width:0">
                    <div style="font-weight:700;font-size:13px;color:var(--text-strong)">${escapeHtml(entry.label)}</div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(entry.displayDate)}${entry.sub ? ' · ' + escapeHtml(entry.sub) : ''}</div>
                </div>
                <div style="text-align:right;flex-shrink:0">
                    <div style="font-family:'JetBrains Mono',monospace;font-weight:700;font-size:13px;color:${amountColor}">${sign}₹&nbsp;${entry.amount.toLocaleString('en-IN')}</div>
                    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text-subtle);margin-top:2px">${entry.sub === 'billed' ? 'billed' : 'paid'}</div>
                </div>
            `;
            container.appendChild(div);
        });
        lucide.createIcons({ nodes: [container] });
    }

    function openRecordPaymentModal() {
        if (!currentCustomerData) return;
        const outstanding = currentCustomerData.bills.reduce((s, b) => {
            return s + Math.max(0, (parseFloat(b.total)||0) - (parseFloat(b.paid)||0));
        }, 0);
        if (outstanding <= 0) { toast('No outstanding balance to record payment for', 'check-circle'); return; }
        const today = new Date().toISOString().split('T')[0];
        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Record Payment</div>
            <p style="font-size:13px;color:var(--text-muted);margin-bottom:18px">Payment will be deducted from the customer's total outstanding balance.</p>
            <div style="background:var(--rose-soft);border:1px solid #f3c4ca;border-radius:14px;padding:18px;margin-bottom:22px">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--rose-text);margin-bottom:6px">Current Outstanding</div>
                <div class="font-serif font-bold" style="font-size:30px;color:var(--rose-text)">₹ ${outstanding.toLocaleString('en-IN')}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:14px">
                <div>
                    <label class="label">Amount Received (₹) <span style="color:var(--rose)">*</span></label>
                    <input class="input tabular" id="modal-pay-amount" type="number" placeholder="0.00" min="0.01" step="0.01" autofocus />
                </div>
                <div>
                    <label class="label">Date</label>
                    <input class="input" id="modal-pay-date" type="date" value="${today}" />
                </div>
                <div>
                    <label class="label">Note (Optional)</label>
                    <input class="input" id="modal-pay-notes" placeholder="e.g. Cash received, UPI, cheque..." />
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:4px">
                    <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                    <button class="btn btn-accent" onclick="confirmPayment()">
                        <i data-lucide="check-circle" class="w-4 h-4"></i> Confirm Payment
                    </button>
                </div>
            </div>
        `);
    }

    window.confirmPayment = async function() {
        const amount = parseFloat(document.getElementById('modal-pay-amount')?.value || 0);
        const date   = document.getElementById('modal-pay-date')?.value || '';
        const notes  = document.getElementById('modal-pay-notes')?.value.trim() || '';
        if (amount <= 0) { toast('Enter a valid payment amount', 'alert-circle'); return; }
        if (!date)       { toast('Date is required', 'alert-circle'); return; }

        // Allocate to oldest pending bills first
        const pendingBills = currentCustomerData.bills
            .map((b, idx) => ({ ...b, idx, pending: (parseFloat(b.total)||0) - (parseFloat(b.paid)||0) }))
            .filter(b => b.pending > 0)
            .sort((a, b) => new Date(a.date) - new Date(b.date));

        let remaining = amount;
        pendingBills.forEach(b => {
            if (remaining <= 0) return;
            const toAlloc = Math.min(remaining, b.pending);
            const orig = currentCustomerData.bills[b.idx];
            orig.paid = (parseFloat(orig.paid) || 0) + toAlloc;
            const total = parseFloat(orig.total) || 0;
            orig.status = orig.paid >= total ? 'paid' : orig.paid > 0 ? 'partial' : 'outstanding';
            remaining -= toAlloc;
        });

        // Record the payment as its own record (not the whole customer-payments
        // map, so two windows recording payments at once don't clobber each other)
        const paymentRecord = stampRecord({
            customerName: currentCustomerData.name,
            date, amount, method: 'Cash', notes,
            clientRequestId: generateClientRequestId()
        });
        if (!window.CUSTOMER_PAYMENTS[currentCustomerData.name]) window.CUSTOMER_PAYMENTS[currentCustomerData.name] = [];
        window.CUSTOMER_PAYMENTS[currentCustomerData.name].push(paymentRecord);
        currentCustomerData.payments = window.CUSTOMER_PAYMENTS[currentCustomerData.name];
        try { localStorage.setItem('fp_customer_payments', JSON.stringify(window.CUSTOMER_PAYMENTS)); } catch(e) {}

        const createdPayment = await syncWrite('POST', '/payments', paymentRecord);
        if (createdPayment && createdPayment._id) Object.assign(paymentRecord, createdPayment);

        // Sync updated display totals back to visible card element (without dataset.cbills JSON)
        if (currentCustomerCard) {
            const newOutstanding = currentCustomerData.bills.reduce((s, b) => s + Math.max(0, (parseFloat(b.total)||0) - (parseFloat(b.paid)||0)), 0);
            const outEl = currentCustomerCard.querySelector('.text-xs.font-semibold[style*="rose"]');
            if (outEl) outEl.textContent = 'Outstanding: ₹ ' + newOutstanding.toLocaleString('en-IN');
        }

        // Sync updated bills back to the global BILLS array, server, and persist
        for (const cb of currentCustomerData.bills) {
            const globalBill = BILLS.find(gb => gb.inv === cb.inv);
            if (globalBill) {
                globalBill.paid = cb.paid;
                globalBill.status = cb.status;
                try {
                    await updateBillOnServer(globalBill.inv, globalBill);
                } catch(e) {
                    console.error('confirmPayment: failed to sync bill to server', e);
                }
            }
        }
        invalidateBillsIndex();
        scheduleOfflineBillsSave();
        markPagesDirty('bills', 'reports', 'dashboard', 'customers', 'gst-billing');
        renderIfPageActive('bills');
        renderIfPageActive('reports');
        renderIfPageActive('dashboard');

        refreshProfileStats();
        renderCustomerBills();
        renderLedger();
        document.getElementById('profileBillCount').textContent = currentCustomerData.bills.length + ' BILLS';
        closeModal();
        toast('Payment of ₹ ' + amount.toLocaleString('en-IN') + ' recorded', 'check-circle');
        logActivity('Payment Recorded', '₹ ' + amount.toLocaleString('en-IN') + ' received from <strong>' + currentCustomerData.name + '</strong>');
    };

    // Wire Record Payment button
    document.getElementById('recordPaymentBtn')?.addEventListener('click', openRecordPaymentModal);

    // Wire New Bill button on profile page
    document.getElementById('profileNewBillBtn')?.addEventListener('click', () => {
        const name = currentCustomerData?.name || '';
        goto('new-bill');
        const custInput = document.getElementById('custName');
        if (custInput && name) custInput.value = name;
        toast('New bill for ' + name);
    });

    // Wire up all View Profile buttons
    document.querySelectorAll('.view-profile-btn').forEach(btn => {
        btn.addEventListener('click', () => openCustomerProfile(btn.closest('.customer-card')));
    });

    // Customer search & pagination (filters across all customers, 24 cards/page)
    const customerSearch = document.getElementById('customer-search-input');
    attachDebouncedSearch(customerSearch, () => {
        customersCurrentPage = 1;
        renderCustomerGrid();
    });

    const showArchivedCheckbox = document.getElementById('show-archived-customers');
    showArchivedCheckbox?.addEventListener('change', () => {
        customersCurrentPage = 1;
        renderCustomerGrid();
    });
    document.getElementById('customers-prev-page')?.addEventListener('click', () => {
        if (customersCurrentPage > 1) { customersCurrentPage--; renderCustomerGrid(); }
    });
    document.getElementById('customers-next-page')?.addEventListener('click', () => {
        customersCurrentPage++;
        renderCustomerGrid();
    });

    window.closeModal = closeModal;

    /* ============================================================
       INVOICE PRINT / CSV / LOOKUP HELPERS
    ============================================================ */
    window.openCustomerHistoryModal = function() {
        if (!currentCustomerData) {
            toast('No customer profile loaded', 'alert-circle');
            return;
        }

        const name = currentCustomerData.name;
        const phone = currentCustomerData.phone || '—';
        const bills = currentCustomerData.bills || [];

        if (!bills.length) {
            toast('No purchase history found for this customer', 'alert-circle');
            return;
        }

        const resolvedBills = bills.map(cb => {
            let bill = BILLS.find(b => b.inv === cb.inv);
            if (!bill) {
                const total = parseFloat(String(cb.total).replace(/[^0-9.-]+/g,'')) || 0;
                const paid = parseFloat(String(cb.paid).replace(/[^0-9.-]+/g,'')) || 0;
                bill = {
                    inv: cb.inv,
                    date: cb.date,
                    dateDisplay: cb.dateDisplay,
                    customer: name,
                    phone: phone,
                    total: total,
                    paid: paid,
                    status: cb.status || (total - paid <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding'),
                    type: cb.type || 'Normal',
                    createdBy: 'System',
                    subtotal: total / getStoreGstInfo().factor,
                    gstPercent: getStoreGstInfo().percent,
                    gst: total - (total / getStoreGstInfo().factor),
                    items: [
                        { name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: total / getStoreGstInfo().factor, amount: total / getStoreGstInfo().factor }
                    ]
                };
            }
            return bill;
        });

        let billsHtml = resolvedBills.map(bill => {
            let parsedItems = bill.items || [];
            if (typeof parsedItems === 'string') {
                try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
            }
            if (!parsedItems.length) {
                const totalVal = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
                parsedItems = [{ name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: totalVal / getStoreGstInfo().factor, amount: totalVal / getStoreGstInfo().factor }];
            }

            const itemsRows = parsedItems.map(item => {
                const detail = `${item.qty || 0} ${escapeHtml(item.unit || '')} × ₹${(parseFloat(item.price)||0).toLocaleString('en-IN')} = ₹${(parseFloat(item.amount)||0).toLocaleString('en-IN')}`;
                return `<div class="flex justify-between items-center py-1 text-xs border-b border-gray-100 last:border-b-0" style="border-color:var(--border)">
                    <span style="color:var(--text-strong); font-weight: 500;">${escapeHtml(item.name)}</span>
                    <span class="tabular" style="color:var(--text-muted)">${detail}</span>
                </div>`;
            }).join('');

            const dateStr = bill.dateDisplay || formatShortDate(bill.date);
            const total = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
            const paid = parseFloat(String(bill.paid).replace(/[^0-9.-]+/g,'')) || 0;
            const due = total - paid;
            const status = (bill.status || '').toLowerCase();
            const badgeClass = status === 'paid' ? 'badge-paid' : status === 'partial' ? 'badge-partial' : 'badge-outstanding';

            return `
                <div class="card mb-4" style="padding: 14px; background: var(--surface-tint); border: 1px solid var(--border); border-radius: 12px;">
                    <div class="flex justify-between items-center mb-2 pb-2 border-b" style="border-color:var(--border)">
                        <div>
                            <span class="font-mono font-bold" style="color:var(--primary)">${escapeHtml(bill.inv)}</span>
                            <span class="text-xs ml-2" style="color:var(--text-muted)">${escapeHtml(dateStr)}</span>
                        </div>
                        <span class="badge ${badgeClass}" style="font-size:10px; padding:2px 7px; text-transform:capitalize">${escapeHtml(status)}</span>
                    </div>
                    <div class="space-y-1 mb-2">
                        ${itemsRows}
                    </div>
                    <div class="flex justify-between items-center pt-2 border-t text-xs font-semibold" style="border-color:var(--border); color: var(--text-strong)">
                        <span>Billed: ₹${total.toLocaleString('en-IN')}</span>
                        <span style="color: var(--emerald-text)">Paid: ₹${paid.toLocaleString('en-IN')}</span>
                        ${due > 0 ? `<span style="color: var(--rose-text)">Due: ₹${due.toLocaleString('en-IN')}</span>` : '<span>Fully Paid</span>'}
                    </div>
                </div>
            `;
        }).join('');

        const lifetimeBilled = resolvedBills.reduce((s, b) => s + (parseFloat(b.total) || 0), 0);
        const totalPaid = resolvedBills.reduce((s, b) => s + (parseFloat(b.paid) || 0), 0);
        const outstanding = lifetimeBilled - totalPaid;

        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Customer Purchase History</div>
            <div class="font-semibold text-lg" style="color:var(--primary)">${escapeHtml(name)}</div>
            <div class="text-xs mb-4 font-mono flex items-center gap-1" style="color:var(--text-muted)"><i data-lucide="phone" class="w-3.5 h-3.5 inline"></i><span>${escapeHtml(phone)}</span></div>
            
            <div class="grid grid-cols-3 gap-3 mb-4 text-center">
                <div style="background:var(--surface-tint);border-radius:10px;padding:8px">
                    <div class="text-[9px] font-bold uppercase tracking-widest mb-0.5" style="color:var(--text-muted)">Total Billed</div>
                    <div class="font-serif font-bold text-sm">₹ ${lifetimeBilled.toLocaleString('en-IN')}</div>
                </div>
                <div style="background:var(--emerald-soft);border-radius:10px;padding:8px">
                    <div class="text-[9px] font-bold uppercase tracking-widest mb-0.5" style="color:var(--emerald-text)">Total Paid</div>
                    <div class="font-serif font-bold text-sm" style="color:var(--emerald-text)">₹ ${totalPaid.toLocaleString('en-IN')}</div>
                </div>
                <div style="background:${outstanding > 0 ? 'var(--rose-soft)' : 'var(--emerald-soft)'};border-radius:10px;padding:8px">
                    <div class="text-[9px] font-bold uppercase tracking-widest mb-0.5" style="color:${outstanding > 0 ? 'var(--rose-text)' : 'var(--emerald-text)'}">Outstanding</div>
                    <div class="font-serif font-bold text-sm" style="color:${outstanding > 0 ? 'var(--rose-text)' : 'var(--emerald-text)'}">₹ ${outstanding.toLocaleString('en-IN')}</div>
                </div>
            </div>
            
            <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Bills & Purchase Details</div>
            <div style="max-height:300px; overflow-y:auto; padding-right:4px; margin-bottom:15px">
                ${billsHtml}
            </div>
            
            <div class="flex flex-wrap gap-2">
                <button class="btn btn-secondary flex-1" onclick="window.printCustomerHistory()"><i data-lucide="printer" class="w-4 h-4"></i> Print History</button>
                <button class="btn btn-secondary flex-1" onclick="window.downloadCustomerHistoryPDF()"><i data-lucide="file-down" class="w-4 h-4"></i> Download PDF</button>
                <button class="btn btn-secondary flex-1" onclick="window.downloadCustomerHistoryCSV()"><i data-lucide="download" class="w-4 h-4"></i> Export CSV</button>
                <button class="btn btn-primary" onclick="closeModal()">Close</button>
            </div>
        `);
    };

    window.printCustomerHistory = async function() {
        if (!currentCustomerData) return;
        const logo = await ensureLogoBase64();
        const name = currentCustomerData.name;
        const phone = currentCustomerData.phone || '—';
        const bills = currentCustomerData.bills || [];

        const resolvedBills = bills.map(cb => {
            let bill = BILLS.find(b => b.inv === cb.inv);
            if (!bill) {
                const total = parseFloat(String(cb.total).replace(/[^0-9.-]+/g,'')) || 0;
                const paid = parseFloat(String(cb.paid).replace(/[^0-9.-]+/g,'')) || 0;
                bill = {
                    inv: cb.inv,
                    date: cb.date,
                    dateDisplay: cb.dateDisplay,
                    customer: name,
                    phone: phone,
                    total: total,
                    paid: paid,
                    status: cb.status || (total - paid <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding'),
                    type: cb.type || 'Normal',
                    createdBy: 'System',
                    subtotal: total / getStoreGstInfo().factor,
                    gstPercent: getStoreGstInfo().percent,
                    gst: total - (total / getStoreGstInfo().factor),
                    items: [
                        { name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: total / getStoreGstInfo().factor, amount: total / getStoreGstInfo().factor }
                    ]
                };
            }
            return bill;
        });

        let contentHtml = '';
        resolvedBills.forEach(bill => {
            let parsedItems = bill.items || [];
            if (typeof parsedItems === 'string') {
                try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
            }
            if (!parsedItems.length) {
                const totalVal = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
                parsedItems = [{ name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: totalVal / getStoreGstInfo().factor, amount: totalVal / getStoreGstInfo().factor }];
            }

            const itemsRows = parsedItems.map(item => `
                <tr>
                    <td>${escapeHtml(item.name || '')}</td>
                    <td class="num">${item.qty || 0} ${escapeHtml(item.unit || '')}</td>
                    <td class="num">₹ ${(parseFloat(item.price)||0).toLocaleString('en-IN')}</td>
                    <td class="num">₹ ${(parseFloat(item.amount)||0).toLocaleString('en-IN')}</td>
                </tr>
            `).join('');

            const dateStr = bill.dateDisplay || formatShortDate(bill.date);
            const total = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
            const paid = parseFloat(String(bill.paid).replace(/[^0-9.-]+/g,'')) || 0;
            const due = total - paid;
            
            contentHtml += `
            <div class="bill-block" style="page-break-inside: avoid; margin-bottom: 30px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 15px;">
                <table style="width: 100%; border-bottom: 2px solid #3b82f6; padding-bottom: 8px; margin-bottom: 10px;">
                    <tr>
                        <td><strong>Invoice:</strong> <span style="color:#1e3a8a; font-family: monospace; font-weight: bold;">${escapeHtml(bill.inv)}</span></td>
                        <td style="text-align: right;"><strong>Date:</strong> ${escapeHtml(dateStr)}</td>
                    </tr>
                </table>
                <table class="items-table" style="width: 100%; border-collapse: collapse; font-size: 13px;">
                    <thead>
                        <tr style="background: #f3f4f6;">
                            <th style="text-align: left; padding: 6px; border: 1px solid #e5e7eb;">Description</th>
                            <th class="num" style="text-align: right; padding: 6px; border: 1px solid #e5e7eb; width: 15%;">Qty</th>
                            <th class="num" style="text-align: right; padding: 6px; border: 1px solid #e5e7eb; width: 20%;">Rate</th>
                            <th class="num" style="text-align: right; padding: 6px; border: 1px solid #e5e7eb; width: 20%;">Amount</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsRows}
                    </tbody>
                </table>
                <div style="text-align: right; margin-top: 10px; font-weight: bold; font-size: 13px;">
                    Total: ₹ ${total.toLocaleString('en-IN')} | 
                    Paid: ₹ ${paid.toLocaleString('en-IN')} | 
                    Due: <span style="color: ${due > 0 ? '#ef4444' : '#10b981'}">₹ ${due.toLocaleString('en-IN')}</span>
                </div>
            </div>
            `;
        });

        const lifetimeBilled = resolvedBills.reduce((s, b) => s + (parseFloat(b.total) || 0), 0);
        const totalPaid = resolvedBills.reduce((s, b) => s + (parseFloat(b.paid) || 0), 0);
        const outstanding = lifetimeBilled - totalPaid;

        const html = `<!DOCTYPE html>
<html>
<head>
    <title>Purchase History - ${name}</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 30px; color: #333; }
        .container { max-width: 800px; margin: auto; }
        .header { border-bottom: 3px solid #1e3a8a; padding-bottom: 15px; margin-bottom: 25px; }
        .company-name { font-size: 26px; font-weight: bold; color: #1e3a8a; font-family: Georgia, serif; }
        .summary-box { background: #f3f4f6; border-radius: 8px; padding: 15px; margin-bottom: 25px; display: flex; justify-content: space-between; }
        .summary-item { text-align: center; flex: 1; }
        .summary-item .val { font-size: 18px; font-weight: bold; color: #1e3a8a; margin-top: 5px; }
        .items-table td, .items-table th { padding: 6px; border: 1px solid #e5e7eb; }
        .items-table th.num, .items-table td.num { text-align: right; }
        @media print {
            body { margin: 0; }
            .container { max-width: 100%; }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <table style="width: 100%;">
                <tr>
                    <td>
                        <div style="margin-bottom: 8px;">
                            <img src="${logo || '/sf-logo.png'}" style="width: 100%; max-width: 320px; height: auto; object-fit: contain;" alt="Smart Friends Logo">
                        </div>
                        ${(STORE_SETTINGS && STORE_SETTINGS.address) ? `<div style="margin-top: 5px; font-size: 11px; color: #555; line-height: 15px;">${escapeHtml(STORE_SETTINGS.address).replace(/\n/g, '<br>')}</div>` : ''}
                        <div style="font-size: 12px; color: #555; margin-top: 5px;">Customer Statement & Statement of Accounts</div>
                    </td>
                    <td style="text-align: right; vertical-align: bottom;">
                        <h2 style="margin: 0; color: #1e3a8a;">CUSTOMER HISTORY</h2>
                        <div><strong>Client Name:</strong> ${escapeHtml(name)}</div>
                        <div><strong>Phone:</strong> ${escapeHtml(phone)}</div>
                    </td>
                </tr>
            </table>
        </div>
        
        <div class="summary-box">
            <div class="summary-item">
                <div style="font-size: 11px; text-transform: uppercase; color: #666;">Total Billed</div>
                <div class="val">₹ ${lifetimeBilled.toLocaleString('en-IN')}</div>
            </div>
            <div class="summary-item">
                <div style="font-size: 11px; text-transform: uppercase; color: #666;">Total Paid</div>
                <div class="val" style="color: #10b981;">₹ ${totalPaid.toLocaleString('en-IN')}</div>
            </div>
            <div class="summary-item">
                <div style="font-size: 11px; text-transform: uppercase; color: #666;">Outstanding Due</div>
                <div class="val" style="color: ${outstanding > 0 ? '#ef4444' : '#10b981'};">₹ ${outstanding.toLocaleString('en-IN')}</div>
            </div>
        </div>
        
        <h3 style="border-bottom: 2px solid #e5e7eb; padding-bottom: 6px; color: #1e3a8a;">Purchase Details</h3>
        ${contentHtml}
    </div>
</body>
</html>`;

        const printFrame = document.createElement('iframe');
        printFrame.style.position = 'fixed';
        printFrame.style.right = '0';
        printFrame.style.bottom = '0';
        printFrame.style.width = '0';
        printFrame.style.height = '0';
        printFrame.style.border = '0';
        document.body.appendChild(printFrame);

        const frameDoc = printFrame.contentWindow.document;
        frameDoc.open();
        frameDoc.write(html);
        frameDoc.close();

        printFrame.onload = function() {
            setTimeout(function() {
                printFrame.contentWindow.focus();
                printFrame.contentWindow.print();
                setTimeout(function() { document.body.removeChild(printFrame); }, 1000);
            }, 250);
        };
    };

    window.downloadCustomerHistoryPDF = async function() {
        if (!currentCustomerData || !window.SFStatementPDF) return;
        const name = currentCustomerData.name;
        const phone = currentCustomerData.phone || '';
        const custObj = CUSTOMERS.find(c => (c.name || '').toLowerCase() === (name || '').toLowerCase()) || {};
        const bills = (currentCustomerData.bills || []).map(cb => {
            const full = BILLS.find(b => b.inv === cb.inv) || cb;
            let items = full.items || [];
            if (typeof items === 'string') {
                try { items = JSON.parse(items); } catch (e) { items = []; }
            }
            const total = parseFloat(String(full.total).replace(/[^0-9.-]+/g, '')) || 0;
            const paid = parseFloat(String(full.paid).replace(/[^0-9.-]+/g, '')) || 0;
            const due = Math.max(0, total - paid);
            return {
                inv: full.inv,
                date: full.date,
                dateDisplay: full.dateDisplay || formatShortDate(full.date),
                type: full.type || 'Normal',
                discountAmount: parseFloat(full.discountAmount) || 0,
                gst: parseFloat(full.gst) || 0,
                total,
                paid,
                due,
                items: items.map(it => ({
                    name: it.name || 'Item',
                    description: it.description || '',
                    hsn: it.hsn || '',
                    qty: parseFloat(it.qty) || 0,
                    unit: it.unit || '',
                    rate: parseFloat(it.price) || 0,
                    discountPercent: parseFloat(it.discountPercent) || 0,
                    gstRate: parseFloat(it.gstRate) || 0,
                    amount: parseFloat(it.amount) || 0
                }))
            };
        });
        const totalBilled = bills.reduce((s, b) => s + b.total, 0);
        const totalPaid = bills.reduce((s, b) => s + b.paid, 0);
        const outstanding = bills.reduce((s, b) => s + b.due, 0);
        const payments = (currentCustomerData.payments || []).map(p => ({
            date: p.date || '',
            dateDisplay: p.date ? formatShortDate(p.date) : 'Undated',
            method: p.method || 'Cash',
            notes: p.notes || '',
            amount: parseFloat(p.amount) || 0,
            runningBalance: null
        }));
        const stmt = {
            customer: {
                id: custObj._id || custObj.id || '',
                name,
                phone: custObj.phone || phone,
                email: custObj.email || '',
                address: (bills[0] && (bills[0].billTo || bills[0].buyerAddress)) || '',
                gst: custObj.gst || '',
                archived: Boolean(custObj.archived)
            },
            period: {
                allTime: true,
                fromDisplay: 'Beginning',
                toDisplay: 'All Time',
                generatedAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'
            },
            summary: {
                openingBalance: 0,
                periodBilled: totalBilled,
                periodTotalPayments: totalPaid,
                closingOutstandingBalance: outstanding,
                lifetimeTotalBilled: totalBilled,
                lifetimeTotalPaid: totalPaid,
                lifetimeOutstanding: outstanding,
                totalInvoicesLifetime: bills.length
            },
            reconciliation: { limitations: [] },
            bills,
            payments,
            directBillPayments: [],
            undatedPayments: []
        };
        try {
            if (window.SFVendorLoader) await window.SFVendorLoader.ensurePdfLibs();
            const logo = await ensureLogoBase64();
            const fn = window.SFStatementPDF.downloadStatementPDF(stmt, STORE_SETTINGS, logo);
            toast('Downloaded ' + fn, 'check-circle');
        } catch (e) {
            console.error(e);
            toast(e && e.message ? e.message : 'Failed to generate PDF', 'alert-circle');
        }
    };

    window.downloadCustomerHistoryCSV = function() {
        if (!currentCustomerData) return;
        const name = currentCustomerData.name;
        const phone = currentCustomerData.phone || '—';
        const bills = currentCustomerData.bills || [];

        const resolvedBills = bills.map(cb => {
            let bill = BILLS.find(b => b.inv === cb.inv);
            if (!bill) {
                const total = parseFloat(String(cb.total).replace(/[^0-9.-]+/g,'')) || 0;
                const paid = parseFloat(String(cb.paid).replace(/[^0-9.-]+/g,'')) || 0;
                bill = {
                    inv: cb.inv,
                    date: cb.date,
                    dateDisplay: cb.dateDisplay,
                    customer: name,
                    phone: phone,
                    total: total,
                    paid: paid,
                    status: cb.status || (total - paid <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding'),
                    type: cb.type || 'Normal',
                    createdBy: 'System',
                    subtotal: total / getStoreGstInfo().factor,
                    gstPercent: getStoreGstInfo().percent,
                    gst: total - (total / getStoreGstInfo().factor),
                    items: [
                        { name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: total / getStoreGstInfo().factor, amount: total / getStoreGstInfo().factor }
                    ]
                };
            }
            return bill;
        });

        const esc = (val) => {
            if (val === null || val === undefined) return '';
            let s = String(val).replace(/"/g, '""');
            if (s.includes(',') || s.includes('\n') || s.includes('"')) return `"${s}"`;
            return s;
        };

        const lines = [];
        lines.push('Customer History Statement');
        lines.push('Customer Name,' + esc(name));
        lines.push('Phone,' + esc(phone));
        lines.push('');
        lines.push('Invoice Number,Date,Status,Item Description,Quantity,Unit,Rate,Line Total,Invoice Total,Invoice Paid,Invoice Due');

        resolvedBills.forEach(bill => {
            let parsedItems = bill.items || [];
            if (typeof parsedItems === 'string') {
                try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
            }
            if (!parsedItems.length) {
                const totalVal = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
                parsedItems = [{ name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: totalVal / getStoreGstInfo().factor, amount: totalVal / getStoreGstInfo().factor }];
            }

            const total = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
            const paid = parseFloat(String(bill.paid).replace(/[^0-9.-]+/g,'')) || 0;
            const due = total - paid;
            const status = bill.status || 'outstanding';
            const dateStr = bill.dateDisplay || formatShortDate(bill.date);

            parsedItems.forEach((item, idx) => {
                const isFirstRow = idx === 0;
                const invCol       = isFirstRow ? esc(bill.inv) : '';
                const dateCol      = isFirstRow ? esc(dateStr) : '';
                const statusCol    = isFirstRow ? esc(status) : '';
                const invTotalCol  = isFirstRow ? total.toFixed(2) : '';
                const invPaidCol   = isFirstRow ? paid.toFixed(2) : '';
                const invDueCol    = isFirstRow ? due.toFixed(2) : '';

                const lineTotal = (parseFloat(item.amount) || 0).toFixed(2);
                const rate = (parseFloat(item.price) || 0).toFixed(2);

                lines.push([
                    invCol,
                    dateCol,
                    statusCol,
                    esc(item.name),
                    item.qty || 0,
                    esc(item.unit || 'pcs'),
                    rate,
                    lineTotal,
                    invTotalCol,
                    invPaidCol,
                    invDueCol
                ].join(','));
            });
        });

        const csvString = lines.join('\n');

        const blob = new Blob(['﻿' + csvString], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${name.replace(/\s+/g, '_')}_history.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast('History CSV Downloaded', 'check-circle');
    };

    window.downloadInvoiceCSV = function(invId) {
        const bill = BILLS.find(b => b.inv === invId) || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }

        const customerName = bill.customer || (currentCustomerData ? currentCustomerData.name : 'Customer');
        const customerPhone = bill.phone || (currentCustomerData ? currentCustomerData.phone : '');
        const billTo = bill.billTo || '';
        const shipTo = bill.shipTo || '';
        const totalVal = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
        const paidVal = parseFloat(String(bill.paid).replace(/[^0-9.-]+/g,'')) || 0;
        const due = totalVal - paidVal;
        const subtotalAmt = parseFloat(bill.subtotal) || (totalVal / 1.18);
        const gstPercentVal = bill.gstPercent !== undefined ? bill.gstPercent : 18;
        const gstAmt = parseFloat(bill.gst) || (totalVal - subtotalAmt);

        let parsedItems = bill.items || [];
        if (typeof parsedItems === 'string') {
            try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
        }
        if (!parsedItems.length) {
            parsedItems = [{ name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: totalVal / 1.18, amount: totalVal / 1.18 }];
        }

        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "Invoice Number,Date,Customer,Phone,Bill To,Ship To,Created By,Type,Subtotal,GST %,GST Amount,Total,Paid,Due\n";

        const esc = (val) => {
            if (val === null || val === undefined) return '';
            let s = String(val).replace(/"/g, '""');
            if (s.includes(',') || s.includes('\n') || s.includes('"')) return `"${s}"`;
            return s;
        };

        csvContent += `${esc(bill.inv)},${esc(bill.date)},${esc(customerName)},${esc(customerPhone)},${esc(billTo)},${esc(shipTo)},${esc(bill.createdBy || 'Staff')},${esc(bill.type || 'Normal')},${subtotalAmt.toFixed(2)},${gstPercentVal},${gstAmt.toFixed(2)},${totalVal.toFixed(2)},${paidVal.toFixed(2)},${due.toFixed(2)}\n\n`;

        csvContent += "Item Name,Quantity,Unit,Unit Price,Item Amount\n";
        parsedItems.forEach(item => {
            csvContent += `${esc(item.name)},${item.qty || 0},${esc(item.unit || 'pcs')},${(parseFloat(item.price)||0).toFixed(2)},${(parseFloat(item.amount)||0).toFixed(2)}\n`;
        });

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `${bill.inv}_invoice.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast('CSV Downloaded', 'check-circle');
    };

    window.openBillDetailsByName = function(invId) {
        const bill = BILLS.find(b => b.inv === invId) || (currentCustomerData && currentCustomerData.bills.find(b => b.inv === invId));
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }

        const customerName = bill.customer || (currentCustomerData ? currentCustomerData.name : 'Customer');
        const total = parseFloat(String(bill.total).replace(/[^0-9.-]+/g,'')) || 0;
        const paid = parseFloat(String(bill.paid).replace(/[^0-9.-]+/g,'')) || 0;
        const outstanding = total - paid;
        const status = (bill.status || (outstanding <= 0 ? 'paid' : paid > 0 ? 'partial' : 'outstanding')).toLowerCase();

        let parsedItems = bill.items || [];
        if (typeof parsedItems === 'string') {
            try { parsedItems = JSON.parse(parsedItems); } catch(e) { parsedItems = []; }
        }
        if (!parsedItems.length) {
            parsedItems = [{ name: 'Printing Services (Standard)', qty: 1, unit: 'Job', price: total / 1.18, amount: total / 1.18 }];
        }

        const itemsHtml = parsedItems.map(item => {
            const name = escapeHtml(item.name || '');
            const detail = `${item.qty || 0} ${escapeHtml(item.unit || '')} × ₹${(parseFloat(item.price)||0).toLocaleString('en-IN')} = ₹${(parseFloat(item.amount)||0).toLocaleString('en-IN')}`;
            return `<div class="flex justify-between items-center py-2" style="border-bottom:1px solid var(--border)">
                <span class="text-sm font-semibold">${name}</span>
                <span class="text-sm tabular" style="color:var(--text-muted)">${detail}</span>
            </div>`;
        }).join('');

        const payActions = status !== 'paid' ? `
            <div style="background:var(--primary-soft);border-radius:12px;padding:16px;margin-top:4px">
                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--primary-text)">Record Payment</div>
                <div class="flex gap-2">
                    <input class="input text-right tabular flex-1" id="bill-pay-amount" type="number" min="0" step="0.01" max="${outstanding}" placeholder="Amount" value="${outstanding}" />
                    <select class="select" style="width:120px" id="bill-pay-mode">
                        <option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option>
                    </select>
                    <button class="btn btn-primary" onclick="recordBillPayment('${escapeJsAttr(bill.inv)}', ${total}, ${paid})">
                        <i data-lucide="check" class="w-4 h-4"></i> Record
                    </button>
                </div>
            </div>` : '';

        openModal(`
            <div class="flex items-center justify-between mb-1">
                <div class="font-mono font-bold text-lg" style="color:var(--primary)">${escapeHtml(bill.inv)}</div>
                ${getBadgeHtml(status)}
            </div>
            <div class="font-serif text-2xl font-bold mb-4">${escapeHtml(customerName)}</div>
            <div class="grid grid-cols-3 gap-3 mb-4">
                <div style="background:var(--surface-tint);border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:var(--text-muted)">Total</div>
                    <div class="font-serif font-bold text-lg">₹ ${total.toLocaleString('en-IN')}</div>
                </div>
                <div style="background:var(--emerald-soft);border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:var(--emerald-text)">Paid</div>
                    <div class="font-serif font-bold text-lg" style="color:var(--emerald-text)">₹ ${paid.toLocaleString('en-IN')}</div>
                </div>
                <div style="background:${outstanding > 0 ? 'var(--rose-soft)' : 'var(--emerald-soft)'};border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:${outstanding > 0 ? 'var(--rose-text)' : 'var(--emerald-text)'}">Outstanding</div>
                    <div class="font-serif font-bold text-lg" style="color:${outstanding > 0 ? 'var(--rose-text)' : 'var(--emerald-text)'}">₹ ${outstanding.toLocaleString('en-IN')}</div>
                </div>
            </div>
            <div class="text-xs grid grid-cols-3 gap-2 mb-4" style="color:var(--text-muted)">
                <span><i data-lucide="calendar" class="w-3 h-3 inline"></i> ${escapeHtml(bill.dateDisplay || formatShortDate(bill.date))}</span>
                <span><i data-lucide="tag" class="w-3 h-3 inline"></i> ${escapeHtml(bill.type || 'Normal')}</span>
                <span><i data-lucide="user" class="w-3 h-3 inline"></i> ${escapeHtml(bill.createdBy || 'Staff')}</span>
            </div>
            <div class="mb-4">
                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Line Items</div>
                <div class="max-h-40 overflow-y-auto pr-1">
                    ${itemsHtml}
                </div>
            </div>
            ${payActions}
            <div class="flex gap-2 mt-4">
                ${(isWebMode() && bill.type === 'GST') ? '' : `<button class="btn btn-accent flex-1" onclick="closeModal();window.openEditBill('${escapeJsAttr(bill.inv)}')"><i data-lucide="pencil" class="w-4 h-4"></i> Edit</button>`}
                <button class="btn btn-secondary flex-1" onclick="window.printBillByInvoice('${escapeJsAttr(bill.inv)}')"><i data-lucide="printer" class="w-4 h-4"></i> Print / PDF</button>
                <button class="btn btn-secondary flex-1" onclick="window.downloadInvoiceCSV('${escapeJsAttr(bill.inv)}')"><i data-lucide="download" class="w-4 h-4"></i> CSV</button>
                ${status !== 'paid' ? `<button class="btn flex-1" style="background:var(--emerald);color:white" onclick="markBillPaid('${escapeJsAttr(bill.inv)}', ${total})"><i data-lucide="check-circle" class="w-4 h-4"></i> Mark Paid</button>` : ''}
            </div>
        `);
    };

    window.closeModal = closeModal;

    /* ============================================================
       LOGOUT BUTTON
    ============================================================ */
    const logoutBtn = document.querySelector('.user-block button[title="Logout"]');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Log Out</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Are you sure you want to log out?</div>
            <div class="grid grid-cols-2 gap-3">
                <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button class="btn btn-primary" onclick="logout();closeModal()"><i data-lucide="log-out" class="w-4 h-4"></i> Log Out</button>
            </div>
        `));
    }

    /* ============================================================
       DASHBOARD quick-action cards click → navigate
    ============================================================ */
    document.querySelectorAll('#page-dashboard .stat[onclick], #page-dashboard [data-goto]').forEach(el => {
        el.style.cursor = 'pointer';
        el.addEventListener('click', () => goto(el.dataset.goto || el.getAttribute('onclick')?.match(/'([^']+)'/)?.[1]));
    });

    /* ============================================================
       "Split into two bills?" link in mixed warning
    ============================================================ */
    const splitLink = document.querySelector('#mixedWarning a');
    if (splitLink) {
        splitLink.addEventListener('click', e => {
            e.preventDefault();
            toast('Split bill feature coming soon', 'layers');
        });
    }

    /* ============================================================
       INIT
    ============================================================ */
    lucide.createIcons();
    document.querySelectorAll('.staff-only-view').forEach(el => el.style.display = 'none');
    recalcSummary(); // initial invoice preview calculation

    const loginBtn = document.getElementById('loginBtn');
    if (loginBtn) loginBtn.addEventListener('click', handleLogin);
    ['emailInput','passwordInput'].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.addEventListener('keydown', e => { if (e.key === 'Enter') handleLogin(); });
    });
    const pwdToggle = document.getElementById('togglePwd');
    if (pwdToggle) pwdToggle.addEventListener('click', togglePasswordVisibility);

    /* ============================================================
       MOBILE — bottom nav, drawer, table scroll wrappers
    ============================================================ */
    // Wrap all data tables in scroll containers
    document.querySelectorAll('.data-table').forEach(function(table) {
        if (!table.parentElement.classList.contains('table-scroll-wrap')) {
            var wrapper = document.createElement('div');
            wrapper.className = 'table-scroll-wrap';
            table.parentNode.insertBefore(wrapper, table);
            wrapper.appendChild(table);
        }
    });

    function setMobileActive(btn) {
        document.querySelectorAll('.mobile-nav-item').forEach(function(b) { b.classList.remove('active'); });
        if (btn) btn.classList.add('active');
    }

    function openMobileDrawer() {
        document.getElementById('mobileMoreDrawer').classList.add('open');
        document.getElementById('mobileDrawerOverlay').classList.add('open');
    }
    function closeMobileDrawer() {
        document.getElementById('mobileMoreDrawer').classList.remove('open');
        document.getElementById('mobileDrawerOverlay').classList.remove('open');
    }

    lucide.createIcons({ nodes: [document.querySelector('.mobile-nav'), document.getElementById('mobileMoreDrawer')] });

    /* ============================================================
       PRINT JOB CALCULATOR — PRICING ENGINE
       All rates are stored in PRICING_DB. No hardcoded values in
       calculation logic. To update any rate, only edit PRICING_DB.
    ============================================================ */
    const PRICING_DB = {
        paper: {
            types: [
                { key: '130_gsm',  label: '130 GSM',   os: 7,  fb: 12 },
                { key: '170_gsm',  label: '170 GSM',   os: 7,  fb: 12 },
                { key: '220_gsm',  label: '220 GSM',   os: 8,  fb: 14 },
                { key: '250_gsm',  label: '250 GSM',   os: 8,  fb: 14 },
                { key: '300_gsm',  label: '300 GSM',   os: 8,  fb: 14 },
                { key: '350_gsm',  label: '350 GSM',   os: 15, fb: 20 },
                { key: '400_gsm',  label: '400 GSM',   os: 20, fb: 25 },
                { key: 'maplitho', label: 'Maplitho',  os: 7,  fb: 12 },
                { key: 'bound',    label: 'Bound',      os: 6,  fb: 12 },
            ]
        },
        sticker: {
            types: [
                { key: 'pvc',         label: 'PVC',                rate: 22 },
                { key: 'normal',      label: 'Normal Sticker',     rate: 9 },
                { key: 'thick',       label: 'Thick Sticker',      rate: 12 },
                { key: 'transparent', label: 'Transparent Sticker',rate: 18 },
            ]
        },
        flex: {
            types: [
                { key: 'normal_flex', label: 'Normal Flex', rate: 18 },
                { key: 'star_flex',   label: 'Star Flex',   rate: 22 },
                { key: 'vinyl',       label: 'Vinyl',       rate: 35 },
                { key: 'blackout',    label: 'Blackout',    rate: 25 },
                { key: 'laminated',   label: 'Laminated',   rate: 45 },
            ]
        },
        lamination: {
            gloss: { label: 'Gloss', perSheetOS: 2, perSheetFB: 4, min: 150 },
            matte: { label: 'Matte', perSheetOS: 3, perSheetFB: 5, min: 150 },
        },
        cutting: {
            normal:     { label: 'Normal',     perUnit: 1,  min: 50  },
            half:       { label: 'Half',       perUnit: 2,  min: 100 },
            full_shape: { label: 'Full Shape', perUnit: 5,  min: 200 },
        },
        printOnly: {
            ss: { label: 'One Side',     rate: 5  },
            fb: { label: 'Front & Back', rate: 10 },
        },
    };

    /* ============================================================
       ITEM PRICES (Settings > Item Prices, admin only)
       The code above holds the default rates; admin edits are stored in
       settings key 'pricing_db' and copied over them. Only numeric price
       fields are taken from the stored copy — keys/labels always come from
       code. Bills store their own price per line item, so changing rates
       never alters an existing bill.
    ============================================================ */
    const PRICING_SECTIONS = [
        { cat: 'paper',      title: 'Sheet',      fields: [['os', 'One Side (₹/sheet)'], ['fb', 'Both Sides (₹/sheet)']] },
        { cat: 'sticker',    title: 'Sticker',    fields: [['rate', '₹ / sheet']] },
        { cat: 'flex',       title: 'Flex',       fields: [['rate', '₹ / sqft']] },
        { cat: 'lamination', title: 'Lamination', fields: [['perSheetOS', 'One Side (₹/sheet)'], ['perSheetFB', 'Both Sides (₹/sheet)'], ['min', 'Minimum charge (₹)']] },
        { cat: 'cutting',    title: 'Cutting',    fields: [['perUnit', '₹ / unit'], ['min', 'Minimum charge (₹)']] },
        { cat: 'printOnly',  title: 'Print Only', fields: [['rate', '₹ / sheet']] },
    ];

    // Sub-items of a category, in display order (types array or keyed object).
    function pricingEntries(cat) {
        const c = PRICING_DB[cat];
        return c.types || Object.values(c);
    }

    window.applyPricingSettings = function(stored) {
        if (!stored || typeof stored !== 'object') return;
        PRICING_SECTIONS.forEach(({ cat, fields }) => {
            const src = stored[cat];
            if (!src) return;
            const dst = PRICING_DB[cat];
            const pairs = dst.types
                ? dst.types.map(t => [t, (src.types || []).find(s => s && s.key === t.key)])
                : Object.keys(dst).map(k => [dst[k], src[k]]);
            pairs.forEach(([d, s]) => {
                if (!s) return;
                fields.forEach(([f]) => {
                    const v = Number(s[f]);
                    if (s[f] !== null && s[f] !== '' && isFinite(v) && v >= 0) d[f] = v;
                });
            });
        });
    };

    window.loadPricingSettings = async function() {
        try {
            const remote = await apiGet('/settings/pricing_db');
            if (remote && typeof remote === 'object') {
                window.applyPricingSettings(remote);
                localStorage.setItem('fp_pricing_db', JSON.stringify(PRICING_DB));
                return;
            }
        } catch (e) {
            // fall through to localStorage
        }
        try { window.applyPricingSettings(JSON.parse(localStorage.getItem('fp_pricing_db') || 'null')); } catch (e) {}
    };

    window.renderPricingSettings = function(editable) {
        const list = document.getElementById('pricing-list');
        if (!list) return;
        const dis = editable ? '' : 'disabled';
        list.innerHTML = PRICING_SECTIONS.map(({ cat, title, fields }) => `
            <div>
                <div class="section-title">${title}</div>
                <table class="data-table w-full">
                    <thead><tr><th>Specification</th>${fields.map(([, label]) => `<th class="text-right">${label}</th>`).join('')}</tr></thead>
                    <tbody>
                        ${pricingEntries(cat).map((e, idx) => `<tr>
                            <td class="font-medium">${e.label}</td>
                            ${fields.map(([f]) => `<td class="text-right"><input class="input tabular text-right pricing-input" style="width:110px;display:inline-block" type="number" min="0" step="0.01" data-cat="${cat}" data-idx="${idx}" data-field="${f}" value="${e[f]}" ${dis} /></td>`).join('')}
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>`).join('');
        document.getElementById('pricing-edit-btn').style.display = editable ? 'none' : '';
        document.getElementById('pricing-cancel-btn').style.display = editable ? '' : 'none';
        document.getElementById('pricing-save-btn').style.display = editable ? '' : 'none';
    };

    window.startPricingEdit = function() {
        openModal(`
            <div class="font-serif text-2xl font-bold mb-1" style="color:var(--rose-text)">Edit item prices?</div>
            <div class="text-sm mb-4" style="color:var(--text-muted)">
                New prices will be used for <strong>every new bill</strong>, by all staff, as soon as you save.<br><br>
                Existing bills will <strong>not</strong> change — they keep the prices they were created with.<br><br>
                Double-check each number before saving.
            </div>
            <div class="flex gap-2">
                <button class="btn btn-secondary flex-1" onclick="document.getElementById('modalOverlay').style.display='none'">Cancel</button>
                <button class="btn btn-primary flex-1" onclick="document.getElementById('modalOverlay').style.display='none';renderPricingSettings(true)">I understand, edit prices</button>
            </div>`);
    };

    window.savePricingSettings = function() {
        const inputs = document.querySelectorAll('#pricing-list .pricing-input');
        for (const inp of inputs) {
            const v = inp.value.trim();
            if (v === '' || !isFinite(Number(v)) || Number(v) < 0) {
                inp.focus();
                toast('Every price must be a number of 0 or more', 'alert-circle');
                return;
            }
        }
        const changes = [];
        inputs.forEach(inp => {
            const entry = pricingEntries(inp.dataset.cat)[inp.dataset.idx];
            const v = Number(inp.value);
            if (entry[inp.dataset.field] !== v) {
                changes.push(`${entry.label} ${entry[inp.dataset.field]}→${v}`);
                entry[inp.dataset.field] = v;
            }
        });
        renderPricingSettings();
        if (!changes.length) { toast('No price changes', 'check-circle'); return; }
        localStorage.setItem('fp_pricing_db', JSON.stringify(PRICING_DB));
        syncWrite('PUT', '/settings/pricing_db', { value: PRICING_DB });
        logActivity('Prices Updated', changes.join(', '));
        toast('Prices saved — new bills will use them', 'check-circle');
    };

    /* Dynamic Inline Calculator Event Hooks completed */

    /* ============================================================
       INVENTORY & LOW STOCK & DROPDOWN SETTINGS MANAGEMENT
    ============================================================ */
    const INVENTORY_ITEMS = [];
    let DROPDOWN_SETTINGS = {
        materialTypes: ['A4 80gsm', 'A3 80gsm', 'Art Paper 130gsm', 'Card 250gsm', 'Art Paper 300gsm', '130 GSM', '170 GSM', '220 GSM', '250 GSM', '300 GSM', '350 GSM', '400 GSM', 'Maplitho', 'Bound', 'PVC', 'Normal Sticker', 'Thick Sticker', 'Transparent Sticker', 'Normal Flex', 'Star Flex', 'Vinyl', 'Blackout', 'Laminated', 'Gloss Lamination', 'Matte Lamination', 'Normal Cutting', 'Half Cutting', 'Full Shape Cutting'],
        units: ['sheets', 'sqft', 'litres', 'rolls', 'pieces', 'pack'],
        categories: ['Paper', 'Ink', 'Consumable', 'Flex', 'Sticker', 'Lamination', 'Cutting']
    };

    function isLowStock(item) {
        return (parseFloat(item.qty) || 0) < 5;
    }

    window.loadInventoryData = function() {
        // Inventory was already loaded from the shared database in loadServerData();
        // don't overwrite it with this browser's stale local cache.
        if (window._serverAvailable) return;
        const stored = localStorage.getItem('fp_inventory_items');
        if (stored) {
            try {
                INVENTORY_ITEMS.length = 0;
                INVENTORY_ITEMS.push(...JSON.parse(stored));
                return;
            } catch (e) {
                console.error('loadInventoryData error', e);
            }
        }
        // No default mock data — start fresh
        INVENTORY_ITEMS.length = 0;
        window.saveInventoryData();
    }

    window.saveInventoryData = function() {
        localStorage.setItem('fp_inventory_items', JSON.stringify(INVENTORY_ITEMS));
    }

    window.loadDropdownSettings = async function() {
        try {
            const remote = await apiGet('/settings/dropdown_settings');
            if (remote && typeof remote === 'object' && Object.keys(remote).length) {
                DROPDOWN_SETTINGS = remote;
                localStorage.setItem('fp_dropdown_settings', JSON.stringify(DROPDOWN_SETTINGS));
                return;
            }
        } catch (e) {
            // fall through to localStorage
        }
        const stored = localStorage.getItem('fp_dropdown_settings');
        if (stored) {
            try { DROPDOWN_SETTINGS = JSON.parse(stored); } catch(e) {}
        }
    }

    window.deductInventoryFromBill = function(billItems) {
        if (!billItems || !billItems.length || !INVENTORY_ITEMS.length) return;
        let deducted = [];
        let changedItems = [];
        billItems.forEach(bi => {
            const biName = (bi.name || '').toLowerCase();
            if (!biName) return;
            const match = INVENTORY_ITEMS.find(inv => {
                const invName = (inv.name || '').toLowerCase();
                const invType = (inv.type || '').toLowerCase();
                return biName.includes(invName) || invName.includes(biName)
                    || (invType && (biName.includes(invType) || invType.includes(biName)));
            });
            if (match) {
                const deductQty = parseFloat(bi.qty) || 0;
                match.qty = Math.max(0, (parseFloat(match.qty) || 0) - deductQty);
                deducted.push({ name: match.name, deducted: deductQty, remaining: match.qty });
                changedItems.push(match);
            }
        });
        if (deducted.length) {
            window.saveInventoryData();
            if (typeof window.renderInventoryTable === 'function') window.renderInventoryTable();
            if (typeof window.renderDashboardLowStock === 'function') window.renderDashboardLowStock();
            // Persist the new quantities to the shared database so every account sees the update
            changedItems.forEach(item => {
                const id = item._id || item.id;
                if (!id) return;
                syncWrite('PUT', '/inventory/' + id, item);
            });
        }
        return deducted;
    }

    window.renderInventoryTable = function() {
        const tbody = document.getElementById('inventory-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        let totalPaper = 0;
        let totalInk = 0;
        let lowStockCount = 0;

        INVENTORY_ITEMS.forEach(item => {
            if (item.category === 'Paper') {
                totalPaper += (parseFloat(item.qty) || 0);
            } else if (item.category === 'Ink') {
                totalInk += (parseFloat(item.qty) || 0);
            }
            if (isLowStock(item)) {
                lowStockCount++;
            }
        });

        // Update stats
        const paperCard = document.querySelector('#page-inventory .stat-gold .stat-value');
        if (paperCard) paperCard.textContent = `${totalPaper.toLocaleString('en-IN')} sht`;
        const inkCard = document.querySelector('#page-inventory .stat-sky .stat-value');
        if (inkCard) inkCard.textContent = `${totalInk.toLocaleString('en-IN')} L`;
        const lowCard = document.querySelector('#page-inventory .stat-rose .stat-value');
        if (lowCard) lowCard.textContent = lowStockCount.toString();

        const q = (document.getElementById('inventory-search')?.value || '').toLowerCase();
        const lowOnly = document.getElementById('inventory-filter-low-stock')?.checked;

        const filtered = INVENTORY_ITEMS.filter(item => {
            const matchQ = !q || item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
            const matchLow = !lowOnly || isLowStock(item);
            return matchQ && matchLow;
        });

        if (!filtered.length) {
            tbody.innerHTML = '<tr><td colspan="9" class="text-center" style="color: var(--text-muted)">No inventory items found matching filters.</td></tr>';
            return;
        }

        filtered.forEach(item => {
            const val = (item.qty * item.cost);
            const statusBadge = isLowStock(item)
                ? '<span class="badge" style="background: var(--rose-soft); color: var(--rose-text); border: 1px solid #f3c4ca"><i data-lucide="alert-triangle" class="w-3 h-3 inline mr-1"></i>Low Stock</span>'
                : '<span class="badge badge-paid">OK</span>';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-semibold">${escapeHtml(item.name)}</td>
                <td style="color:var(--text-muted)">${escapeHtml(item.category)}</td>
                <td style="color:var(--text-muted)">${escapeHtml(item.type)}</td>
                <td class="tabular font-bold" style="text-align:right; ${isLowStock(item)?'color: var(--rose);':''}">${item.qty.toLocaleString('en-IN')}</td>
                <td style="color:var(--text-muted)">${escapeHtml(item.unit)}</td>
                <td class="tabular" style="text-align:right">₹ ${item.cost.toFixed(2)}</td>
                <td class="tabular font-bold" style="text-align:right">₹ ${val.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                <td>${statusBadge}</td>
                <td style="text-align:center">
                    <div class="flex items-center justify-center gap-2">
                        <button class="btn-ghost p-1.5 rounded" onclick="openEditInventoryItemModal('${escapeJsAttr(item.id || item._id)}')"><i data-lucide="edit-2" class="w-3.5 h-3.5" style="color: var(--primary)"></i></button>
                        <button class="btn-ghost p-1.5 rounded" onclick="deleteInventoryItem('${escapeJsAttr(item.id || item._id)}')"><i data-lucide="trash-2" class="w-3.5 h-3.5" style="color: var(--rose)"></i></button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
        lucide.createIcons({ nodes: [tbody] });
    }

    window.renderDashboardLowStock = function() {
        const container = document.getElementById('dashboard-low-stock-list');
        if (!container) return;
        container.innerHTML = '';
        
        const lowStockItems = INVENTORY_ITEMS.filter(isLowStock);
        
        // Reports page card
        const rptLowCard = document.querySelector('#rpt-panel-stock .stat-rose .stat-value');
        if (rptLowCard) rptLowCard.textContent = lowStockItems.length.toString();
        
        let totalVal = 0;
        let paperStock = 0;
        let inkStock = 0;
        INVENTORY_ITEMS.forEach(item => {
            totalVal += (item.qty * item.cost);
            if (item.category === 'Paper') paperStock += item.qty;
            if (item.category === 'Ink') inkStock += item.qty;
        });
        const rptValCard = document.querySelector('#rpt-panel-stock .stat-gold .stat-value');
        if (rptValCard) rptValCard.textContent = `₹ ${totalVal.toLocaleString('en-IN', {maximumFractionDigits:0})}`;
        const rptPaperCard = document.querySelector('#rpt-panel-stock .stat-sky .stat-value');
        if (rptPaperCard) rptPaperCard.textContent = `${paperStock.toLocaleString('en-IN')} sht`;
        const rptInkCard = document.querySelector('#rpt-panel-stock .stat-emerald .stat-value');
        if (rptInkCard) rptInkCard.textContent = `${inkStock.toLocaleString('en-IN')} L`;

        // Valuation report table
        const valuationTbody = document.getElementById('stock-valuation-tbody');
        if (valuationTbody) {
            valuationTbody.innerHTML = '';
            INVENTORY_ITEMS.forEach(item => {
                const tr = document.createElement('tr');
                const total = item.qty * item.cost;
                const status = isLowStock(item) ? '<span class="badge badge-outstanding">Low</span>' : '<span class="badge badge-paid">OK</span>';
                tr.innerHTML = `
                    <td class="font-semibold">${escapeHtml(item.name)}</td>
                    <td style="color:var(--text-muted)">${escapeHtml(item.category)}</td>
                    <td style="color:var(--text-muted)">${escapeHtml(item.unit)}</td>
                    <td class="tabular" style="text-align:right">${(item.qty + 1000).toLocaleString('en-IN')}</td>
                    <td class="tabular" style="text-align:right">1,000</td>
                    <td class="tabular font-bold" style="text-align:right; ${isLowStock(item)?'color:var(--rose-text)':''}">${item.qty.toLocaleString('en-IN')}</td>
                    <td class="tabular" style="text-align:right">₹ ${item.cost.toFixed(2)}</td>
                    <td class="tabular font-bold" style="text-align:right;color:var(--primary)">₹ ${total.toLocaleString('en-IN')}</td>
                    <td>${status}</td>
                `;
                valuationTbody.appendChild(tr);
            });
        }

        if (!lowStockItems.length) {
            container.innerHTML = `
                <div class="text-center py-6 text-sm" style="color: var(--text-muted)">
                    <i data-lucide="check-circle" class="w-8 h-8 mx-auto mb-2 text-emerald" style="color:var(--emerald)"></i>
                    All items are well stocked.
                </div>
            `;
            lucide.createIcons({ nodes: [container] });
            return;
        }

        lowStockItems.forEach(item => {
            const div = document.createElement('div');
            div.className = 'flex items-center justify-between p-3 rounded-xl';
            div.style.background = 'var(--rose-soft)';
            div.style.border = '1px solid #f3c4ca';
            div.innerHTML = `
                <div>
                    <div class="font-semibold text-sm text-strong">${escapeHtml(item.name)}</div>
                    <div class="text-xs text-muted" style="color: var(--text-muted)">Category: ${escapeHtml(item.category)}</div>
                </div>
                <div class="text-right">
                    <div class="font-bold text-sm" style="color: var(--rose)">${item.qty} ${escapeHtml(item.unit)}</div>
                    <div class="text-[10px] font-bold uppercase tracking-wider text-rose" style="color:var(--rose)">Low Stock</div>
                </div>
            `;
            container.appendChild(div);
        });
        lucide.createIcons({ nodes: [container] });
    }

    window.openAddInventoryItemModal = function() {
        var paperOpts = PRICING_DB.paper.types.map(function(t) { return '<option value="' + t.key + '">' + t.label + '</option>'; }).join('');
        var stickerOpts = PRICING_DB.sticker.types.map(function(t) { return '<option value="' + t.key + '">' + t.label + '</option>'; }).join('');
        var flexOpts = PRICING_DB.flex.types.map(function(t) { return '<option value="' + t.key + '">' + t.label + '</option>'; }).join('');
        var cats = DROPDOWN_SETTINGS.categories.map(function(c) { return '<option value="' + c + '">' + c + '</option>'; }).join('');
        var units = DROPDOWN_SETTINGS.units.map(function(u) { return '<option value="' + u + '">' + u + '</option>'; }).join('');
        var types = DROPDOWN_SETTINGS.materialTypes.map(function(t) { return '<option value="' + t + '">' + t + '</option>'; }).join('');

        openModal('<div class="font-serif text-2xl font-bold mb-1">Add New Item</div>'
            + '<div class="text-sm mb-5" style="color:var(--text-muted)">Add a stock item to the inventory</div>'
            + '<div class="space-y-4">'
            + '<div><label class="label">Item Mode</label>'
            + '<select class="select" id="ni-mode" onchange="onInventoryModeChange()">'
            + '<option value="paper">Paper</option><option value="sticker">Sticker</option><option value="flex">Flex</option><option value="lamination">Lamination</option><option value="cutting">Cutting</option><option value="custom">Custom / Manual</option></select></div>'
            + '<div id="ni-paper-config">'
            + '<div class="grid grid-cols-2 gap-3 mb-3"><div><label class="label">Paper Type</label><select class="select" id="ni-paper-type" onchange="onInventoryConfigChange()">' + paperOpts + '</select></div>'
            + '<div><label class="label">Print Side</label><select class="select" id="ni-paper-side" onchange="onInventoryConfigChange()"><option value="os">O/S — One Side</option><option value="fb">F/B — Both Sides</option></select></div></div></div>'
            + '<div id="ni-sticker-config" style="display:none"><div class="mb-3"><label class="label">Sticker Type</label><select class="select" id="ni-sticker-type" onchange="onInventoryConfigChange()">' + stickerOpts + '</select></div></div>'
            + '<div id="ni-flex-config" style="display:none"><div class="mb-3"><label class="label">Flex Material</label><select class="select" id="ni-flex-type" onchange="onInventoryConfigChange()">' + flexOpts + '</select></div></div>'
            + '<div id="ni-lamination-config" style="display:none">'
            + '<div class="grid grid-cols-2 gap-3 mb-3"><div><label class="label">Lamination Type</label><select class="select" id="ni-lamination-type" onchange="onInventoryConfigChange()"><option value="gloss">Gloss</option><option value="matte">Matte</option></select></div>'
            + '<div><label class="label">Print Side</label><select class="select" id="ni-lamination-side" onchange="onInventoryConfigChange()"><option value="os">O/S — One Side</option><option value="fb">F/B — Both Sides</option></select></div></div></div>'
            + '<div id="ni-cutting-config" style="display:none"><div class="mb-3"><label class="label">Cutting Type</label><select class="select" id="ni-cutting-type" onchange="onInventoryConfigChange()"><option value="normal">Normal</option><option value="half">Half</option><option value="full_shape">Full Shape</option></select></div></div>'
            + '<div id="ni-custom-config" style="display:none">'
            + '<div><label class="label">Item Name <span style="color:var(--rose)">*</span></label><input class="input" id="ni-name" placeholder="e.g. Art Paper 300gsm" /></div>'
            + '<div class="grid grid-cols-3 gap-3 mt-3"><div><label class="label">Category</label><select class="select" id="ni-category">' + cats + '</select></div>'
            + '<div><label class="label">Material Type</label><select class="select" id="ni-type">' + types + '</select></div>'
            + '<div><label class="label">Unit</label><select class="select" id="ni-unit">' + units + '</select></div></div></div>'
            + '<div id="ni-auto-fields">'
            + '<div class="p-3 rounded-lg mb-3" style="background:var(--surface-tint);border:1px solid var(--border)">'
            + '<div class="text-xs font-bold uppercase tracking-widest mb-1" style="color:var(--text-muted)">Auto-filled</div>'
            + '<div class="font-semibold" id="ni-auto-name">130 GSM (O/S)</div>'
            + '<div class="text-sm" style="color:var(--text-muted)">Rate: ₹<span id="ni-auto-rate">7</span> per sheet</div></div></div>'
            + '<div class="grid grid-cols-2 gap-3">'
            + '<div><label class="label">Initial Qty <span style="color:var(--rose)">*</span></label><input class="input font-mono" type="number" id="ni-qty" placeholder="e.g. 50" value="10" /></div>'
            + '<div><label class="label">Unit Cost (₹) <span style="color:var(--rose)">*</span></label><input class="input font-mono" type="number" step="0.01" id="ni-cost" placeholder="e.g. 2.50" value="7.00" /></div></div>'
            + '<button class="btn btn-primary w-full mt-2" onclick="saveNewInventoryItem()"><i data-lucide="plus" class="w-4 h-4"></i> Add Item</button>'
            + '</div>');
        onInventoryConfigChange();
    };

    window.onInventoryModeChange = function() {
        var mode = document.getElementById('ni-mode')?.value || 'custom';
        document.getElementById('ni-paper-config').style.display = mode === 'paper' ? '' : 'none';
        document.getElementById('ni-sticker-config').style.display = mode === 'sticker' ? '' : 'none';
        document.getElementById('ni-flex-config').style.display = mode === 'flex' ? '' : 'none';
        document.getElementById('ni-lamination-config').style.display = mode === 'lamination' ? '' : 'none';
        document.getElementById('ni-cutting-config').style.display = mode === 'cutting' ? '' : 'none';
        document.getElementById('ni-custom-config').style.display = mode === 'custom' ? '' : 'none';
        document.getElementById('ni-auto-fields').style.display = mode === 'custom' ? 'none' : '';
        if (mode !== 'custom') onInventoryConfigChange();
    };

    window.onInventoryConfigChange = function() {
        var mode = document.getElementById('ni-mode')?.value || 'custom';
        var name = '', rate = 0, unit = 'sheets', category = 'Paper', type = '';
        if (mode === 'paper') {
            var key = document.getElementById('ni-paper-type')?.value;
            var side = document.getElementById('ni-paper-side')?.value || 'os';
            var t = PRICING_DB.paper.types.find(function(x) { return x.key === key; });
            if (t) { name = t.label + ' (' + (side === 'os' ? 'O/S' : 'F/B') + ')'; rate = side === 'os' ? t.os : t.fb; type = t.label; }
            category = 'Paper'; unit = 'sheets';
        } else if (mode === 'sticker') {
            var key = document.getElementById('ni-sticker-type')?.value;
            var t = PRICING_DB.sticker.types.find(function(x) { return x.key === key; });
            if (t) { name = t.label; rate = t.rate; type = t.label; }
            category = 'Sticker'; unit = 'sheets';
        } else if (mode === 'flex') {
            var key = document.getElementById('ni-flex-type')?.value;
            var t = PRICING_DB.flex.types.find(function(x) { return x.key === key; });
            if (t) { name = t.label; rate = t.rate; type = t.label; }
            category = 'Flex'; unit = 'sqft';
        } else if (mode === 'lamination') {
            var key = document.getElementById('ni-lamination-type')?.value || 'gloss';
            var side = document.getElementById('ni-lamination-side')?.value || 'os';
            var lam = PRICING_DB.lamination[key];
            if (lam) {
                var label = key === 'gloss' ? 'Gloss' : 'Matte';
                name = 'Lamination: ' + label + ' (' + (side === 'os' ? 'O/S' : 'F/B') + ')';
                rate = side === 'os' ? lam.perSheetOS : lam.perSheetFB;
                type = label + ' Lamination';
            }
            category = 'Lamination'; unit = 'sheets';
        } else if (mode === 'cutting') {
            var key = document.getElementById('ni-cutting-type')?.value || 'normal';
            var cut = PRICING_DB.cutting[key];
            if (cut) {
                var label = key === 'normal' ? 'Normal' : key === 'half' ? 'Half' : 'Full Shape';
                name = 'Cutting: ' + label;
                rate = cut.perUnit;
                type = label + ' Cutting';
            }
            category = 'Cutting'; unit = 'pieces';
        }
        var nameEl = document.getElementById('ni-auto-name');
        var rateEl = document.getElementById('ni-auto-rate');
        var costEl = document.getElementById('ni-cost');
        if (nameEl) nameEl.textContent = name;
        if (rateEl) rateEl.textContent = rate;
        if (costEl) costEl.value = rate.toFixed(2);
        window._niAutoData = { name: name, category: category, type: type, unit: unit };
    };

    window.openEditInventoryItemModal = function(id) {
        const item = INVENTORY_ITEMS.find(x => String(x.id || x._id) === String(id));
        if (!item) return;
        const cats = DROPDOWN_SETTINGS.categories.map(c => `<option value="${escapeHtml(c)}" ${c===item.category?'selected':''}>${escapeHtml(c)}</option>`).join('');
        const units = DROPDOWN_SETTINGS.units.map(u => `<option value="${escapeHtml(u)}" ${u===item.unit?'selected':''}>${escapeHtml(u)}</option>`).join('');
        const types = DROPDOWN_SETTINGS.materialTypes.map(t => `<option value="${escapeHtml(t)}" ${t===item.type?'selected':''}>${escapeHtml(t)}</option>`).join('');

        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Edit Stock / Item</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Update inventory quantities or details</div>
            <div class="space-y-4">
                <div>
                    <label class="label">Item Name <span style="color:var(--rose)">*</span></label>
                    <input class="input" id="ei-name" value="${escapeHtml(item.name)}" />
                </div>
                <div class="grid grid-cols-3 gap-3">
                    <div>
                        <label class="label">Category</label>
                        <select class="select" id="ei-category">
                            ${cats}
                        </select>
                    </div>
                    <div>
                        <label class="label">Material Type</label>
                        <select class="select" id="ei-type">
                            ${types}
                        </select>
                    </div>
                    <div>
                        <label class="label">Unit</label>
                        <select class="select" id="ei-unit">
                            ${units}
                        </select>
                    </div>
                </div>
                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="label">Current Stock Qty <span style="color:var(--rose)">*</span></label>
                        <input class="input font-mono" type="number" id="ei-qty" value="${item.qty}" />
                    </div>
                    <div>
                        <label class="label">Unit Cost (₹) <span style="color:var(--rose)">*</span></label>
                        <input class="input font-mono" type="number" step="0.01" id="ei-cost" value="${item.cost}" />
                    </div>
                </div>
                <button class="btn btn-primary w-full mt-2" onclick="saveEditInventoryItem('${item.id || item._id}')"><i data-lucide="check" class="w-4 h-4"></i> Save Changes</button>
            </div>
        `);
    };

    window.saveNewInventoryItem = function() {
        var mode = document.getElementById('ni-mode')?.value || 'custom';
        var name, category, type, unit;
        if (mode !== 'custom' && window._niAutoData) {
            name = window._niAutoData.name;
            category = window._niAutoData.category;
            type = window._niAutoData.type;
            unit = window._niAutoData.unit;
        } else {
            name = (document.getElementById('ni-name')?.value || '').trim();
            category = document.getElementById('ni-category')?.value;
            type = document.getElementById('ni-type')?.value;
            unit = document.getElementById('ni-unit')?.value;
        }
        var qty = parseFloat(document.getElementById('ni-qty')?.value) || 0;
        var cost = parseFloat(document.getElementById('ni-cost')?.value) || 0;

        if (!name) { toast('Item name is required', 'alert-circle'); return; }
        const newItem = stampRecord({
            id: Date.now(),
            name, category, type, unit, qty, cost
        });
        INVENTORY_ITEMS.push(newItem);
        window.saveInventoryData();
        // Not routed through the outbox: a POST create isn't replay-safe (a retry
        // after an ambiguous failure could create a duplicate inventory item).
        if (window._serverAvailable) {
            apiPost('/inventory', newItem).then(function(saved) {
                if (saved && saved._id) {
                    newItem.id = saved._id;
                    newItem._id = saved._id;
                    window.saveInventoryData();
                    window.renderInventoryTable();
                }
            }).catch(function(e) {
                console.error('Failed to save new inventory item to server', e);
            });
        }
        window.renderInventoryTable();
        window.renderDashboardLowStock();
        document.getElementById('modalOverlay').style.display = 'none';
        toast(`Added "${name}" to inventory`, 'check-circle');
        logActivity('Inventory Added', 'Added <strong>' + name + '</strong> · Qty: ' + qty + ' ' + unit);
    };

    window.saveEditInventoryItem = function(id) {
        const item = INVENTORY_ITEMS.find(x => String(x.id || x._id) === String(id));
        if (!item) return;
        const name = document.getElementById('ei-name')?.value.trim();
        const category = document.getElementById('ei-category')?.value;
        const type = document.getElementById('ei-type')?.value;
        const unit = document.getElementById('ei-unit')?.value;
        const qty = parseFloat(document.getElementById('ei-qty')?.value) || 0;
        const cost = parseFloat(document.getElementById('ei-cost')?.value) || 0;

        if (!name) { toast('Item name is required', 'alert-circle'); return; }
        item.name = name;
        item.category = category;
        item.type = type;
        item.unit = unit;
        item.qty = qty;
        item.cost = cost;
        stampRecord(item, true);

        window.saveInventoryData();
        syncWrite('PUT', '/inventory/' + id, item);
        window.renderInventoryTable();
        window.renderDashboardLowStock();
        document.getElementById('modalOverlay').style.display = 'none';
        toast(`Updated "${name}" details`, 'check-circle');
        logActivity('Inventory Updated', 'Updated <strong>' + name + '</strong> · Qty: ' + qty);
    };

    window.deleteInventoryItem = function(id) {
        const idx = INVENTORY_ITEMS.findIndex(x => String(x.id || x._id) === String(id));
        if (idx === -1) return;
        const name = INVENTORY_ITEMS[idx].name;
        if (confirm(`Are you sure you want to delete "${name}" from inventory?`)) {
            INVENTORY_ITEMS.splice(idx, 1);
            window.saveInventoryData();
            window.renderInventoryTable();
            window.renderDashboardLowStock();
            syncWrite('DELETE', '/inventory/' + id);
            toast(`Deleted "${name}"`, 'check-circle');
            logActivity('Inventory Deleted', 'Deleted <strong>' + name + '</strong> from inventory');
        }
    };

    window.renderSettingsShortcuts = function() {
        const tbody = document.getElementById('settings-shortcuts-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        Object.keys(SHORTCUT_ITEMS).forEach(k => {
            const item = SHORTCUT_ITEMS[k];
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-mono font-semibold">${escapeHtml(k)}</td>
                <td>${escapeHtml(item.desc)}</td>
                <td class="tabular" style="text-align:right">₹ ${item.price.toFixed(2)}</td>
                <td>${escapeHtml(item.unit)}</td>
                <td style="text-align:center">
                    <button class="btn-ghost p-1 rounded" onclick="deleteShortcutKey('${escapeJsAttr(k)}')"><i data-lucide="trash-2" class="w-3.5 h-3.5" style="color:var(--rose)"></i></button>
                </td>
            `;
            tbody.appendChild(tr);
        });
        lucide.createIcons({ nodes: [tbody] });
    };

    window.openAddShortcutModal = function() {
        openModal(`
            <div class="font-serif text-2xl font-bold mb-1">Add Shortcut Key</div>
            <div class="text-sm mb-5" style="color:var(--text-muted)">Configure a new shortcut code expansion</div>
            <div class="space-y-4">
                <div>
                    <label class="label">Shortcut Code / Key <span style="color:var(--rose)">*</span></label>
                    <input class="input font-mono" id="nsh-key" placeholder="e.g. flex4x6" />
                </div>
                <div>
                    <label class="label">Expanded Description <span style="color:var(--rose)">*</span></label>
                    <input class="input" id="nsh-desc" placeholder="e.g. Flex printing 4x6 ft" />
                </div>
                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="label">Default Rate (₹) <span style="color:var(--rose)">*</span></label>
                        <input class="input font-mono" type="number" id="nsh-price" value="0.00" />
                    </div>
                    <div>
                        <label class="label">Default Unit</label>
                        <select class="select" id="nsh-unit">
                            ${DROPDOWN_SETTINGS.units.map(u => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('')}
                        </select>
                    </div>
                </div>
                <button class="btn btn-primary w-full mt-2" onclick="saveNewShortcutKey()"><i data-lucide="plus" class="w-4 h-4"></i> Add Shortcut</button>
            </div>
        `);
    };

    window.saveNewShortcutKey = function() {
        const key = document.getElementById('nsh-key')?.value.trim().toLowerCase();
        const desc = document.getElementById('nsh-desc')?.value.trim();
        const price = parseFloat(document.getElementById('nsh-price')?.value) || 0;
        const unit = document.getElementById('nsh-unit')?.value || 'sheet';

        if (!key) { toast('Shortcut key is required', 'alert-circle'); return; }
        if (!desc) { toast('Description is required', 'alert-circle'); return; }
        
        SHORTCUT_ITEMS[key] = { desc, price, unit };
        localStorage.setItem('fp_shortcut_items', JSON.stringify(SHORTCUT_ITEMS));
        syncWrite('PUT', '/settings/shortcut_items', { value: SHORTCUT_ITEMS });

        window.updatePOSDatalist();
        window.renderSettingsShortcuts();
        document.getElementById('modalOverlay').style.display = 'none';
        toast(`Shortcut "${key}" configured`, 'check-circle');
    };

    window.deleteShortcutKey = function(key) {
        if (confirm(`Delete shortcut code "${key}"?`)) {
            delete SHORTCUT_ITEMS[key];
            localStorage.setItem('fp_shortcut_items', JSON.stringify(SHORTCUT_ITEMS));
            syncWrite('PUT', '/settings/shortcut_items', { value: SHORTCUT_ITEMS });
            window.updatePOSDatalist();
            window.renderSettingsShortcuts();
            toast(`Shortcut "${key}" deleted`, 'check-circle');
        }
    };

    window.updatePOSDatalist = function() {
        const dl = document.getElementById('billingItemShortcuts');
        if (dl) {
            dl.innerHTML = Object.keys(SHORTCUT_ITEMS).map(k => {
                return `<option value="${escapeHtml(k)}">${escapeHtml(SHORTCUT_ITEMS[k].desc)}</option>`;
            }).join('');
        }
    }

    window.renderSettingsDropdownLists = function() {
        const renderList = (id, options, key) => {
            const list = document.getElementById(id);
            if (!list) return;
            list.innerHTML = '';
            options.forEach(opt => {
                const span = document.createElement('span');
                span.className = 'badge text-xs mr-1 mb-1 font-semibold flex items-center gap-1';
                span.style.background = 'var(--primary-soft)';
                span.style.color = 'var(--primary-text)';
                span.style.border = '1px solid #f3e0db';
                span.innerHTML = `${escapeHtml(opt)} <i data-lucide="x" class="w-3 h-3 cursor-pointer text-rose hover:scale-110" onclick="deleteDropdownOption('${escapeJsAttr(key)}', '${escapeJsAttr(opt)}')"></i>`;
                list.appendChild(span);
            });
            lucide.createIcons({ nodes: [list] });
        };

        renderList('settings-categories-list', DROPDOWN_SETTINGS.categories, 'categories');
        renderList('settings-units-list', DROPDOWN_SETTINGS.units, 'units');
        renderList('settings-types-list', DROPDOWN_SETTINGS.materialTypes, 'materialTypes');
    };

    window.addDropdownOption = function(key, inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;
        const val = input.value.trim();
        if (!val) { toast('Value cannot be empty', 'alert-circle'); return; }
        if (DROPDOWN_SETTINGS[key].includes(val)) { toast('Value already exists', 'alert-circle'); return; }
        
        DROPDOWN_SETTINGS[key].push(val);
        localStorage.setItem('fp_dropdown_settings', JSON.stringify(DROPDOWN_SETTINGS));
        input.value = '';
        window.renderSettingsDropdownLists();
        if (key === 'units' && typeof window.updateGstUnitsDatalist === 'function') window.updateGstUnitsDatalist();
        toast('Option added successfully', 'check-circle');
    };

    window.deleteDropdownOption = function(key, val) {
        const idx = DROPDOWN_SETTINGS[key].indexOf(val);
        if (idx !== -1) {
            DROPDOWN_SETTINGS[key].splice(idx, 1);
            localStorage.setItem('fp_dropdown_settings', JSON.stringify(DROPDOWN_SETTINGS));
            window.renderSettingsDropdownLists();
            if (key === 'units' && typeof window.updateGstUnitsDatalist === 'function') window.updateGstUnitsDatalist();
            toast('Option deleted', 'check-circle');
        }
    };

    window.updateDashboardStats = function() {
        var today = localDateStr(new Date());
        var todaySalesAmt = 0;
        var todayBilledAmt = 0;
        var todayBillsCount = 0;
        var todayCollectionsCount = 0;
        var totalSalesAmt = 0;
        var totalBilledAmt = 0;
        var totalBillsCount = BILLS.length;
        var totalOutstandingAmt = 0;
        var pendingOutstandingCount = 0;
        var totalSheetsCount = 0;

        var isStaff = Boolean(CURRENT_USER && CURRENT_USER.role === 'staff');
        var myName = isStaff ? CURRENT_USER.name : '';
        var myTodayBillsCount = 0;
        var myTodayPaid = 0;
        var myTodayPaidCount = 0;

        for (var i = 0; i < totalBillsCount; i++) {
            var b = BILLS[i];
            var paid = parseFloat(b.paid) || 0;
            var total = parseFloat(b.total) || 0;
            var due = total - paid;
            totalSalesAmt += paid;
            totalBilledAmt += total;
            if (due > 0) {
                totalOutstandingAmt += due;
                pendingOutstandingCount++;
            }
            totalSheetsCount += (parseFloat(b.calculated_sheet_count || b.calculatedSheetCount) || 0);

            if ((b.date || '').split('T')[0] === today) {
                todaySalesAmt += paid;
                todayBilledAmt += total;
                todayBillsCount++;
                if (paid > 0) todayCollectionsCount++;
                if (isStaff && (b.createdBy || '') === myName) {
                    myTodayBillsCount++;
                    myTodayPaid += (Number(b.paid) || 0);
                    var st = (b.status || '').toLowerCase();
                    if (st.includes('paid') && !st.includes('partial')) myTodayPaidCount++;
                }
            }
        }

        var expensesList = typeof EXPENSE_ENTRIES !== 'undefined' ? EXPENSE_ENTRIES : [];
        var totalExpensesAmt = 0;
        for (var j = 0; j < expensesList.length; j++) {
            totalExpensesAmt += (parseFloat(expensesList[j].amount) || 0);
        }

        var activeCustomersCount = 0;
        for (var k = 0; k < CUSTOMERS.length; k++) {
            if (CUSTOMERS[k].archived !== true) activeCustomersCount++;
        }

        var invList = typeof INVENTORY_ITEMS !== 'undefined' ? INVENTORY_ITEMS : [];
        var inventoryValueAmt = 0;
        var lowStockCount = 0;
        for (var m = 0; m < invList.length; m++) {
            var invItem = invList[m];
            var invQty = parseFloat(invItem.qty) || 0;
            inventoryValueAmt += ((parseFloat(invItem.price) || 0) * invQty);
            if (invQty < 5) lowStockCount++;
        }

        var profitAmt = totalSalesAmt - totalExpensesAmt;

        var fmt = function(v) { return '₹ ' + Math.round(v).toLocaleString('en-IN'); };
        var el = function(id) { return document.getElementById(id); };

        // Today cards (4-card dashboard: Today Sales, Today Bills count, Outstanding, Low Stock)
        if (el('dash-revenue')) el('dash-revenue').textContent = fmt(todaySalesAmt);
        if (el('dash-revenue-sub')) el('dash-revenue-sub').textContent = todayCollectionsCount + ' collections today';
        // Today's Bills shows COUNT not amount
        if (el('dash-billed')) el('dash-billed').textContent = todayBillsCount;
        if (el('dash-billed-sub')) el('dash-billed-sub').textContent = todayBillsCount + ' bills issued';

        // Total/Dynamic cards
        if (el('dash-total-sales')) el('dash-total-sales').textContent = fmt(totalSalesAmt);
        if (el('dash-total-bills')) el('dash-total-bills').textContent = totalBillsCount;
        if (el('dash-outstanding')) el('dash-outstanding').textContent = fmt(totalOutstandingAmt);
        if (el('dash-outstanding-sub')) el('dash-outstanding-sub').textContent = pendingOutstandingCount + ' bills pending';

        if (el('dash-customers-count')) el('dash-customers-count').textContent = activeCustomersCount;
        if (el('dash-inventory-value')) el('dash-inventory-value').textContent = fmt(inventoryValueAmt);
        if (el('dash-profit')) {
            el('dash-profit').textContent = fmt(profitAmt);
            el('dash-profit').style.color = profitAmt >= 0 ? 'var(--emerald-text)' : 'var(--rose-text)';
        }
        if (el('dash-expenses')) el('dash-expenses').textContent = fmt(totalExpensesAmt);
        if (el('dash-total-sheets')) el('dash-total-sheets').textContent = Math.round(totalSheetsCount).toLocaleString('en-IN');
        if (el('dash-low-stock-count')) el('dash-low-stock-count').textContent = lowStockCount;

        // Header snapshot
        if (el('snapshot-timestamp')) {
            var now = new Date();
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            el('snapshot-timestamp').textContent = 'As of ' + now.getDate() + ' ' + months[now.getMonth()] + ' ' + now.getFullYear() + ' · ' + now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
        }

        // Staff dashboard
        if (isStaff) {
            var myPending = myTodayBillsCount - myTodayPaidCount;
            if (el('dash-staff-bills')) el('dash-staff-bills').textContent = myTodayBillsCount;
            if (el('dash-staff-bills-sub')) el('dash-staff-bills-sub').textContent = myTodayPaidCount + ' paid · ' + myPending + ' outstanding';
            if (el('dash-staff-revenue')) el('dash-staff-revenue').innerHTML = '₹ ' + Math.round(myTodayPaid).toLocaleString('en-IN') + '<span class="text-base font-normal" style="color: var(--text-muted)">.00</span>';
        }
    };

    window.renderDashboardRecentBills = function() {
        const tbody = document.getElementById('dashboard-recent-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        const recent = BILLS.slice().reverse().slice(0, 6);
        if (!recent.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="color:var(--text-muted)">No bills created yet.</td></tr>';
            return;
        }

        recent.forEach(b => {
            const tr = document.createElement('tr');
            tr.style.cursor = 'pointer';
            const badgeClass = b.status && b.status.toLowerCase().includes('paid') ? 'badge-paid' : (b.status && b.status.toLowerCase().includes('partial') ? 'badge-partial' : 'badge-outstanding');
            const initials = (b.createdBy || '').charAt(0).toUpperCase();
            
            tr.innerHTML = `
                <td class="font-mono font-semibold" style="color: var(--primary)">${escapeHtml(b.inv)}</td>
                <td class="font-semibold">${escapeHtml(b.customer)}</td>
                <td class="admin-only-view">
                    <div class="flex items-center gap-2">
                        <div class="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold" style="background: var(--gold-soft); color: var(--gold-strong); border: 1px solid #ecd99a">${escapeHtml(initials)}</div>
                        <span class="text-sm font-semibold">${escapeHtml(b.createdBy||'')}</span>
                    </div>
                </td>
                <td class="tabular font-bold" style="text-align: right">₹ ${Number(b.total).toLocaleString('en-IN')}</td>
                <td><span class="badge ${badgeClass}">${escapeHtml(b.status)}</span></td>
                <td style="white-space:nowrap">
                    <button class="btn btn-ghost p-1" title="Edit" onclick="event.stopPropagation();window.openEditBill('${escapeJsAttr(b.inv)}')"><i data-lucide="pencil" class="w-3.5 h-3.5" style="color:var(--primary)"></i></button>
                    <button class="btn btn-ghost p-1" title="View" onclick="event.stopPropagation();window.openBillDetailsByName('${escapeJsAttr(b.inv)}')"><i data-lucide="eye" class="w-3.5 h-3.5" style="color:var(--text-muted)"></i></button>
                </td>
            `;
            lucide.createIcons({ nodes: [tr] });
            tbody.appendChild(tr);
        });
    }

    // Connect filter/search event listeners in Inventory Page
    document.getElementById('inventory-search')?.addEventListener('input', () => window.renderInventoryTable());
    document.getElementById('inventory-filter-low-stock')?.addEventListener('change', () => window.renderInventoryTable());

    /* Dynamic Inline Calculator Event Hooks completed */

    /* ============================================================
       GST BILLING ENGINE - JS LOGIC & EVENT LISTENERS
    ============================================================ */
    ;(function() {
    
    let EDIT_GST_BILL_ID = null;

    window.openEditGstBill = function(invId) {
        const bill = BILLS.find(b => b.inv === invId);
        if (!bill) { toast('GST Bill not found', 'alert-circle'); return; }

        EDIT_GST_BILL_ID = invId;

        // Populate fields
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val !== undefined && val !== null ? val : '';
        };

        setVal('gstBuyerCompany', bill.buyerCompany || bill.customer);
        setVal('gstBuyerName', bill.buyerName);
        setVal('gstBuyerGSTIN', bill.buyerGSTIN);
        setVal('gstBuyerPAN', bill.buyerPAN);
        setVal('gstBuyerAddress', bill.buyerAddress);
        setVal('gstBuyerCity', bill.buyerCity);
        setVal('gstBuyerPhone', bill.phone);
        setVal('gstBuyerEmail', bill.buyerEmail);

        // Consignee
        setVal('gstConsigneeCompany', bill.consigneeCompany);
        setVal('gstConsigneeGSTIN', bill.consigneeGSTIN);
        setVal('gstConsigneeAddress', bill.consigneeAddress);

        // State selectors
        const buyerStateSel = document.getElementById('gstBuyerState');
        if (buyerStateSel) {
            buyerStateSel.value = bill.buyerState || '';
            const code = buyerStateSel.options[buyerStateSel.selectedIndex]?.dataset.code || '00';
            setVal('gstBuyerStateCode', code);
        }

        const consigneeStateSel = document.getElementById('gstConsigneeState');
        if (consigneeStateSel) {
            consigneeStateSel.value = bill.consigneeState || '';
            const code = consigneeStateSel.options[consigneeStateSel.selectedIndex]?.dataset.code || '00';
            setVal('gstConsigneeStateCode', code);
        }

        // References
        setVal('gstInvoiceNo', bill.inv);
        setVal('gstInvoiceDate', bill.date);
        setVal('gstDueDate', bill.dueDate);
        setVal('gstPlaceSupply', bill.placeOfSupply);
        setVal('gstDeliveryNote', bill.deliveryNote);
        setVal('gstModePayment', bill.modeTermsPayment);
        setVal('gstRefNo', bill.refNo);
        setVal('gstOtherReferences', bill.otherReferences);
        setVal('gstBuyersOrderNo', bill.buyersOrderNo);
        setVal('gstOrderDate', bill.orderDate);
        setVal('gstDispatchDocNo', bill.dispatchDocNo);
        setVal('gstDeliveryNoteDate', bill.deliveryNoteDate);
        setVal('gstDispatchedThrough', bill.dispatchedThrough);
        setVal('gstDestination', bill.destination);
        setVal('gstTermsDelivery', bill.termsOfDelivery);
        setVal('gstEwayBillNo', bill.eWayBillNo);

        // Radios
        const setRadio = (name, val) => {
            const radios = document.getElementsByName(name);
            radios.forEach(r => {
                r.checked = r.value === val;
            });
        };
        setRadio('gstReverseCharge', bill.reverseCharge || 'No');
        setRadio('gstTaxReverseCharge', bill.taxPayableReverseCharge || 'No');

        // Payment
        const pmSelect = document.getElementById('gstPaymentMethod');
        if (pmSelect) pmSelect.value = bill.paymentMethod || 'Credit';
        setVal('gstAmountPaid', bill.paid);

        // Populate table items
        const container = document.getElementById('gstLineItemsContainer');
        if (container) {
            container.innerHTML = '';
            let items = bill.items || [];
            if (typeof items === 'string') {
                try { items = JSON.parse(items); } catch(e) { items = []; }
            }
            if (items.length) {
                items.forEach(item => {
                    window.addGstRow(item);
                });
            } else {
                window.addGstRow();
            }
        }

        // Recalc
        window.recalcGstInvoice();

        // Show edit banner
        const editBanner = document.getElementById('gst-edit-mode-banner');
        if (editBanner) editBanner.style.display = 'flex';
        const editInvId = document.getElementById('gst-edit-mode-inv-id');
        if (editInvId) editInvId.textContent = invId;

        // Change button text
        const submitBtn = document.getElementById('gstSubmitInvoiceBtn');
        if (submitBtn) {
            submitBtn.innerHTML = '<i data-lucide="save" class="w-4 h-4"></i> Save Changes';
            lucide.createIcons({ nodes: [submitBtn] });
        }

        // Switch tabs to Create GST Invoice
        const createTabBtn = document.getElementById('gstTabCreateBtn');
        if (createTabBtn) {
            createTabBtn.click();
        }

        // Navigate to GST page
        goto('gst-billing');
        toast(`Editing GST Invoice ${invId}`, 'pencil');
    };

    window.cancelEditGstBill = function() {
        EDIT_GST_BILL_ID = null;

        // Hide edit banner
        const editBanner = document.getElementById('gst-edit-mode-banner');
        if (editBanner) editBanner.style.display = 'none';

        // Restore button text
        const submitBtn = document.getElementById('gstSubmitInvoiceBtn');
        if (submitBtn) {
            submitBtn.innerHTML = '<i data-lucide="file-plus" class="w-4 h-4"></i> Generate GST Invoice';
            lucide.createIcons({ nodes: [submitBtn] });
        }

        // Reset form
        window.resetGstInvoiceForm();

        // Switch to Invoices List
        const listTabBtn = document.getElementById('gstTabListBtn');
        if (listTabBtn) {
            listTabBtn.click();
        }

        toast('GST Edit cancelled');
    };

    window.updateGstUnitsDatalist = function() {
        const dl = document.getElementById('gstUnitsDatalist');
        if (dl) {
            dl.innerHTML = DROPDOWN_SETTINGS.units.map(u => {
                return `<option value="${u}">${u}</option>`;
            }).join('');
        }
    };
    
    // Tab switching between Create GST Invoice and GST Invoices List
    const tabBtns = document.querySelectorAll('#gst-billing-tabs button');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const tab = btn.dataset.gstTab;
            if (tab === 'create') {
                document.getElementById('gst-panel-create').style.display = 'block';
                document.getElementById('gst-panel-list').style.display = 'none';
            } else {
                document.getElementById('gst-panel-create').style.display = 'none';
                document.getElementById('gst-panel-list').style.display = 'block';
                renderGstInvoicesList();
            }
        });
    });

    // Populate default dates on load
    function initGstDates() {
        const today = typeof localDateStr === 'function' ? localDateStr(new Date()) : new Date().toLocaleDateString('sv-SE');
        const dateInput = document.getElementById('gstInvoiceDate');
        if (dateInput) dateInput.value = today;
        
        const dueDateInput = document.getElementById('gstDueDate');
        if (dueDateInput) {
            const nextMonth = new Date();
            nextMonth.setDate(nextMonth.getDate() + 30);
            dueDateInput.value = typeof localDateStr === 'function' ? localDateStr(nextMonth) : nextMonth.toLocaleDateString('sv-SE');
        }
        
        const orderDateInput = document.getElementById('gstOrderDate');
        if (orderDateInput) orderDateInput.value = today;
        
        const delNoteDateInput = document.getElementById('gstDeliveryNoteDate');
        if (delNoteDateInput) delNoteDateInput.value = today;
        
        const placeSupplyInput = document.getElementById('gstPlaceSupply');
        if (placeSupplyInput) placeSupplyInput.value = 'Telangana';
    }

    // State selectors changes
    const buyerStateSel = document.getElementById('gstBuyerState');
    if (buyerStateSel) {
        buyerStateSel.addEventListener('change', () => {
            const selectedOpt = buyerStateSel.options[buyerStateSel.selectedIndex];
            const code = selectedOpt.dataset.code || '00';
            const stateName = selectedOpt.value;
            
            const buyerCodeInput = document.getElementById('gstBuyerStateCode');
            if (buyerCodeInput) buyerCodeInput.value = code;
            
            const placeSupplyInput = document.getElementById('gstPlaceSupply');
            if (placeSupplyInput) placeSupplyInput.value = stateName;
            
            // Recalc CGST/SGST vs IGST
            recalcGstInvoice();
        });
    }

    const consigneeStateSel = document.getElementById('gstConsigneeState');
    if (consigneeStateSel) {
        consigneeStateSel.addEventListener('change', () => {
            const selectedOpt = consigneeStateSel.options[consigneeStateSel.selectedIndex];
            const code = selectedOpt.dataset.code || '00';
            
            const consigneeCodeInput = document.getElementById('gstConsigneeStateCode');
            if (consigneeCodeInput) consigneeCodeInput.value = code;
        });
    }

    // Copy Buyer Details to Consignee
    const copyBuyerBtn = document.getElementById('gstCopyBuyerBtn');
    if (copyBuyerBtn) {
        copyBuyerBtn.addEventListener('click', () => {
            const fields = [
                { src: 'gstBuyerCompany', dest: 'gstConsigneeCompany' },
                { src: 'gstBuyerGSTIN', dest: 'gstConsigneeGSTIN' },
                { src: 'gstBuyerAddress', dest: 'gstConsigneeAddress' }
            ];
            fields.forEach(f => {
                const srcEl = document.getElementById(f.src);
                const destEl = document.getElementById(f.dest);
                if (srcEl && destEl) destEl.value = srcEl.value;
            });
            
            // Handle address enrichment with city
            const city = document.getElementById('gstBuyerCity')?.value || '';
            const addr = document.getElementById('gstBuyerAddress')?.value || '';
            const consigneeAddr = document.getElementById('gstConsigneeAddress');
            if (consigneeAddr && city) {
                consigneeAddr.value = addr + (addr ? ', ' : '') + city;
            }
            
            // Copy state dropdown
            const bState = document.getElementById('gstBuyerState')?.value || '';
            const cStateSel = document.getElementById('gstConsigneeState');
            if (cStateSel && bState) {
                cStateSel.value = bState;
                const event = new Event('change');
                cStateSel.dispatchEvent(event);
            }
            
            toast('Buyer details copied to Consignee', 'check-circle');
        });
    }

    // Generate consecutive GST invoice numbers
    window.getNextGstInvoiceNo = function() {
        let maxNum = 0;
        BILLS.forEach(b => {
            if (b.type === 'GST' && b.inv && b.inv.startsWith('GST-')) {
                const parts = b.inv.split('-');
                const num = parseInt(parts[1]);
                if (!isNaN(num) && num > maxNum) maxNum = num;
            }
        });
        return 'GST-' + String(maxNum + 1).padStart(3, '0');
    }

    // Generate consecutive normal invoice numbers
    window.getNextNormalInvoiceNo = function() {
        let maxNum = 0;
        BILLS.forEach(b => {
            if (b.type !== 'GST' && b.inv && b.inv.startsWith('INV-')) {
                const parts = b.inv.split('-');
                const num = parseInt(parts[1]);
                if (!isNaN(num) && num > maxNum) maxNum = num;
            }
        });
        return 'INV-' + String(maxNum + 1).padStart(3, '0');
    }

    // Numbers in words helper (Indian format)
    window.convertNumberToWords = function(num) {
        return window.SFBilling.convertNumberToWords(num);
    }

    // Dynamic row addition & recalculation
    const lineContainer = document.getElementById('gstLineItemsContainer');
    const addItemBtn = document.getElementById('gstAddItemBtn');
    
    if (addItemBtn) {
        addItemBtn.addEventListener('click', () => {
            addGstRow();
        });
    }

    window.addGstRow = function(item = {}) {
        if (!lineContainer) return;
        
        const row = document.createElement('tr');
        row.className = 'gst-li-row border-b hover:bg-gray-50/50';
        row.style.borderColor = 'var(--border)';
        
        const count = lineContainer.querySelectorAll('.gst-li-row').length + 1;
        
        const name = item.name || '';
        const desc = item.description || '';
        const hsn = item.hsn || '';
        const qty = item.qty !== undefined ? item.qty : 1;
        const rate = item.price !== undefined ? item.price : 0;
        const unit = item.unit || 'Nos';
        const disc = item.discountPercent !== undefined ? item.discountPercent : 0;
        const gstRate = item.gstRate !== undefined ? item.gstRate : 18;
        
        row.innerHTML = `
            <td class="text-center py-2 font-mono text-muted gst-li-index">${count}</td>
            <td>
                <input class="input w-full font-semibold gst-li-name" placeholder="Item/Service Name" value="${name}" list="billingItemShortcuts" autocomplete="off" />
            </td>
            <td>
                <input class="input w-full text-muted gst-li-desc" placeholder="Print specs (optional)" value="${desc}" />
            </td>
            <td>
                <input class="input w-full text-center font-mono gst-li-hsn" placeholder="HSN/SAC" value="${hsn}" />
            </td>
            <td>
                <input class="input w-full text-right font-mono gst-li-qty" type="number" step="any" min="0" placeholder="0.00" value="${qty}" />
            </td>
            <td>
                <input class="input w-full gst-li-unit" placeholder="Unit" value="${unit}" list="gstUnitsDatalist" autocomplete="off" />
            </td>
            <td>
                <input class="input w-full text-right font-mono gst-li-rate" type="number" step="0.01" min="0" placeholder="0.00" value="${rate}" />
            </td>
            <td>
                <input class="input w-full text-right font-mono gst-li-disc" type="number" step="0.1" min="0" max="100" placeholder="0" value="${disc}" />
            </td>
            <td class="text-right py-2 font-mono font-semibold gst-li-taxval">₹ 0.00</td>
            <td>
                <select class="select w-full font-semibold text-center gst-li-gstrate">
                    <option value="0" ${gstRate == 0 ? 'selected' : ''}>0%</option>
                    <option value="5" ${gstRate == 5 ? 'selected' : ''}>5%</option>
                    <option value="12" ${gstRate == 12 ? 'selected' : ''}>12%</option>
                    <option value="18" ${gstRate == 18 ? 'selected' : ''}>18%</option>
                    <option value="28" ${gstRate == 28 ? 'selected' : ''}>28%</option>
                </select>
            </td>
            <td class="text-right py-2 font-mono gst-li-cgst gst-cgst-sgst-col">₹ 0.00</td>
            <td class="text-right py-2 font-mono gst-li-sgst gst-cgst-sgst-col">₹ 0.00</td>
            <td class="text-right py-2 font-mono gst-li-igst gst-igst-col hidden">₹ 0.00</td>
            <td class="text-right py-2 font-mono font-bold gst-li-total" style="color:var(--text-strong)">₹ 0.00</td>
            <td class="text-center py-2">
                <button class="btn btn-ghost p-1 rounded hover:bg-rose/5 gst-li-del-btn" type="button" title="Delete Row">
                    <i data-lucide="trash-2" class="w-4 h-4" style="color:var(--rose)"></i>
                </button>
            </td>
        `;
        
        lineContainer.appendChild(row);
        lucide.createIcons({ nodes: [row] });
        
        // Auto-grow fields for GST inputs
        if (typeof makeInputAutoGrow === 'function') {
            makeInputAutoGrow(row.querySelector('.gst-li-name'), 24, 150);
            makeInputAutoGrow(row.querySelector('.gst-li-desc'), 24, 150);
            makeInputAutoGrow(row.querySelector('.gst-li-hsn'), 24, 80);
            makeInputAutoGrow(row.querySelector('.gst-li-qty'), 24, 70);
            makeInputAutoGrow(row.querySelector('.gst-li-unit'), 24, 70);
            makeInputAutoGrow(row.querySelector('.gst-li-rate'), 24, 80);
            makeInputAutoGrow(row.querySelector('.gst-li-disc'), 24, 60);
        }

        // Add event listeners for dynamic recalculation
        const inputs = row.querySelectorAll('input, select');
        inputs.forEach(inp => {
            inp.addEventListener('input', () => recalcGstInvoice());
        });
        
        // Add shortcut fill listener on Name field
        const nameInput = row.querySelector('.gst-li-name');
        nameInput.addEventListener('input', (e) => {
            const val = e.target.value;
            const shortcut = getShortcutForName(val);
            if (shortcut) {
                const rateEl = row.querySelector('.gst-li-rate');
                const unitEl = row.querySelector('.gst-li-unit');
                const hsnEl = row.querySelector('.gst-li-hsn');
                
                rateEl.value = shortcut.price || 0;
                unitEl.value = shortcut.unit || 'Nos';
                if (shortcut.hsn) hsnEl.value = shortcut.hsn;
                if (shortcut.desc) nameInput.value = shortcut.desc;
                
                // Dispatch events to trigger auto-grow recalculation
                rateEl.dispatchEvent(new Event('input'));
                unitEl.dispatchEvent(new Event('input'));
                if (shortcut.hsn) hsnEl.dispatchEvent(new Event('input'));
                
                recalcGstInvoice();
            }
        });
        
        // Delete button listener
        row.querySelector('.gst-li-del-btn').addEventListener('click', () => {
            row.remove();
            updateGstLineIndexes();
            recalcGstInvoice();
        });
        
        updateGstLineIndexes();
        recalcGstInvoice();
    }

    function updateGstLineIndexes() {
        if (!lineContainer) return;
        const rows = lineContainer.querySelectorAll('.gst-li-row');
        rows.forEach((row, idx) => {
            row.querySelector('.gst-li-index').textContent = idx + 1;
        });
    }

    // Main Calculations Engine
    window.recalcGstInvoice = function() {
        if (!lineContainer) return;
        
        const isInterstate = (document.getElementById('gstBuyerStateCode')?.value || '36') !== '36';
        
        // Toggle Column visibility headers & footers
        const cgstSgstHeaders = document.querySelectorAll('.gst-cgst-sgst-header');
        const cgstSgstFooters = document.querySelectorAll('.gst-cgst-sgst-footer');
        const igstHeaders = document.querySelectorAll('.gst-igst-header');
        const igstFooters = document.querySelectorAll('.gst-igst-footer');
        
        if (isInterstate) {
            cgstSgstHeaders.forEach(el => el.classList.add('hidden'));
            cgstSgstFooters.forEach(el => el.classList.add('hidden'));
            igstHeaders.forEach(el => el.classList.remove('hidden'));
            igstFooters.forEach(el => el.classList.remove('hidden'));
        } else {
            cgstSgstHeaders.forEach(el => el.classList.remove('hidden'));
            cgstSgstFooters.forEach(el => el.classList.remove('hidden'));
            igstHeaders.forEach(el => el.classList.add('hidden'));
            igstFooters.forEach(el => el.classList.add('hidden'));
        }
        
        let totalQty = 0;
        let grandTaxable = 0;
        let grandCGST = 0;
        let grandSGST = 0;
        let grandIGST = 0;
        let grandTotal = 0;
        
        const hsnGroupings = {};
        
        const rows = lineContainer.querySelectorAll('.gst-li-row');
        rows.forEach(row => {
            // Toggle row cells
            const cgstSgstCols = row.querySelectorAll('.gst-cgst-sgst-col');
            const igstCols = row.querySelectorAll('.gst-igst-col');
            if (isInterstate) {
                cgstSgstCols.forEach(el => el.classList.add('hidden'));
                igstCols.forEach(el => el.classList.remove('hidden'));
            } else {
                cgstSgstCols.forEach(el => el.classList.remove('hidden'));
                igstCols.forEach(el => el.classList.add('hidden'));
            }
            
            const qty = parseFloat(row.querySelector('.gst-li-qty').value) || 0;
            const rate = parseFloat(row.querySelector('.gst-li-rate').value) || 0;
            const disc = parseFloat(row.querySelector('.gst-li-disc').value) || 0;
            const gstRate = parseFloat(row.querySelector('.gst-li-gstrate').value) || 0;
            const hsn = row.querySelector('.gst-li-hsn').value.trim() || '—';
            
            // Taxable Value = Qty * Rate - Discount
            const lineSub = qty * rate;
            const lineTaxable = lineSub * (1 - disc / 100);
            
            let cgst = 0, sgst = 0, igst = 0;
            if (isInterstate) {
                igst = lineTaxable * (gstRate / 100);
            } else {
                cgst = lineTaxable * ((gstRate / 2) / 100);
                sgst = lineTaxable * ((gstRate / 2) / 100);
            }
            
            const lineAmt = lineTaxable + cgst + sgst + igst;
            
            // Update labels
            row.querySelector('.gst-li-taxval').textContent = '₹ ' + lineTaxable.toFixed(2);
            row.querySelector('.gst-li-cgst').textContent = '₹ ' + cgst.toFixed(2);
            row.querySelector('.gst-li-sgst').textContent = '₹ ' + sgst.toFixed(2);
            row.querySelector('.gst-li-igst').textContent = '₹ ' + igst.toFixed(2);
            row.querySelector('.gst-li-total').textContent = '₹ ' + lineAmt.toFixed(2);
            
            totalQty += qty;
            grandTaxable += lineTaxable;
            grandCGST += cgst;
            grandSGST += sgst;
            grandIGST += igst;
            grandTotal += lineAmt;
            
            // HSN Groupings
            if (qty > 0 && rate > 0) {
                if (!hsnGroupings[hsn]) {
                    hsnGroupings[hsn] = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
                }
                hsnGroupings[hsn].taxable += lineTaxable;
                hsnGroupings[hsn].cgst += cgst;
                hsnGroupings[hsn].sgst += sgst;
                hsnGroupings[hsn].igst += igst;
                hsnGroupings[hsn].total += (cgst + sgst + igst);
            }
        });
        
        // Update footers
        document.getElementById('gstTotalQty').textContent = totalQty.toFixed(2);
        document.getElementById('gstTotalTaxable').textContent = '₹ ' + grandTaxable.toFixed(2);
        document.getElementById('gstTotalCGST').textContent = '₹ ' + grandCGST.toFixed(2);
        document.getElementById('gstTotalSGST').textContent = '₹ ' + grandSGST.toFixed(2);
        document.getElementById('gstTotalIGST').textContent = '₹ ' + grandIGST.toFixed(2);
        document.getElementById('gstGrandTotal').textContent = '₹ ' + grandTotal.toFixed(2);
        
        // Render HSN summary table
        const summaryTbody = document.getElementById('gstTaxSummaryBody');
        if (summaryTbody) {
            summaryTbody.innerHTML = '';
            const hsnKeys = Object.keys(hsnGroupings);
            if (!hsnKeys.length) {
                summaryTbody.innerHTML = '<tr><td colspan="6" class="text-center py-2 text-muted">No items added</td></tr>';
            } else {
                hsnKeys.forEach(hsn => {
                    const g = hsnGroupings[hsn];
                    summaryTbody.innerHTML += `
                        <tr class="border-b" style="border-color:var(--border)">
                            <td class="py-1.5 font-mono">${hsn}</td>
                            <td class="py-1.5 text-right font-mono">₹ ${g.taxable.toFixed(2)}</td>
                            <td class="py-1.5 text-right font-mono">₹ ${g.cgst.toFixed(2)}</td>
                            <td class="py-1.5 text-right font-mono">₹ ${g.sgst.toFixed(2)}</td>
                            <td class="py-1.5 text-right font-mono">₹ ${g.igst.toFixed(2)}</td>
                            <td class="py-1.5 text-right font-mono font-semibold">₹ ${g.total.toFixed(2)}</td>
                        </tr>
                    `;
                });
            }
            
            document.getElementById('gstSummaryTaxableTotal').textContent = '₹ ' + grandTaxable.toFixed(2);
            document.getElementById('gstSummaryCGSTTotal').textContent = '₹ ' + grandCGST.toFixed(2);
            document.getElementById('gstSummarySGSTTotal').textContent = '₹ ' + grandSGST.toFixed(2);
            document.getElementById('gstSummaryIGSTTotal').textContent = '₹ ' + grandIGST.toFixed(2);
            document.getElementById('gstSummaryTaxTotal').textContent = '₹ ' + (grandCGST + grandSGST + grandIGST).toFixed(2);
        }
        
        // Words Converter
        const wordsAmt = convertNumberToWords(grandTotal);
        const wordsTax = convertNumberToWords(grandCGST + grandSGST + grandIGST);
        
        const wordsAmtEl = document.getElementById('gstWordsAmount');
        if (wordsAmtEl) wordsAmtEl.textContent = wordsAmt;
        const wordsTaxEl = document.getElementById('gstWordsTax');
        if (wordsTaxEl) wordsTaxEl.textContent = wordsTax;
    }

    // Reset Form
    window.resetGstInvoiceForm = function() {
        // Fresh idempotency key for the next create attempt
        gstBillClientRequestId = generateClientRequestId();
        const fields = [
            'gstBuyerCompany', 'gstBuyerName', 'gstBuyerGSTIN', 'gstBuyerPAN', 'gstBuyerAddress', 'gstBuyerCity',
            'gstBuyerPhone', 'gstBuyerEmail', 'gstConsigneeCompany', 'gstConsigneeGSTIN', 'gstConsigneeAddress',
            'gstDeliveryNote', 'gstModePayment', 'gstRefNo', 'gstOtherReferences', 'gstBuyersOrderNo', 'gstDispatchDocNo',
            'gstDispatchedThrough', 'gstDestination', 'gstTermsDelivery', 'gstEwayBillNo', 'gstPlaceSupply', 'gstAmountPaid'
        ];
        fields.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        
        const stateSels = ['gstBuyerState', 'gstConsigneeState'];
        stateSels.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        
        const codeFields = ['gstBuyerStateCode', 'gstConsigneeStateCode'];
        codeFields.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        
        const rcRadios = document.getElementsByName('gstReverseCharge');
        rcRadios.forEach(r => r.checked = r.value === 'No');
        
        const trcRadios = document.getElementsByName('gstTaxReverseCharge');
        trcRadios.forEach(r => r.checked = r.value === 'No');
        
        const pmSelect = document.getElementById('gstPaymentMethod');
        if (pmSelect) pmSelect.value = 'Credit';
        
        const paidInput = document.getElementById('gstAmountPaid');
        if (paidInput) paidInput.value = '';
        
        initGstDates();
        
        if (lineContainer) {
            lineContainer.innerHTML = '';
            // Add a single default empty row
            addGstRow();
        }
        
        // Set next sequential Invoice number
        const nextInv = getNextGstInvoiceNo();
        const noInput = document.getElementById('gstInvoiceNo');
        if (noInput) noInput.value = nextInv;
        
        recalcGstInvoice();
    }

    const resetFormBtn = document.getElementById('gstResetFormBtn');
    if (resetFormBtn) {
        resetFormBtn.addEventListener('click', () => {
            if (confirm('Are you sure you want to reset this form?')) {
                resetGstInvoiceForm();
            }
        });
    }

    // Submit GST Invoice
    const submitBtn = document.getElementById('gstSubmitInvoiceBtn');
    if (submitBtn) {
        submitBtn.addEventListener('click', async () => {
            // Validation
            const buyerCompany = document.getElementById('gstBuyerCompany')?.value?.trim();
            const buyerName = document.getElementById('gstBuyerName')?.value?.trim();
            const buyerGSTIN = document.getElementById('gstBuyerGSTIN')?.value?.trim().toUpperCase();
            const buyerAddress = document.getElementById('gstBuyerAddress')?.value?.trim();
            const buyerCity = document.getElementById('gstBuyerCity')?.value?.trim();
            const buyerState = document.getElementById('gstBuyerState')?.value;
            const buyerStateCode = document.getElementById('gstBuyerStateCode')?.value;
            const buyerPhone = document.getElementById('gstBuyerPhone')?.value?.trim();
            const placeSupply = document.getElementById('gstPlaceSupply')?.value?.trim();
            const invoiceDate = document.getElementById('gstInvoiceDate')?.value;
            
            if (!buyerCompany) { toast('Please enter Buyer Company Name', 'alert-circle'); return; }
            if (!buyerName) { toast('Please enter Customer Contact Name', 'alert-circle'); return; }
            if (!buyerGSTIN) { toast('Please enter Buyer GSTIN', 'alert-circle'); return; }
            if (buyerGSTIN.length !== 15) { toast('GSTIN must be exactly 15 characters', 'alert-circle'); return; }
            if (!buyerAddress) { toast('Please enter Buyer Address', 'alert-circle'); return; }
            if (!buyerCity) { toast('Please enter Buyer City', 'alert-circle'); return; }
            if (!buyerState) { toast('Please select Buyer State', 'alert-circle'); return; }
            if (!buyerPhone) { toast('Please enter Phone Number', 'alert-circle'); return; }
            if (!placeSupply) { toast('Please enter Place of Supply', 'alert-circle'); return; }
            if (!invoiceDate) { toast('Please select Invoice Date', 'alert-circle'); return; }
            
            const rows = lineContainer.querySelectorAll('.gst-li-row');
            const items = [];
            let rowsValid = true;
            
            rows.forEach(row => {
                const name = row.querySelector('.gst-li-name')?.value?.trim();
                const spec = row.querySelector('.gst-li-desc')?.value?.trim() || '';
                const hsn = row.querySelector('.gst-li-hsn')?.value?.trim() || '';
                const qty = parseFloat(row.querySelector('.gst-li-qty')?.value) || 0;
                const rate = parseFloat(row.querySelector('.gst-li-rate')?.value) || 0;
                const unit = row.querySelector('.gst-li-unit')?.value?.trim() || 'Nos';
                const disc = parseFloat(row.querySelector('.gst-li-disc')?.value) || 0;
                const gstRate = parseFloat(row.querySelector('.gst-li-gstrate')?.value) || 0;
                
                if (qty <= 0 || rate <= 0) {
                    rowsValid = false;
                    return;
                }
                
                // Calculations for DB item object
                const taxableValue = qty * rate * (1 - disc / 100);
                const isIntrastate = buyerStateCode === '36';
                const cgstAmount = isIntrastate ? taxableValue * ((gstRate / 2) / 100) : 0;
                const sgstAmount = isIntrastate ? taxableValue * ((gstRate / 2) / 100) : 0;
                const igstAmount = !isIntrastate ? taxableValue * (gstRate / 100) : 0;
                const amount = taxableValue + cgstAmount + sgstAmount + igstAmount;
                
                if (name) {
                    items.push({
                        name: name,
                        description: spec,
                        hsn: hsn,
                        qty: qty,
                        price: rate,
                        unit: unit,
                        discountPercent: disc,
                        taxableValue: parseFloat(taxableValue.toFixed(2)),
                        gstRate: gstRate,
                        centralTax: parseFloat(cgstAmount.toFixed(2)),
                        stateTax: parseFloat(sgstAmount.toFixed(2)),
                        integratedTax: parseFloat(igstAmount.toFixed(2)),
                        cgstAmount: parseFloat(cgstAmount.toFixed(2)),
                        sgstAmount: parseFloat(sgstAmount.toFixed(2)),
                        igstAmount: parseFloat(igstAmount.toFixed(2)),
                        amount: parseFloat(amount.toFixed(2))
                    });
                }
            });
            
            if (!items.length) { toast('Please add at least one item with valid quantity and rate', 'alert-circle'); return; }
            if (!rowsValid) { toast('Please ensure all items have valid quantities and rates greater than 0', 'alert-circle'); return; }
            
            // Consignee details
            const consigneeCompany = document.getElementById('gstConsigneeCompany')?.value?.trim() || '';
            const consigneeGSTIN = document.getElementById('gstConsigneeGSTIN')?.value?.trim().toUpperCase() || '';
            const consigneeAddress = document.getElementById('gstConsigneeAddress')?.value?.trim() || '';
            const consigneeState = document.getElementById('gstConsigneeState')?.value || '';
            const consigneeStateCode = document.getElementById('gstConsigneeStateCode')?.value || '';
            
            // Invoice references — getNextGstInvoiceNo() is just a preview; the
            // server always assigns the real number on save.
            let invNum = EDIT_GST_BILL_ID ? EDIT_GST_BILL_ID : getNextGstInvoiceNo();
            const dueDate = document.getElementById('gstDueDate')?.value || '';
            const deliveryNote = document.getElementById('gstDeliveryNote')?.value?.trim() || '';
            const modeTermsPayment = document.getElementById('gstModePayment')?.value?.trim() || '';
            const refNo = document.getElementById('gstRefNo')?.value?.trim() || '';
            const otherReferences = document.getElementById('gstOtherReferences')?.value?.trim() || '';
            const buyersOrderNo = document.getElementById('gstBuyersOrderNo')?.value?.trim() || '';
            const orderDate = document.getElementById('gstOrderDate')?.value || '';
            const dispatchDocNo = document.getElementById('gstDispatchDocNo')?.value?.trim() || '';
            const deliveryNoteDate = document.getElementById('gstDeliveryNoteDate')?.value || '';
            const dispatchedThrough = document.getElementById('gstDispatchedThrough')?.value?.trim() || '';
            const destination = document.getElementById('gstDestination')?.value?.trim() || '';
            const termsOfDelivery = document.getElementById('gstTermsDelivery')?.value?.trim() || '';
            const reverseCharge = document.querySelector('input[name="gstReverseCharge"]:checked')?.value || 'No';
            const taxPayableReverseCharge = document.querySelector('input[name="gstTaxReverseCharge"]:checked')?.value || 'No';
            const eWayBillNo = document.getElementById('gstEwayBillNo')?.value?.trim() || '';
            
            // Totals
            const totalTaxable = parseFloat(document.getElementById('gstTotalTaxable').textContent.replace(/[^\d.-]/g, '')) || 0;
            const totalCGST = parseFloat(document.getElementById('gstTotalCGST').textContent.replace(/[^\d.-]/g, '')) || 0;
            const totalSGST = parseFloat(document.getElementById('gstTotalSGST').textContent.replace(/[^\d.-]/g, '')) || 0;
            const totalIGST = parseFloat(document.getElementById('gstTotalIGST').textContent.replace(/[^\d.-]/g, '')) || 0;
            const grandTotalVal = parseFloat(document.getElementById('gstGrandTotal').textContent.replace(/[^\d.-]/g, '')) || 0;
            
            // Payment
            const amountPaid = parseFloat(document.getElementById('gstAmountPaid').value) || 0;
            const paymentMethod = document.getElementById('gstPaymentMethod').value;
            const status = amountPaid >= grandTotalVal ? 'Paid' : (amountPaid > 0 ? 'Partial' : 'Outstanding');
            
            // Build the Mongoose document object
            const details = getBillSheetDetails(items);
            const billObj = stampRecord({
                inv: invNum,
                date: invoiceDate,
                customer: buyerCompany,
                phone: buyerPhone,
                shipTo: consigneeAddress || 'Same as billing address',
                billTo: buyerAddress + ', ' + buyerCity + ', ' + buyerState + ' - ' + buyerStateCode,
                items: items,
                subtotal: parseFloat(totalTaxable.toFixed(2)),
                gst: parseFloat((totalCGST + totalSGST + totalIGST).toFixed(2)),
                gstPercent: items[0]?.gstRate || 18, // Save first item's GST percent as representation
                total: parseFloat(grandTotalVal.toFixed(2)),
                paid: parseFloat(amountPaid.toFixed(2)),
                status: status,
                type: 'GST',
                
                // GST Metadata
                buyerCompany: buyerCompany,
                buyerName: buyerName,
                buyerGSTIN: buyerGSTIN,
                buyerPAN: document.getElementById('gstBuyerPAN')?.value?.trim().toUpperCase() || '',
                buyerAddress: buyerAddress,
                buyerCity: buyerCity,
                buyerState: buyerState,
                buyerStateCode: buyerStateCode,
                buyerEmail: document.getElementById('gstBuyerEmail')?.value?.trim() || '',
                
                consigneeCompany: consigneeCompany,
                consigneeGSTIN: consigneeGSTIN,
                consigneeAddress: consigneeAddress,
                consigneeState: consigneeState,
                consigneeStateCode: consigneeStateCode,

                deliveryNote: deliveryNote,
                modeTermsPayment: modeTermsPayment,
                refNo: refNo,
                otherReferences: otherReferences,
                buyersOrderNo: buyersOrderNo,
                orderDate: orderDate,
                dispatchDocNo: dispatchDocNo,
                deliveryNoteDate: deliveryNoteDate,
                dispatchedThrough: dispatchedThrough,
                destination: destination,
                termsOfDelivery: termsOfDelivery,
                placeOfSupply: placeSupply,
                reverseCharge: reverseCharge,
                taxPayableReverseCharge: taxPayableReverseCharge,
                eWayBillNo: eWayBillNo,
                printing_type: details.printing_type,
                sheet_quantity: details.sheet_quantity,
                calculated_sheet_count: details.calculated_sheet_count,
                calculatedSheetCount: details.calculated_sheet_count
            });
            
            try {
                if (EDIT_GST_BILL_ID) {
                    const originalBill = BILLS.find(b => b.inv === EDIT_GST_BILL_ID);
                    if (originalBill) {
                        // Restore original inventory
                        let origItems = originalBill.items || [];
                        if (typeof origItems === 'string') {
                            try { origItems = JSON.parse(origItems); } catch(e) { origItems = []; }
                        }
                        origItems.forEach(oi => {
                            const match = INVENTORY_ITEMS.find(inv => {
                                const invName = (inv.name || '').toLowerCase();
                                const invType = (inv.type || '').toLowerCase();
                                const oiName = (oi.name || '').toLowerCase();
                                return oiName.includes(invName) || invName.includes(oiName)
                                    || (invType && (oiName.includes(invType) || invType.includes(oiName)));
                            });
                            if (match) {
                                match.qty = (parseFloat(match.qty) || 0) + (parseFloat(oi.qty) || 0);
                            }
                        });
                    }

                    // Preserve original creation fields
                    if (originalBill) {
                        billObj.createdBy = originalBill.createdBy;
                        billObj.createdAt = originalBill.createdAt;
                        if (originalBill._id) billObj._id = originalBill._id;
                        if (originalBill.id) billObj.id = originalBill.id;
                    }

                    // Save update to server / local storage
                    await updateBillOnServer(EDIT_GST_BILL_ID, billObj);

                    // Update in-memory BILLS list
                    const bIdx = BILLS.findIndex(b => b.inv === EDIT_GST_BILL_ID);
                    if (bIdx >= 0) BILLS[bIdx] = billObj;

                    // Deduct updated inventory (syncs the new quantities to the server internally)
                    if (typeof window.deductInventoryFromBill === 'function') {
                        window.deductInventoryFromBill(items.map(i => ({ name: i.name, qty: i.qty })));
                    }

                    // Save offline list to localStorage just in case
                    try { localStorage.setItem('fp_bills_offline', JSON.stringify(BILLS.filter(b => b._offline))); } catch(e) {}

                    // Refresh all views
                    refreshAllViews();

                    // Done editing, clean up and reset
                    const savedInvId = EDIT_GST_BILL_ID;
                    cancelEditGstBill();

                    // Display confirmation modal with actions
                    openModal(`
                        <div class="font-serif text-2xl font-bold mb-1">GST Invoice Updated!</div>
                        <div class="text-sm mb-5" style="color:var(--text-muted)">GST bill updated and saved successfully.</div>
                        <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice #</span><span class="font-mono font-bold" style="color:var(--primary)">${escapeHtml(savedInvId)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Buyer Company</span><span class="font-semibold">${escapeHtml(buyerCompany)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">GSTIN</span><span class="font-mono">${escapeHtml(buyerGSTIN)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Date</span><span>${escapeHtml(invoiceDate)}</span></div>
                            <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Grand Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">₹ ${grandTotalVal.toLocaleString('en-IN', {minimumFractionDigits:2})}</span></div>
                        </div>
                        <div class="grid grid-cols-2 gap-2 mb-3">
                            <button class="btn btn-secondary text-sm" onclick="window.printGstInvoice('${escapeJsAttr(savedInvId)}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print Bill</button>
                            <button class="btn btn-secondary text-sm" onclick="window.downloadGstInvoicePDF('${escapeJsAttr(savedInvId)}');closeModal()"><i data-lucide="download" class="w-4 h-4"></i> Download PDF</button>
                        </div>
                        <button class="btn btn-primary w-full" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
                    `);

                    toast('GST Bill updated', 'check-circle');
                    logActivity('GST Bill Updated', `Updated GST Invoice <span class="font-mono font-bold" style="color:var(--primary)">${savedInvId}</span> for ${buyerCompany} · ₹ ${Math.round(grandTotalVal).toLocaleString('en-IN')}`);
                } else {
                    // Save to database
                    billObj.clientRequestId = gstBillClientRequestId;
                    const created = await saveBillToServer(billObj);
                    // The server always assigns the authoritative invoice number —
                    // reflect that in the confirmation UI.
                    if (created && created.inv) invNum = created.inv;

                    // Deduct inventory (syncs the new quantities to the server internally)
                    if (typeof window.deductInventoryFromBill === 'function') {
                        window.deductInventoryFromBill(items.map(i => ({ name: i.name, qty: i.qty })));
                    }

                    resetGstInvoiceForm();
                    
                    // Display confirmation modal with actions
                    openModal(`
                        <div class="font-serif text-2xl font-bold mb-1">GST Invoice Generated!</div>
                        <div class="text-sm mb-5" style="color:var(--text-muted)">GST bill registered and saved successfully.</div>
                        <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice #</span><span class="font-mono font-bold" style="color:var(--primary)">${escapeHtml(invNum)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Buyer Company</span><span class="font-semibold">${escapeHtml(buyerCompany)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">GSTIN</span><span class="font-mono">${escapeHtml(buyerGSTIN)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Date</span><span>${escapeHtml(invoiceDate)}</span></div>
                            <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Grand Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">₹ ${grandTotalVal.toLocaleString('en-IN', {minimumFractionDigits:2})}</span></div>
                        </div>
                        <div class="grid grid-cols-2 gap-2 mb-3">
                            <button class="btn btn-secondary text-sm" onclick="window.printGstInvoice('${escapeJsAttr(invNum)}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print Bill</button>
                            <button class="btn btn-secondary text-sm" onclick="window.downloadGstInvoicePDF('${escapeJsAttr(invNum)}');closeModal()"><i data-lucide="download" class="w-4 h-4"></i> Download PDF</button>
                        </div>
                        <button class="btn btn-primary w-full" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
                    `);
                    
                    toast('GST Bill generated and saved', 'check-circle');
                    logActivity('GST Bill Created', `Generated GST Invoice <span class="font-mono font-bold" style="color:var(--primary)">${invNum}</span> for ${buyerCompany} · ₹ ${Math.round(grandTotalVal).toLocaleString('en-IN')}`);
                }
                
            } catch (e) {
                console.error('saveBillToServer GST failed:', e);
                // Fallback offline save
                try {
                    billObj._offline = true;
                    BILLS.push(billObj);
                    invalidateBillsIndex();
                    saveOfflineBill(billObj);
                    // Only a failed create needs to be queued for retry (with its
                    // provisional number swapped for the real one once it lands) —
                    // a failed edit isn't a new bill and shouldn't be re-POSTed.
                    if (!EDIT_GST_BILL_ID) {
                        billObj.clientRequestId = gstBillClientRequestId;
                        queueOutboxWrite('POST', '/bills', billObj);
                    }
                    if (typeof window.deductInventoryFromBill === 'function') {
                        window.deductInventoryFromBill(items.map(i => ({ name: i.name, qty: i.qty })));
                    }
                    resetGstInvoiceForm();

                    openModal(`
                        <div class="font-serif text-2xl font-bold mb-1">Invoice Saved Offline (Server Unavailable)</div>
                        <div class="text-sm mb-5" style="color:var(--text-muted)">Saved locally. Syncing will resume when online.</div>
                        <div style="background:var(--surface-tint);border:1px solid var(--border);border-radius:14px;padding:18px;margin-bottom:20px">
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Invoice # <span style="font-weight:400">(provisional, pending sync)</span></span><span class="font-mono font-bold" style="color:var(--primary)">${escapeHtml(invNum)}</span></div>
                            <div class="flex justify-between mb-2"><span style="color:var(--text-muted)">Buyer Company</span><span class="font-semibold">${escapeHtml(buyerCompany)}</span></div>
                            <div class="flex justify-between mt-3 pt-3 border-t" style="border-color:var(--border)"><span style="color:var(--text-muted)">Grand Total</span><span class="font-serif font-bold text-xl" style="color:var(--primary)">₹ ${grandTotalVal.toLocaleString('en-IN', {minimumFractionDigits:2})}</span></div>
                        </div>
                        <div class="flex gap-2">
                            <button class="btn btn-secondary flex-1" onclick="window.printGstInvoice('${escapeJsAttr(invNum)}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print</button>
                            <button class="btn btn-primary flex-1" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
                        </div>
                    `);
                    toast('Saved locally (offline)', 'check-circle');
                } catch (e2) {
                    console.error('Offline save failed', e2);
                    toast('Error creating bill. Check connections.', 'alert-circle');
                }
            }
        });
    }

    // Render GST Invoices list in tab 2
    window.renderGstInvoicesList = function() {
        const body = document.getElementById('gstInvoicesListBody');
        if (!body) return;
        body.innerHTML = '';
        
        const searchVal = document.getElementById('gstInvoiceSearch')?.value?.trim().toLowerCase() || '';
        const startVal = document.getElementById('gstListStart')?.value || '';
        const endVal = document.getElementById('gstListEnd')?.value || '';
        
        let filtered = BILLS.filter(b => b.type === 'GST');
        
        // Apply filters
        if (searchVal) {
            filtered = filtered.filter(b => 
                (b.inv || '').toLowerCase().includes(searchVal) ||
                (b.buyerCompany || b.customer || '').toLowerCase().includes(searchVal) ||
                (b.buyerName || '').toLowerCase().includes(searchVal) ||
                (b.buyerGSTIN || '').toLowerCase().includes(searchVal)
            );
        }
        
        if (startVal) {
            const sd = new Date(startVal + 'T00:00:00');
            filtered = filtered.filter(b => new Date(b.date + 'T00:00:00') >= sd);
        }
        
        if (endVal) {
            const ed = new Date(endVal + 'T23:59:59');
            filtered = filtered.filter(b => new Date(b.date + 'T00:00:00') <= ed);
        }
        
        if (!filtered.length) {
            body.innerHTML = '<tr><td colspan="9" class="text-center py-4 text-muted">No GST Invoices found matching filters.</td></tr>';
            return;
        }
        
        filtered.slice().reverse().forEach(b => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-gray-50/50 border-b';
            tr.style.borderColor = 'var(--border)';
            tr.style.cursor = 'pointer';
            
            const totalTaxable = b.subtotal || 0;
            const totalTax = b.gst || 0;
            const grandTotal = b.total || 0;
            const paid = b.paid || 0;
            
            const statusClass = b.status && b.status.toLowerCase().includes('paid') ? 'badge-paid' : (b.status && b.status.toLowerCase().includes('partial') ? 'badge-partial' : 'badge-outstanding');
            
            tr.innerHTML = `
                <td class="font-mono font-bold" style="color:var(--primary)">${escapeHtml(b.inv)}</td>
                <td style="color:var(--text-muted)">${escapeHtml(formatShortDate(b.date))}</td>
                <td class="font-semibold">${escapeHtml(b.buyerCompany || b.customer || '—')}</td>
                <td class="text-right font-mono">₹ ${totalTaxable.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td class="text-right font-mono">₹ ${totalTax.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td class="text-right font-mono font-bold" style="color:var(--text-strong)">₹ ${grandTotal.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td class="text-right font-mono">₹ ${paid.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td><span class="badge ${statusClass}">${escapeHtml(b.status || 'Credit')}</span></td>
                <td class="text-center py-2">
                    <div class="flex items-center justify-center gap-1.5" onclick="event.stopPropagation()">
                        <button class="btn btn-ghost p-1 rounded" onclick="window.printGstInvoice('${escapeJsAttr(b.inv)}')" title="Print Invoice"><i data-lucide="printer" class="w-4 h-4"></i></button>
                        <button class="btn btn-ghost p-1 rounded" onclick="window.downloadGstInvoicePDF('${escapeJsAttr(b.inv)}')" title="Download PDF"><i data-lucide="download" class="w-4 h-4"></i></button>
                        <button class="btn btn-ghost p-1 rounded admin-only-view" onclick="deleteGstInvoice('${escapeJsAttr(b.inv)}')" title="Delete Bill"><i data-lucide="trash-2" class="w-4 h-4" style="color:var(--rose)"></i></button>
                    </div>
                </td>
            `;
            
            tr.addEventListener('click', () => window.openGstInvoiceDetailsModal(b.inv));
            body.appendChild(tr);
            lucide.createIcons({ nodes: [tr] });
        });
    }

    // Attach search event listeners on GST list
    document.getElementById('gstInvoiceSearch')?.addEventListener('input', () => renderGstInvoicesList());
    document.getElementById('gstListStart')?.addEventListener('change', () => renderGstInvoicesList());
    document.getElementById('gstListEnd')?.addEventListener('change', () => renderGstInvoicesList());

    window.deleteGstInvoice = async function(inv) {
        if (typeof window.deleteBill === 'function') {
            await window.deleteBill(inv);
            renderGstInvoicesList();
        }
    }

    // Modal view for GST bill details
    window.openGstInvoiceDetailsModal = function(invId) {
        const bill = BILLS.find(b => b.inv === invId);
        if (!bill) return;
        
        let parsedItems = bill.items || [];
        if (typeof parsedItems === 'string') {
            try { parsedItems = JSON.parse(parsedItems); } catch(e) {}
        }
        
        const itemsHtml = parsedItems.map(item => {
            return `
                <div class="flex justify-between items-start py-2 border-b" style="border-color:var(--border)">
                    <div>
                        <div class="text-sm font-semibold">${escapeHtml(item.name)}</div>
                        <div class="text-xs text-muted font-mono">HSN: ${escapeHtml(item.hsn || '—')} · ${item.qty} ${escapeHtml(item.unit)} × ₹${item.price}</div>
                    </div>
                    <div class="text-right">
                        <div class="text-sm font-bold">₹ ${item.amount.toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
                        <div class="text-[10px] text-muted font-mono">Tax: ₹ ${(item.cgstAmount + item.sgstAmount + item.igstAmount).toFixed(2)} (${item.gstRate}%)</div>
                    </div>
                </div>
            `;
        }).join('');
        
        const isInterstate = (bill.buyerStateCode || '36') !== '36';
        
        openModal(`
            <div class="flex items-center justify-between mb-1">
                <div class="font-mono font-bold text-lg" style="color:var(--primary)">${escapeHtml(bill.inv)} (GST Invoice)</div>
                <span class="badge ${bill.status === 'Paid' ? 'badge-paid' : 'badge-outstanding'}">${escapeHtml(bill.status)}</span>
            </div>
            <div class="font-serif text-xl font-bold mb-1">${escapeHtml(bill.buyerCompany || bill.customer)}</div>
            <div class="text-xs mb-4 text-muted">GSTIN: ${escapeHtml(bill.buyerGSTIN)} · Place of Supply: ${escapeHtml(bill.placeOfSupply)}</div>
            
            <div class="grid grid-cols-3 gap-3 mb-4">
                <div style="background:var(--surface-tint);border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:var(--text-muted)">Taxable Val</div>
                    <div class="font-serif font-bold text-sm">₹ ${bill.subtotal.toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
                </div>
                <div style="background:var(--surface-tint);border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:var(--text-muted)">GST Total</div>
                    <div class="font-serif font-bold text-sm" style="color:var(--primary)">₹ ${bill.gst.toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
                </div>
                <div style="background:var(--primary-soft);border-radius:10px;padding:12px">
                    <div class="text-[10px] font-bold uppercase tracking-widest mb-1" style="color:var(--primary-text)">Grand Total</div>
                    <div class="font-serif font-bold text-sm" style="color:var(--primary-text)">₹ ${bill.total.toLocaleString('en-IN', {minimumFractionDigits:2})}</div>
                </div>
            </div>
            
            <div class="mb-4">
                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">GST Summary</div>
                <div class="grid grid-cols-3 gap-2 text-xs font-mono">
                    <div>CGST: ₹ ${parsedItems.reduce((s, i) => s + (i.cgstAmount || 0), 0).toFixed(2)}</div>
                    <div>SGST: ₹ ${parsedItems.reduce((s, i) => s + (i.sgstAmount || 0), 0).toFixed(2)}</div>
                    <div>IGST: ₹ ${parsedItems.reduce((s, i) => s + (i.igstAmount || 0), 0).toFixed(2)}</div>
                </div>
            </div>
            
            <div class="mb-4">
                <div class="text-xs font-bold uppercase tracking-widest mb-2" style="color:var(--text-muted)">Purchased Goods</div>
                <div class="max-h-40 overflow-y-auto pr-1">
                    ${itemsHtml}
                </div>
            </div>
            
            <div class="flex gap-2 mt-5 pt-3 border-t" style="border-color:var(--border)">
                <button class="btn btn-secondary flex-1" onclick="window.printGstInvoice('${escapeJsAttr(bill.inv)}');closeModal()"><i data-lucide="printer" class="w-4 h-4"></i> Print</button>
                <button class="btn btn-secondary flex-1" onclick="window.downloadGstInvoicePDF('${escapeJsAttr(bill.inv)}');closeModal()"><i data-lucide="download" class="w-4 h-4"></i> PDF</button>
                <button class="btn btn-primary flex-1" onclick="closeModal()"><i data-lucide="check" class="w-4 h-4"></i> Done</button>
            </div>
        `);
    }

    // Listen on sidebar data-page clicks
    document.querySelectorAll('.nav-item[data-page="gst-billing"]').forEach(item => {
        item.addEventListener('click', () => {
            goto('gst-billing');
        });
    });

    // Run Dates setup and add first row on script execution
    setTimeout(() => {
        initGstDates();
        addGstRow();
    }, 200);

    /* ============================================================
       1:1 PRINTING TEMPLATE (IFRAME) FOR SMART FRIENDS GST BILL
       ============================================================ */
    window.printGstInvoice = async function(invId) {
        const bill = BILLS.find(b => b.inv === invId);
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }
        const logo = await ensureLogoBase64();
        window.SFBilling.printGstInvoice(bill, STORE_SETTINGS, logo);
    }

    /* ============================================================
       1:1 PDF DOWNLOAD METHOD (jsPDF) FOR SMART FRIENDS GST BILL
       ============================================================ */
    window.downloadGstInvoicePDF = async function(invId) {
        const bill = BILLS.find(b => b.inv === invId);
        if (!bill) {
            toast('Bill not found', 'alert-circle');
            return;
        }
        try {
            if (window.SFVendorLoader) await window.SFVendorLoader.ensurePdfLibs();
            const logo = await ensureLogoBase64();
            window.SFBilling.downloadGstInvoicePDF(bill, STORE_SETTINGS, logo);
            toast(`GST Invoice ${bill.inv} PDF downloaded`, 'check-circle');
        } catch (e) {
            console.error('GST PDF download failed', e);
            toast(e && e.message ? e.message : 'Failed to download PDF', 'alert-circle');
        }
    }

    window.SFAppContext = {
        getApiBase: () => API_BASE,
        getStoreSettings: () => STORE_SETTINGS,
        getLogoBase64: () => LOGO_BASE64,
        ensureLogoBase64,
        getCurrentUser: () => CURRENT_USER,
        getCustomers: () => CUSTOMERS,
        isWebMode,
        toast,
        openModal,
        closeModal,
        goto
    };
    })();
