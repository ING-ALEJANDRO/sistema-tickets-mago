(function () {
    const moneyFormatter = new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN'
    });

    const dateTimeFormatter = new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });

    function formatMoney(value) {
        return moneyFormatter.format(Number(value ?? 0));
    }

    function formatDateOnly(ymd) {
        if (!ymd) return '-';
        const parts = String(ymd).slice(0, 10).split('-');
        if (parts.length !== 3) return String(ymd);
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }

    function formatDateTime(iso) {
        if (!iso) return '-';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        return dateTimeFormatter.format(d);
    }

    function showAlert(el, message, type = 'info') {
        if (!el) return;
        el.hidden = false;
        el.className = 'alert';
        if (type === 'ok') el.classList.add('alert-ok');
        else if (type === 'warn') el.classList.add('alert-warn');
        else if (type === 'err') el.classList.add('alert-err');
        el.textContent = message;
    }

    function clearAlert(el) {
        if (!el) return;
        el.hidden = true;
        el.textContent = '';
    }

    async function apiFetch(url, options = {}) {
        const headers = {
            Accept: 'application/json',
            ...(options.headers ?? {})
        };
        const fetchOptions = {
            method: options.method ?? 'GET',
            credentials: 'same-origin',
            headers
        };

        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            fetchOptions.body = JSON.stringify(options.body);
        }

        const res = await fetch(url, fetchOptions);
        const engine = res.headers.get('X-DB-Engine');
        let payload = null;
        try {
            payload = await res.json();
        } catch {
            payload = null;
        }

        if (!res.ok) {
            const msg =
                payload?.error?.message ||
                `Error HTTP ${res.status} al comunicarse con el servidor.`;
            const err = new Error(msg);
            err.status = res.status;
            err.code = payload?.error?.code ?? 'HTTP_ERROR';
            err.details = payload?.error?.details ?? null;
            throw err;
        }

        return { payload, engine, status: res.status };
    }

    function makeEl(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined && text !== null) el.textContent = String(text);
        return el;
    }

    function makeBadge(label, variant = 'neutral') {
        return makeEl('span', `badge badge-${variant}`, label);
    }

    function updateHealthUi(data) {
        const pill = document.getElementById('db-status-bar');
        const banner = document.getElementById('failover-banner');
        const bannerText = document.getElementById('failover-banner-text');

        if (pill && data) {
            pill.dataset.state = data.state;
            pill.dataset.engine = data.activeEngine;
            pill.textContent = `BD: ${data.activeEngine} (${data.state})`;
        }

        if (banner && bannerText && data) {
            if (data.state === 'FAILOVER') {
                banner.hidden = false;
                bannerText.textContent =
                    'Modo respaldo activo (PostgreSQL). Las consultas y compras siguen operando; los cambios de catalogo estan pausados temporalmente.';
            } else if (data.state === 'RECUPERANDO') {
                banner.hidden = false;
                bannerText.textContent = `Reconciliando operaciones pendientes (${data.pendingPgToMysql}). Las escrituras se reanudaran en unos segundos.`;
            } else {
                banner.hidden = true;
                bannerText.textContent = '';
            }
        }
    }

    async function pollHealth() {
        try {
            const { payload } = await apiFetch('/api/health');
            if (payload?.data) {
                updateHealthUi(payload.data);
            }
        } catch {
            // Silencioso en polling visual
        }
    }
    function initSingleSessionWatcher() {
        const logoutBtn = document.getElementById('btn-logout');
        const eventoRoot = document.getElementById('evento-root');
        const isLoggedIn = Boolean(logoutBtn || eventoRoot?.dataset.userRole);
        if (!isLoggedIn) return;

        let redirecting = false;

        async function verificarSesionActiva() {
            if (redirecting) return;
            try {
                const res = await fetch('/api/auth/me', {
                    credentials: 'same-origin',
                    cache: 'no-store'
                });
                if (res.status === 401) {
                    redirecting = true;
                    window.__skipLeaveWarning = true;
                    window.location.href = '/login?reason=session_replaced';
                }
            } catch {
                // Ignorar fallos temporales de red
            }
        }

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                verificarSesionActiva();
            }
        });

        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                verificarSesionActiva();
            }
        });

        window.addEventListener('focus', verificarSesionActiva);

       verificarSesionActiva();
        setInterval(() => {
            if (document.visibilityState === 'visible') {
                verificarSesionActiva();
            }
        }, 30000);
    }

    document.addEventListener('DOMContentLoaded', () => {
        const logoutBtn = document.getElementById('btn-logout');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', async () => {
                logoutBtn.disabled = true;
                window.__skipLeaveWarning = true;
                try {
                    await apiFetch('/api/auth/logout', { method: 'POST' });
                } finally {
                    window.location.href = '/';
                }
            });
        }

        if (document.getElementById('db-status-bar')) {
            setInterval(pollHealth, 10000);
        }

        initSingleSessionWatcher();
    });

    window.BoletajeUI = {
        formatMoney,
        formatDateOnly,
        formatDateTime,
        showAlert,
        clearAlert,
        apiFetch,
        makeEl,
        makeBadge,
        pollHealth
    };
})();