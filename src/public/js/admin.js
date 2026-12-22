document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('admin-root');
    if (!root) return;

    const {
        apiFetch,
        formatMoney,
        formatDateOnly,
        formatDateTime,
        showAlert,
        clearAlert,
        makeEl,
        makeBadge,
        pollHealth
    } = window.BoletajeUI;

    const isAdmin = root.dataset.isAdmin === 'true';
    const globalAlert = document.getElementById('admin-alert');

    const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
    const tabPanels = Array.from(document.querySelectorAll('.tab-panel'));

    const state = {
        recintos: [],
        eventos: [],
        imagenes: []
    };

    function activateTab(tabName) {
        for (const btn of tabButtons) {
            btn.classList.toggle('is-active', btn.dataset.tab === tabName);
        }
        for (const panel of tabPanels) {
            panel.hidden = panel.id !== `tab-${tabName}`;
        }
    }

    function setEmptyRow(tbody, colSpan, message) {
        tbody.textContent = '';
        const tr = document.createElement('tr');
        const td = makeEl('td', 'muted', message);
        td.colSpan = colSpan;
        tr.appendChild(td);
        tbody.appendChild(tr);
    }

    function badgeVariantForStatus(status) {
        if (['ACTIVO', 'PAGADA', 'SINCRONIZADO', 'DISPONIBLE'].includes(status)) return 'ok';
        if (['PROGRAMADO', 'PENDIENTE'].includes(status)) return 'warn';
        if (['CANCELADO', 'CANCELADA', 'ERROR', 'CONFLICTO', 'BLOQUEADO'].includes(status)) {
            return 'err';
        }
        return 'neutral';
    }

    function populateSelect(select, items, { valueKey, labelFn, placeholder }) {
        if (!select) return;
        const previous = select.value;
        select.textContent = '';
        if (placeholder !== undefined) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = placeholder;
            select.appendChild(opt);
        }
        for (const item of items) {
            const opt = document.createElement('option');
            opt.value = String(item[valueKey]);
            opt.textContent = labelFn(item);
            select.appendChild(opt);
        }
        if (previous && Array.from(select.options).some((o) => o.value === previous)) {
            select.value = previous;
        }
    }

    async function loadCatalogosBase() {
        const [recRes, evRes, imgRes] = await Promise.all([
            apiFetch('/api/recintos'),
            apiFetch('/api/eventos?todos=true'),
            apiFetch('/api/admin/imagenes-eventos')
        ]);
        state.recintos = recRes.payload.data ?? [];
        state.eventos = evRes.payload.data ?? [];
        state.imagenes = imgRes.payload.data ?? [];

        populateSelect(document.getElementById('rep-filtro-evento'), state.eventos, {
            valueKey: 'id',
            labelFn: (e) => `#${e.id} ${e.titulo}`,
            placeholder: 'Todos los eventos'
        });
        populateSelect(document.getElementById('aud-filtro-evento'), state.eventos, {
            valueKey: 'id',
            labelFn: (e) => `#${e.id} ${e.titulo}`,
            placeholder: 'Todos los eventos'
        });

        if (isAdmin) {
            populateSelect(document.getElementById('recinto-select-id'), state.recintos, {
                valueKey: 'id',
                labelFn: (r) => `Editar #${r.id} — ${r.nombre}`,
                placeholder: 'Nuevo recinto'
            });
            populateSelect(document.getElementById('evento-id-recinto'), state.recintos, {
                valueKey: 'id',
                labelFn: (r) => `${r.nombre} (${r.ciudad})`,
                placeholder: undefined
            });
            populateSelect(document.getElementById('evento-select-id'), state.eventos, {
                valueKey: 'id',
                labelFn: (e) => `Editar #${e.id} — ${e.titulo}`,
                placeholder: 'Nuevo evento'
            });
            populateSelect(
                document.getElementById('evento-imagen'),
                state.imagenes.map((n) => ({ id: n, label: n })),
                {
                    valueKey: 'id',
                    labelFn: (i) => i.label,
                    placeholder: 'Usar imagen por categoría (predeterminada)'
                }
            );
            populateSelect(document.getElementById('zona-id-evento'), state.eventos, {
                valueKey: 'id',
                labelFn: (e) => `#${e.id} ${e.titulo} (${e.estado})`,
                placeholder: undefined
            });
            populateSelect(document.getElementById('zona-edit-evento'), state.eventos, {
                valueKey: 'id',
                labelFn: (e) => `#${e.id} ${e.titulo}`,
                placeholder: 'Selecciona un evento'
            });
        }
    }

    async function loadOcupacion() {
        const tbody = document.getElementById('tbody-ocupacion');
        const { payload } = await apiFetch('/api/admin/reportes/eventos-ocupacion');
        const rows = payload.data ?? [];

        const totalVendidos = rows.reduce((acc, r) => acc + Number(r.asientosVendidos || 0), 0);
        const totalIngresos = rows.reduce((acc, r) => acc + Number(r.ingresosTotales || 0), 0);
        const totalCreados = rows.reduce((acc, r) => acc + Number(r.asientosCreados || 0), 0);
        const ocupacionProm = totalCreados > 0 ? (totalVendidos * 100) / totalCreados : 0;

        const kpiEventos = document.getElementById('kpi-eventos');
        const kpiVendidos = document.getElementById('kpi-vendidos');
        const kpiOcupacion = document.getElementById('kpi-ocupacion');
        const kpiIngresos = document.getElementById('kpi-ingresos');
        if (kpiEventos) kpiEventos.textContent = String(rows.length);
        if (kpiVendidos) kpiVendidos.textContent = String(totalVendidos);
        if (kpiOcupacion) kpiOcupacion.textContent = `${ocupacionProm.toFixed(1)}%`;
        if (kpiIngresos) kpiIngresos.textContent = formatMoney(totalIngresos);

        if (rows.length === 0) {
            setEmptyRow(tbody, 8, 'Sin eventos registrados.');
            return;
        }
        tbody.textContent = '';
        for (const r of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', '', r.evento));
            tr.appendChild(makeEl('td', '', `${formatDateOnly(r.fechaEvento)} ${r.horaInicio.slice(0, 5)}`));
            const tdEstado = document.createElement('td');
            tdEstado.appendChild(makeBadge(r.estadoEvento, badgeVariantForStatus(r.estadoEvento)));
            tr.appendChild(tdEstado);
            tr.appendChild(makeEl('td', '', r.recinto));
            tr.appendChild(makeEl('td', 'text-right', r.asientosCreados));
            tr.appendChild(makeEl('td', 'text-right', `${r.asientosVendidos} / ${r.asientosDisponibles} / ${r.asientosBloqueados}`));
            tr.appendChild(makeEl('td', 'text-right', `${r.porcentajeOcupacion.toFixed(2)}%`));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.ingresosTotales)));
            tbody.appendChild(tr);
        }
    }

    async function loadMetodosPago() {
        const tbody = document.getElementById('tbody-metodos');
        const { payload } = await apiFetch('/api/admin/reportes/metodos-pago');
        const rows = payload.data ?? [];
        if (rows.length === 0) {
            setEmptyRow(tbody, 6, 'Sin metodos de pago.');
            return;
        }
        tbody.textContent = '';
        for (const r of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', '', r.nombreMetodo));
            tr.appendChild(makeEl('td', 'text-right', `${r.comisionPorcentaje.toFixed(2)}%`));
            tr.appendChild(makeEl('td', 'text-right', r.totalReservacionesPagadas));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.sumaSubtotales)));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.sumaCargosServicio)));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.sumaTotalPagado)));
            tbody.appendChild(tr);
        }
    }

    async function loadReservaciones() {
        const tbody = document.getElementById('tbody-reservaciones');
        const params = new URLSearchParams();
        const idEvento = document.getElementById('rep-filtro-evento').value;
        const estado = document.getElementById('rep-filtro-estado').value;
        const fechaDesde = document.getElementById('rep-filtro-desde').value;
        const fechaHasta = document.getElementById('rep-filtro-hasta').value;
        if (idEvento) params.set('idEvento', idEvento);
        if (estado) params.set('estado', estado);
        if (fechaDesde) params.set('fechaDesde', fechaDesde);
        if (fechaHasta) params.set('fechaHasta', fechaHasta);

        const qs = params.toString() ? `?${params.toString()}` : '';
        const { payload } = await apiFetch(`/api/admin/reportes/reservaciones${qs}`);
        const rows = payload.data ?? [];
        const colSpan = isAdmin ? 9 : 8;
        if (rows.length === 0) {
            setEmptyRow(tbody, colSpan, 'No hay reservaciones con los filtros actuales.');
            return;
        }

        tbody.textContent = '';
        for (const r of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', 'mono', r.folio));
            tr.appendChild(makeEl('td', '', `${r.cliente} (${r.correoCliente})`));
            tr.appendChild(makeEl('td', '', r.evento));
            tr.appendChild(makeEl('td', '', `${r.zona} · ${r.asiento}`));
            tr.appendChild(makeEl('td', '', r.metodoPago));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.totalPagar)));
            const tdEstado = document.createElement('td');
            tdEstado.appendChild(makeBadge(r.estado, badgeVariantForStatus(r.estado)));
            tr.appendChild(tdEstado);
            tr.appendChild(makeEl('td', 'small', formatDateTime(r.creadoEn)));
            if (isAdmin) {
                const tdAcc = document.createElement('td');
                if (r.estado === 'PAGADA') {
                    const btn = makeEl('button', 'btn btn-danger btn-sm', 'Cancelar');
                    btn.type = 'button';
                    btn.addEventListener('click', () => {
                        const folioInput = document.getElementById('cancel-folio');
                        if (folioInput) folioInput.value = r.folio;
                        activateTab('catalogo');
                        document.getElementById('cancel-motivo')?.focus();
                    });
                    tdAcc.appendChild(btn);
                } else {
                    tdAcc.appendChild(makeEl('span', 'muted small', '-'));
                }
                tr.appendChild(tdAcc);
            }
            tbody.appendChild(tr);
        }
    }

    async function loadAuditoriaPrecios() {
        const tbody = document.getElementById('tbody-auditoria');
        const params = new URLSearchParams();
        const idEvento = document.getElementById('aud-filtro-evento').value;
        if (idEvento) params.set('idEvento', idEvento);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const { payload } = await apiFetch(`/api/admin/auditoria/precios${qs}`);
        const rows = payload.data ?? [];
        if (rows.length === 0) {
            setEmptyRow(tbody, 7, 'Sin cambios de precio registrados.');
            return;
        }
        tbody.textContent = '';
        for (const r of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', 'small', formatDateTime(r.fechaCambio)));
            tr.appendChild(makeEl('td', '', r.evento));
            tr.appendChild(makeEl('td', '', r.zona));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.precioAnterior)));
            tr.appendChild(makeEl('td', 'text-right', formatMoney(r.precioNuevo)));
            tr.appendChild(makeEl('td', 'mono small', r.usuarioBd));
            tr.appendChild(makeEl('td', 'small', r.usuarioApp || '-'));
            tbody.appendChild(tr);
        }
    }

    async function loadColaSync() {
        const tbody = document.getElementById('tbody-sync');
        const origen = document.getElementById('sync-origen').value;
        const estado = document.getElementById('sync-estado').value;
        const params = new URLSearchParams({ origen, limit: '50' });
        if (estado) params.set('estado', estado);

        const { payload } = await apiFetch(`/api/admin/sync/cola?${params.toString()}`);
        const rows = payload.data ?? [];
        if (rows.length === 0) {
            setEmptyRow(tbody, 7, 'Sin registros en la cola seleccionada.');
            return;
        }
        tbody.textContent = '';
        for (const r of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', 'mono', r.id));
            tr.appendChild(makeEl('td', 'mono small', r.entidad));
            tr.appendChild(makeEl('td', 'mono', r.idReferencia));
            const tdEstado = document.createElement('td');
            tdEstado.appendChild(makeBadge(r.estado, badgeVariantForStatus(r.estado)));
            tr.appendChild(tdEstado);
            tr.appendChild(makeEl('td', 'text-right', r.intentos));
            tr.appendChild(makeEl('td', 'small', formatDateTime(r.creadoEn)));
            tr.appendChild(makeEl('td', 'small', r.ultimoError || (r.sincronizadoEn ? `Sync: ${formatDateTime(r.sincronizadoEn)}` : '-')));
            tbody.appendChild(tr);
        }
    }

    async function loadUsuarios() {
        const tbody = document.getElementById('tbody-usuarios');
        const { payload } = await apiFetch('/api/admin/usuarios');
        const rows = payload.data ?? [];
        const colSpan = isAdmin ? 6 : 5;
        if (rows.length === 0) {
            setEmptyRow(tbody, colSpan, 'Sin usuarios registrados.');
            return;
        }
        tbody.textContent = '';
        for (const u of rows) {
            const tr = document.createElement('tr');
            tr.appendChild(makeEl('td', 'mono', u.id));
            tr.appendChild(makeEl('td', '', u.nombreCompleto));
            tr.appendChild(makeEl('td', '', u.correo));
            tr.appendChild(makeEl('td', '', u.rol || '-'));
            const tdActivo = document.createElement('td');
            tdActivo.appendChild(makeBadge(u.activo ? 'ACTIVO' : 'INACTIVO', u.activo ? 'ok' : 'err'));
            tr.appendChild(tdActivo);

            if (isAdmin) {
                const tdAcc = document.createElement('td');
                const btn = makeEl(
                    'button',
                    u.activo ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm',
                    u.activo ? 'Desactivar' : 'Activar'
                );
                btn.type = 'button';
                btn.addEventListener('click', async () => {
                    clearAlert(globalAlert);
                    btn.disabled = true;
                    try {
                        await apiFetch(`/api/admin/usuarios/${u.id}/estado`, {
                            method: 'PATCH',
                            body: { activo: !u.activo }
                        });
                        showAlert(globalAlert, `Estado actualizado para ${u.correo}.`, 'ok');
                        await loadUsuarios();
                    } catch (err) {
                        showAlert(globalAlert, err.message, err.status === 503 ? 'warn' : 'err');
                        btn.disabled = false;
                    }
                });
                tdAcc.appendChild(btn);
                tr.appendChild(tdAcc);
            }
            tbody.appendChild(tr);
        }
    }

    async function refreshAllReports() {
        await Promise.all([loadOcupacion(), loadMetodosPago(), loadReservaciones()]);
    }

    for (const btn of tabButtons) {
        btn.addEventListener('click', async () => {
            clearAlert(globalAlert);
            const tab = btn.dataset.tab;
            activateTab(tab);
            try {
                if (tab === 'reportes') await refreshAllReports();
                else if (tab === 'auditoria') await loadAuditoriaPrecios();
                else if (tab === 'sync') await loadColaSync();
                else if (tab === 'usuarios') await loadUsuarios();
                else if (tab === 'catalogo') await loadCatalogosBase();
            } catch (err) {
                showAlert(globalAlert, err.message, 'err');
            }
        });
    }

    document.getElementById('form-filtro-rep')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearAlert(globalAlert);
        try {
            await loadReservaciones();
        } catch (err) {
            showAlert(globalAlert, err.message, 'err');
        }
    });

    document.getElementById('btn-refresh-aud')?.addEventListener('click', async () => {
        clearAlert(globalAlert);
        try {
            await loadAuditoriaPrecios();
        } catch (err) {
            showAlert(globalAlert, err.message, 'err');
        }
    });

    function buildReporteExportQuery(formato) {
        const params = new URLSearchParams({ formato });
        const idEvento = document.getElementById('rep-filtro-evento')?.value;
        const estado = document.getElementById('rep-filtro-estado')?.value;
        const fechaDesde = document.getElementById('rep-filtro-desde')?.value;
        const fechaHasta = document.getElementById('rep-filtro-hasta')?.value;
        if (idEvento) params.set('idEvento', idEvento);
        if (estado) params.set('estado', estado);
        if (fechaDesde) params.set('fechaDesde', fechaDesde);
        if (fechaHasta) params.set('fechaHasta', fechaHasta);
        return params.toString();
    }

    function buildAuditoriaExportQuery(formato) {
        const params = new URLSearchParams({ formato });
        const idEvento = document.getElementById('aud-filtro-evento')?.value;
        if (idEvento) params.set('idEvento', idEvento);
        return params.toString();
    }

    document.getElementById('btn-export-rep-xlsx')?.addEventListener('click', () => {
        window.location.href = `/api/admin/reportes/exportar?${buildReporteExportQuery('xlsx')}`;
    });

    document.getElementById('btn-export-rep-pdf')?.addEventListener('click', () => {
        window.location.href = `/api/admin/reportes/exportar?${buildReporteExportQuery('pdf')}`;
    });

    document.getElementById('btn-export-aud-xlsx')?.addEventListener('click', () => {
        window.location.href = `/api/admin/auditoria/precios/exportar?${buildAuditoriaExportQuery('xlsx')}`;
    });

    document.getElementById('btn-export-aud-pdf')?.addEventListener('click', () => {
        window.location.href = `/api/admin/auditoria/precios/exportar?${buildAuditoriaExportQuery('pdf')}`;
    });

    document.getElementById('btn-refresh-sync')?.addEventListener('click', async () => {
        clearAlert(globalAlert);
        try {
            await loadColaSync();
        } catch (err) {
            showAlert(globalAlert, err.message, 'err');
        }
    });

    if (isAdmin) {
        // Cancelar reservacion
        const formCancel = document.getElementById('form-cancelar');
        const cancelAlert = document.getElementById('cancel-alert');
        formCancel?.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert(cancelAlert);
            const folio = document.getElementById('cancel-folio').value.trim().toUpperCase();
            const motivo = document.getElementById('cancel-motivo').value.trim();
            try {
                const { payload } = await apiFetch(
                    `/api/boletaje/reservaciones/${encodeURIComponent(folio)}/cancelar`,
                    { method: 'POST', body: { motivo } }
                );
                const d = payload.data;
                showAlert(
                    cancelAlert,
                    `Reservación ${folio} cancelada. Reembolso registrado por ${formatMoney(d.montoReembolsado)}.`,
                    'ok'
                );
                formCancel.reset();
                pollHealth();
            } catch (err) {
                showAlert(cancelAlert, err.message, err.status === 503 ? 'warn' : 'err');
            }
        });

        // Recintos
        const recintoSelect = document.getElementById('recinto-select-id');
        const formRecinto = document.getElementById('form-recinto');
        const recintoAlert = document.getElementById('recinto-alert');
        recintoSelect?.addEventListener('change', () => {
            const id = Number(recintoSelect.value);
            const found = state.recintos.find((r) => r.id === id);
            if (!found) {
                formRecinto.reset();
                return;
            }
            formRecinto.nombre.value = found.nombre;
            formRecinto.direccion.value = found.direccion;
            formRecinto.ciudad.value = found.ciudad;
            formRecinto.capacidadTotal.value = found.capacidadTotal;
        });

        formRecinto?.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert(recintoAlert);
            const idEdit = recintoSelect.value;
            const body = {
                nombre: formRecinto.nombre.value.trim(),
                direccion: formRecinto.direccion.value.trim(),
                ciudad: formRecinto.ciudad.value.trim(),
                capacidadTotal: Number(formRecinto.capacidadTotal.value)
            };
            try {
                await apiFetch(idEdit ? `/api/admin/recintos/${idEdit}` : '/api/admin/recintos', {
                    method: idEdit ? 'PUT' : 'POST',
                    body
                });
                showAlert(recintoAlert, idEdit ? 'Recinto actualizado.' : 'Recinto creado.', 'ok');
                formRecinto.reset();
                recintoSelect.value = '';
                await loadCatalogosBase();
            } catch (err) {
                showAlert(recintoAlert, err.message, err.status === 503 ? 'warn' : 'err');
            }
        });

        // Eventos
        const eventoSelect = document.getElementById('evento-select-id');
        const formEvento = document.getElementById('form-evento');
        const eventoAlert = document.getElementById('evento-alert');
        eventoSelect?.addEventListener('change', () => {
            const id = Number(eventoSelect.value);
            const found = state.eventos.find((ev) => ev.id === id);
            if (!found) {
                formEvento.reset();
                return;
            }
            formEvento.idRecinto.value = String(found.idRecinto);
            formEvento.titulo.value = found.titulo;
            formEvento.descripcion.value = found.descripcion || '';
            formEvento.categoria.value = found.categoria;
            formEvento.fechaEvento.value = found.fechaEvento;
            formEvento.horaInicio.value = found.horaInicio.slice(0, 5);
            formEvento.estado.value = found.estado;
            formEvento.imagen.value = found.imagen || '';
        });

        formEvento?.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert(eventoAlert);
            const idEdit = eventoSelect.value;
            const body = {
                idRecinto: Number(formEvento.idRecinto.value),
                titulo: formEvento.titulo.value.trim(),
                descripcion: formEvento.descripcion.value.trim(),
                categoria: formEvento.categoria.value.trim(),
                fechaEvento: formEvento.fechaEvento.value,
                horaInicio: formEvento.horaInicio.value,
                estado: formEvento.estado.value,
                imagen: formEvento.imagen.value || null
            };
            try {
                await apiFetch(idEdit ? `/api/admin/eventos/${idEdit}` : '/api/admin/eventos', {
                    method: idEdit ? 'PUT' : 'POST',
                    body
                });
                showAlert(eventoAlert, idEdit ? 'Evento actualizado.' : 'Evento creado.', 'ok');
                formEvento.reset();
                eventoSelect.value = '';
                await loadCatalogosBase();
            } catch (err) {
                showAlert(eventoAlert, err.message, err.status === 503 ? 'warn' : 'err');
            }
        });

        const btnUploadImagen = document.getElementById('btn-upload-imagen');
        const inputImagenFile = document.getElementById('evento-imagen-file');
        const selectImagen = document.getElementById('evento-imagen');

        btnUploadImagen?.addEventListener('click', () => {
            inputImagenFile?.click();
        });

        inputImagenFile?.addEventListener('change', async () => {
            const file = inputImagenFile.files?.[0];
            if (!file) return;
            clearAlert(eventoAlert);

            const formData = new FormData();
            formData.append('imagen', file);

            btnUploadImagen.disabled = true;
            try {
                const resp = await fetch('/api/admin/imagenes-eventos', {
                    method: 'POST',
                    body: formData
                });
                const payload = await resp.json().catch(() => ({}));
                if (!resp.ok) {
                    throw new Error(payload.error?.message || payload.message || 'No se pudo subir la imagen.');
                }

                const { imagen } = payload.data;
                if (!state.imagenes.includes(imagen)) {
                    state.imagenes.push(imagen);
                }
                const opt = document.createElement('option');
                opt.value = imagen;
                opt.textContent = imagen;
                selectImagen.appendChild(opt);
                selectImagen.value = imagen;

                showAlert(eventoAlert, 'Imagen subida. Guarda el evento para aplicarla.', 'ok');
            } catch (err) {
                showAlert(eventoAlert, err.message, 'err');
            } finally {
                btnUploadImagen.disabled = false;
                inputImagenFile.value = '';
            }
        });

        // Crear zona con asientos
        const formZona = document.getElementById('form-zona-crear');
        const zonaAlert = document.getElementById('zona-crear-alert');
        formZona?.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert(zonaAlert);
            const body = {
                idEvento: Number(formZona.idEvento.value),
                nombreZona: formZona.nombreZona.value.trim(),
                precioBase: Number(formZona.precioBase.value),
                fila: formZona.fila.value.trim().toUpperCase(),
                cantidadAsientos: Number(formZona.cantidadAsientos.value)
            };
            try {
                const { payload } = await apiFetch('/api/admin/zonas', { method: 'POST', body });
                const z = payload.data.zona;
                showAlert(
                    zonaAlert,
                    `Zona "${z.nombreZona}" creada con ${z.capacidadZona} asientos.`,
                    'ok'
                );
                formZona.reset();
            } catch (err) {
                showAlert(zonaAlert, err.message, err.status === 503 ? 'warn' : 'err');
            }
        });

        // Editar zona (precio/capacidad/nombre -> dispara auditoria de precios)
        const zonaEditEvento = document.getElementById('zona-edit-evento');
        const zonaEditSelect = document.getElementById('zona-edit-id');
        const formZonaEdit = document.getElementById('form-zona-editar');
        const zonaEditAlert = document.getElementById('zona-editar-alert');
        let zonasCargadas = [];

        zonaEditEvento?.addEventListener('change', async () => {
            zonasCargadas = [];
            zonaEditSelect.textContent = '';
            const idEv = zonaEditEvento.value;
            if (!idEv) return;
            try {
                const { payload } = await apiFetch(`/api/eventos/${idEv}`);
                zonasCargadas = payload.data?.zonas ?? [];
                populateSelect(zonaEditSelect, zonasCargadas, {
                    valueKey: 'id',
                    labelFn: (z) => `${z.nombreZona} (${formatMoney(z.precioBase)})`,
                    placeholder: 'Selecciona una zona'
                });
            } catch (err) {
                showAlert(zonaEditAlert, err.message, 'err');
            }
        });

        zonaEditSelect?.addEventListener('change', () => {
            const found = zonasCargadas.find((z) => z.id === Number(zonaEditSelect.value));
            if (!found) return;
            formZonaEdit.nombreZona.value = found.nombreZona;
            formZonaEdit.precioBase.value = found.precioBase;
            formZonaEdit.capacidadZona.value = found.capacidadZona;
        });

        formZonaEdit?.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAlert(zonaEditAlert);
            const idZona = zonaEditSelect.value;
            if (!idZona) {
                showAlert(zonaEditAlert, 'Selecciona una zona primero.', 'warn');
                return;
            }
            const body = {
                nombreZona: formZonaEdit.nombreZona.value.trim(),
                precioBase: Number(formZonaEdit.precioBase.value),
                capacidadZona: Number(formZonaEdit.capacidadZona.value)
            };
            try {
                await apiFetch(`/api/admin/zonas/${idZona}`, { method: 'PUT', body });
                showAlert(
                    zonaEditAlert,
                    'Zona actualizada. Si cambiaste el precio, revisa la pestana Auditoria de Precios.',
                    'ok'
                );
            } catch (err) {
                showAlert(zonaEditAlert, err.message, err.status === 503 ? 'warn' : 'err');
            }
        });
    }

    (async () => {
        try {
            await loadCatalogosBase();
            await refreshAllReports();
        } catch (err) {
            showAlert(globalAlert, err.message, 'err');
        }
    })();
});
