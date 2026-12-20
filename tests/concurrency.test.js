import assert from 'node:assert/strict';

const BASE_URL = (process.env.TEST_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const CONCURRENCY = Number(process.env.TEST_CONCURRENCY || 15);
const CLIENTE_EMAIL = process.env.TEST_CLIENTE_EMAIL;
const CLIENTE_PASSWORD = process.env.TEST_CLIENTE_PASSWORD;
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';
const SEAT_ID = process.env.TEST_SEAT_ID ? Number(process.env.TEST_SEAT_ID) : null;
const EVENT_ID = process.env.TEST_EVENT_ID ? Number(process.env.TEST_EVENT_ID) : null;
const METODO_ID = process.env.TEST_METODO_ID ? Number(process.env.TEST_METODO_ID) : null;
const KEEP_RESERVATION = process.env.TEST_KEEP === '1';

function requireEnv(name, value) {
    if (!value) {
        throw new Error(`Falta la variable de entorno ${name}.`);
    }
}

function extractCookie(res) {
    const rawList =
        typeof res.headers.getSetCookie === 'function'
            ? res.headers.getSetCookie()
            : [res.headers.get('set-cookie')].filter(Boolean);
    const tokenPair = rawList
        .map((c) => c.split(';')[0].trim())
        .find((pair) => pair.startsWith('boletaje_token='));
    if (!tokenPair) {
        throw new Error('El login no devolvio la cookie boletaje_token.');
    }
    return tokenPair;
}

async function requestJson(path, { method = 'GET', body, cookie } = {}) {
    const headers = { Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });

    const text = await res.text();
    let payload = null;
    try {
        payload = JSON.parse(text);
    } catch {
        payload = { raw: text };
    }

    return {
        status: res.status,
        engine: res.headers.get('X-DB-Engine'),
        payload,
        res
    };
}

async function login(correo, password, expectedRole) {
    const out = await requestJson('/api/auth/login', {
        method: 'POST',
        body: { correo, password }
    });
    assert.equal(out.status, 200, `Login fallido para ${correo}: ${JSON.stringify(out.payload)}`);
    if (expectedRole) {
        assert.equal(
            out.payload?.data?.usuario?.rol,
            expectedRole,
            `Se esperaba rol ${expectedRole} para ${correo}`
        );
    }
    return extractCookie(out.res);
}

async function findTargetSeat() {
    const evRes = await requestJson('/api/eventos');
    assert.equal(evRes.status, 200, 'No se pudo listar eventos activos.');
    const eventos = EVENT_ID
        ? (evRes.payload.data ?? []).filter((e) => e.id === EVENT_ID)
        : (evRes.payload.data ?? []);

    for (const ev of eventos) {
        const detRes = await requestJson(`/api/eventos/${ev.id}`);
        if (detRes.status !== 200) continue;
        for (const zona of detRes.payload.data?.zonas ?? []) {
            for (const asiento of zona.asientos ?? []) {
                const matchById = SEAT_ID ? asiento.id === SEAT_ID : asiento.estado === 'DISPONIBLE';
                if (matchById) {
                    assert.equal(
                        asiento.estado,
                        'DISPONIBLE',
                        `El asiento #${asiento.id} (${asiento.etiqueta}) no esta DISPONIBLE (estado: ${asiento.estado}).`
                    );
                    return {
                        eventoId: ev.id,
                        eventoTitulo: ev.titulo,
                        zonaNombre: zona.nombreZona,
                        seat: asiento
                    };
                }
            }
        }
    }

    throw new Error('No se encontro un asiento DISPONIBLE para la prueba.');
}

async function getSeatStatus(eventoId, seatId) {
    const detRes = await requestJson(`/api/eventos/${eventoId}`);
    assert.equal(detRes.status, 200, 'No se pudo consultar el detalle del evento.');
    for (const zona of detRes.payload.data?.zonas ?? []) {
        const found = (zona.asientos ?? []).find((a) => a.id === seatId);
        if (found) return found.estado;
    }
    return null;
}

