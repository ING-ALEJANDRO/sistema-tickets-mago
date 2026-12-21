document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('evento-root');
    if (!root) return;

    const { apiFetch, formatMoney, showAlert, clearAlert, makeEl, pollHealth } = window.BoletajeUI;
    const role = root.dataset.userRole || '';
    const isCliente = role === 'CLIENTE';
    const isAdmin = role === 'ADMIN';
    const MAX_SEATS = 10;

    const seatButtons = Array.from(document.querySelectorAll('.seat-btn'));
    const selectedSeats = new Map();

    // --- Flujo cliente: seleccion, cotizacion y compra ---
    const chipsContainer = document.getElementById('selected-seats-list');
    const selectMetodo = document.getElementById('select-metodo');
    const quoteBox = document.getElementById('quote-box');
    const quoteSubtotal = document.getElementById('quote-subtotal');
    const quoteComision = document.getElementById('quote-comision');
    const quoteIva = document.getElementById('quote-iva');
    const quoteCargo = document.getElementById('quote-cargo');
    const quoteTotal = document.getElementById('quote-total');
    const btnComprar = document.getElementById('btn-comprar');
    const compraAlert = document.getElementById('compra-alert');
    const compraResultado = document.getElementById('compra-resultado');

    // --- Flujo admin: bloquear/liberar asiento ---
    const adminSeatLabel = document.getElementById('admin-seat-label');
    const adminSeatStatus = document.getElementById('admin-seat-status');
    const btnAdminToggle = document.getElementById('btn-admin-toggle-seat');
    const adminSeatAlert = document.getElementById('admin-seat-alert');
    let activeAdminSeatBtn = null;

    let quoteRequestId = 0;

    function renderSelectedChips() {
        if (!chipsContainer) return;
        chipsContainer.textContent = '';

        if (selectedSeats.size === 0) {
            chipsContainer.appendChild(
                makeEl('span', 'muted small', 'Ningun asiento seleccionado.')
            );
            return;
        }

        const list = Array.from(selectedSeats.values()).sort((a, b) =>
            a.etiqueta.localeCompare(b.etiqueta)
        );
        for (const s of list) {
            chipsContainer.appendChild(makeEl('span', 'chip', `${s.zonaNombre} · ${s.etiqueta}`));
        }
    }

    async function refreshQuote() {
        if (!selectMetodo || !quoteBox || !btnComprar) return;
        if (selectedSeats.size === 0) {
            quoteBox.hidden = true;
            btnComprar.disabled = true;
            return;
        }

        const idMetodo = Number(selectMetodo.value);
        const countsByZone = new Map();
        for (const s of selectedSeats.values()) {
            countsByZone.set(s.idZona, (countsByZone.get(s.idZona) ?? 0) + 1);
        }

        const currentRequest = ++quoteRequestId;
        try {
            const entries = Array.from(countsByZone.entries());
            const responses = await Promise.all(
                entries.map(([idZona]) =>
                    apiFetch('/api/boletaje/cotizar', {
                        method: 'POST',
                        body: { idZona, idMetodo }
                    })
                )
            );
            if (currentRequest !== quoteRequestId) return;

            let subtotal = 0;
            let comision = 0;
            let iva = 0;
            let cargoServicio = 0;
            let totalPagar = 0;

            entries.forEach(([, qty], idx) => {
                const q = responses[idx].payload.data;
                subtotal += q.subtotal * qty;
                comision += q.comision * qty;
                iva += q.iva * qty;
                cargoServicio += q.cargoServicio * qty;
                totalPagar += q.totalPagar * qty;
            });

            quoteSubtotal.textContent = formatMoney(subtotal);
            quoteComision.textContent = formatMoney(comision);
            quoteIva.textContent = formatMoney(iva);
            quoteCargo.textContent = formatMoney(cargoServicio);
            quoteTotal.textContent = formatMoney(totalPagar);
            quoteBox.hidden = false;
            btnComprar.disabled = false;
            btnComprar.textContent =
                selectedSeats.size === 1
                    ? 'Confirmar compra (1 boleto)'
                    : `Confirmar compra (${selectedSeats.size} boletos)`;
        } catch (err) {
            if (currentRequest !== quoteRequestId) return;
            quoteBox.hidden = true;
            btnComprar.disabled = true;
            showAlert(compraAlert, err.message, 'err');
        }
    }

    function renderPurchaseResult(payload, engine, isBatch) {
        if (!compraResultado) return;
        compraResultado.textContent = '';
        compraResultado.hidden = false;
        compraResultado.className = 'alert alert-ok mt-1';

        const heading = makeEl(
            'strong',
            '',
            isBatch ? 'Compra en lote confirmada' : 'Compra confirmada'
        );
        compraResultado.appendChild(heading);

        const data = payload.data;

        if (isBatch) {
            const ul = makeEl('ul', 'summary-list mt-1');
            let total = 0;
            for (const item of data.resultados ?? []) {
                total += Number(item.totalPagar);
                ul.appendChild(
                    makeEl(
                        'li',
                        'mono small',
                        `${item.folio} — ${formatMoney(item.totalPagar)}`
                    )
                );
            }
            compraResultado.appendChild(ul);
            compraResultado.appendChild(
                makeEl('div', 'small mt-1', `Total pagado: ${formatMoney(total)}`)
            );
        } else {
            compraResultado.appendChild(
                makeEl('div', 'mono mt-1', `Folio: ${data.folio}`)
            );
            compraResultado.appendChild(
                makeEl('div', 'small', `Total pagado: ${formatMoney(data.totalPagar)}`)
            );
        }

        const link = makeEl('a', 'btn btn-secondary btn-sm mt-1', 'Ver en Mis Boletos');
        link.href = '/mis-boletos';
        compraResultado.appendChild(link);
    }

    if (isCliente) {
        for (const btn of seatButtons) {
            btn.addEventListener('click', () => {
                if (btn.dataset.estado !== 'DISPONIBLE') return;
                clearAlert(compraAlert);
                if (compraResultado) compraResultado.hidden = true;

                const id = Number(btn.dataset.seatId);
                if (selectedSeats.has(id)) {
                    selectedSeats.delete(id);
                    btn.classList.remove('is-selected');
                } else {
                    if (selectedSeats.size >= MAX_SEATS) {
                        showAlert(
                            compraAlert,
                            `Solo puedes seleccionar hasta ${MAX_SEATS} asientos por compra.`,
                            'warn'
                        );
                        return;
                    }
                    selectedSeats.set(id, {
                        id,
                        idZona: Number(btn.dataset.zonaId),
                        zonaNombre: btn.dataset.zonaNombre,
                        etiqueta: btn.dataset.etiqueta,
                        btn
                    });
                    btn.classList.add('is-selected');
                }

                renderSelectedChips();
                refreshQuote();
            });
        }

        if (selectMetodo) {
            selectMetodo.addEventListener('change', () => {
                clearAlert(compraAlert);
                refreshQuote();
            });
        }

        if (btnComprar) {
            btnComprar.addEventListener('click', async () => {
                if (selectedSeats.size === 0) return;
                clearAlert(compraAlert);
                btnComprar.disabled = true;

                const ids = Array.from(selectedSeats.keys());
                const idMetodo = Number(selectMetodo.value);
                const isBatch = ids.length > 1;

                try {
                    const url = isBatch ? '/api/boletaje/comprar-lote' : '/api/boletaje/comprar';
                    const body = isBatch
                        ? { idsAsientos: ids, idMetodo }
                        : { idAsiento: ids[0], idMetodo };

                    const { payload, engine } = await apiFetch(url, { method: 'POST', body });

                    for (const seat of selectedSeats.values()) {
                        seat.btn.classList.remove('is-selected');
                        seat.btn.dataset.estado = 'VENDIDO';
                        seat.btn.disabled = true;
                        seat.btn.title = 'VENDIDO';
                    }
                    selectedSeats.clear();
                    renderSelectedChips();
                    quoteBox.hidden = true;
                    renderPurchaseResult(payload, engine, isBatch);
                    pollHealth();
                } catch (err) {
                    showAlert(compraAlert, err.message, err.status === 503 ? 'warn' : 'err');
                    btnComprar.disabled = selectedSeats.size === 0;
                    pollHealth();
                }
            });
        }
        const LEAVE_WARNING =
            'Tienes asientos seleccionados sin comprar. Si sales de esta página, se perderá tu selección. ¿Deseas continuar?';

        window.addEventListener('beforeunload', (event) => {
            if (selectedSeats.size > 0 && !window.__skipLeaveWarning) {
                event.preventDefault();
                event.returnValue = '';
            }
        });

        document.addEventListener('click', (event) => {
            if (selectedSeats.size === 0) return;
            const link = event.target.closest('a[href]');
            if (!link) return;

            const href = link.getAttribute('href') || '';
            if (
                href.startsWith('#') ||
                href.startsWith('mailto:') ||
                link.target === '_blank'
            ) {
                return;
            }

            if (!window.confirm(LEAVE_WARNING)) {
                event.preventDefault();
                event.stopPropagation();
            }
        });
    }

    if (isAdmin && btnAdminToggle) {
        for (const btn of seatButtons) {
            btn.addEventListener('click', () => {
                if (btn.dataset.estado === 'VENDIDO') return;
                clearAlert(adminSeatAlert);
                if (activeAdminSeatBtn) {
                    activeAdminSeatBtn.classList.remove('is-selected');
                }
                activeAdminSeatBtn = btn;
                btn.classList.add('is-selected');

                const estadoActual = btn.dataset.estado;
                adminSeatLabel.textContent = `${btn.dataset.zonaNombre} · Asiento ${btn.dataset.etiqueta}`;
                adminSeatStatus.textContent = `Estado actual: ${estadoActual}`;
                btnAdminToggle.hidden = false;
                btnAdminToggle.disabled = false;
                btnAdminToggle.textContent =
                    estadoActual === 'DISPONIBLE' ? 'Bloquear asiento' : 'Liberar asiento';
            });
        }

        btnAdminToggle.addEventListener('click', async () => {
            if (!activeAdminSeatBtn) return;
            clearAlert(adminSeatAlert);
            btnAdminToggle.disabled = true;

            const idAsiento = Number(activeAdminSeatBtn.dataset.seatId);
            const nuevoEstado =
                activeAdminSeatBtn.dataset.estado === 'DISPONIBLE' ? 'BLOQUEADO' : 'DISPONIBLE';

            try {
                await apiFetch(`/api/admin/asientos/${idAsiento}/estado`, {
                    method: 'PATCH',
                    body: { estado: nuevoEstado }
                });
                activeAdminSeatBtn.dataset.estado = nuevoEstado;
                activeAdminSeatBtn.title = nuevoEstado;
                adminSeatStatus.textContent = `Estado actual: ${nuevoEstado}`;
                btnAdminToggle.textContent =
                    nuevoEstado === 'DISPONIBLE' ? 'Bloquear asiento' : 'Liberar asiento';
                showAlert(adminSeatAlert, `Asiento actualizado a ${nuevoEstado}.`, 'ok');
            } catch (err) {
                showAlert(adminSeatAlert, err.message, err.status === 503 ? 'warn' : 'err');
            } finally {
                btnAdminToggle.disabled = false;
            }
        });
    }
});