async function main() {
    requireEnv('TEST_CLIENTE_EMAIL', CLIENTE_EMAIL);
    requireEnv('TEST_CLIENTE_PASSWORD', CLIENTE_PASSWORD);
    assert.ok(Number.isInteger(CONCURRENCY) && CONCURRENCY >= 2, 'TEST_CONCURRENCY debe ser >= 2.');

    const health = await requestJson('/api/health');
    assert.equal(health.status, 200, 'El servidor no esta saludable.');
    console.log(`Health inicial: ${health.payload.data.activeEngine} (${health.payload.data.state})`);

    const clientCookie = await login(CLIENTE_EMAIL, CLIENTE_PASSWORD, 'CLIENTE');

    const metodosRes = await requestJson('/api/metodos-pago');
    assert.equal(metodosRes.status, 200, 'No se pudieron consultar metodos de pago.');
    const metodo = METODO_ID
        ? metodosRes.payload.data.find((m) => m.id === METODO_ID)
        : metodosRes.payload.data[0];
    assert.ok(metodo, 'Metodo de pago no encontrado.');

    const target = await findTargetSeat();
    console.log(
        `Objetivo: Evento #${target.eventoId} (${target.eventoTitulo}) · ${target.zonaNombre} · Asiento ${target.seat.etiqueta} (id=${target.seat.id})`
    );
    console.log(`Disparando ${CONCURRENCY} compras simultaneas...`);

    const start = performance.now();
    const promises = Array.from({ length: CONCURRENCY }, (_, idx) =>
        requestJson('/api/boletaje/comprar', {
            method: 'POST',
            cookie: clientCookie,
            body: { idAsiento: target.seat.id, idMetodo: metodo.id }
        }).then((r) => ({ intento: idx + 1, ...r }))
    );
    const results = await Promise.all(promises);
    const elapsedMs = Math.round(performance.now() - start);

    const winners = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);
    const others = results.filter((r) => r.status !== 201 && r.status !== 409);

    console.log(
        `Resultado en ${elapsedMs} ms -> 201 OK: ${winners.length} | 409 Conflicto: ${conflicts.length} | Otros: ${others.length}`
    );

    if (others.length > 0) {
        console.error('Respuestas inesperadas:', JSON.stringify(others.map((o) => ({
            intento: o.intento,
            status: o.status,
            payload: o.payload
        })), null, 2));
    }

    assert.equal(winners.length, 1, `Se esperaba exactamente 1 compra exitosa, hubo ${winners.length}.`);
    assert.equal(
        conflicts.length,
        CONCURRENCY - 1,
        `Se esperaban ${CONCURRENCY - 1} rechazos 409, hubo ${conflicts.length}.`
    );
    assert.equal(others.length, 0, 'Hubo respuestas HTTP distintas de 201/409.');

    const winningData = winners[0].payload.data;
    console.log(
        `Ganador: intento #${winners[0].intento} | Folio: ${winningData.folio} | Total: ${winningData.totalPagar} | Motor: ${winners[0].engine}`
    );

    const estadoFinal = await getSeatStatus(target.eventoId, target.seat.id);
    assert.equal(estadoFinal, 'VENDIDO', `Se esperaba estado VENDIDO y quedo en ${estadoFinal}.`);
    console.log(`Verificacion en BD: asiento ${target.seat.etiqueta} = ${estadoFinal}`);

    if (ADMIN_EMAIL && ADMIN_PASSWORD && !KEEP_RESERVATION) {
        const adminCookie = await login(ADMIN_EMAIL, ADMIN_PASSWORD, 'ADMIN');
        const cancelRes = await requestJson(
            `/api/boletaje/reservaciones/${encodeURIComponent(winningData.folio)}/cancelar`,
            {
                method: 'POST',
                cookie: adminCookie,
                body: { motivo: 'Limpieza automatica de prueba de concurrencia' }
            }
        );
        assert.equal(
            cancelRes.status,
            200,
            `No se pudo cancelar el folio de prueba: ${JSON.stringify(cancelRes.payload)}`
        );
        const estadoPostCancel = await getSeatStatus(target.eventoId, target.seat.id);
        assert.equal(estadoPostCancel, 'DISPONIBLE');
        console.log(`Limpieza OK: folio ${winningData.folio} cancelado y asiento liberado.`);
    }

    console.log('PRUEBA DE CONCURRENCIA: APROBADA');
}

main().catch((err) => {
    console.error('PRUEBA DE CONCURRENCIA: FALLO ->', err.message);
    process.exit(1);
});