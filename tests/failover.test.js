import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const BASE_URL = (process.env.TEST_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD;
const CLIENTE_EMAIL = process.env.TEST_CLIENTE_EMAIL;
const CLIENTE_PASSWORD = process.env.TEST_CLIENTE_PASSWORD;
const SEAT_ID = process.env.TEST_SEAT_ID ? Number(process.env.TEST_SEAT_ID) : null;
const METODO_ID = process.env.TEST_METODO_ID ? Number(process.env.TEST_METODO_ID) : null;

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
    assert.equal(out.payload?.data?.usuario?.rol, expectedRole);
    return extractCookie(out.res);
}

async function waitForHealth(predicate, { label, timeoutMs = 60000, intervalMs = 1500 }) {
    const deadline = Date.now() + timeoutMs;
    let lastState = null;

    while (Date.now() < deadline) {
        const res = await requestJson('/api/health');
        const h = res.payload?.data;
        if (h) {
            const sig = `${h.state}|${h.activeEngine}|mysql=${h.mysqlUp}|pg=${h.postgresUp}|pendPG=${h.pendingPgToMysql}`;
            if (sig !== lastState) {
                console.log(`  [health] ${sig}`);
                lastState = sig;
            }
            if (predicate(h)) return h;
        }
        await new Promise((r) => setTimeout(r, intervalMs));
    }

    throw new Error(`Tiempo agotado esperando estado: ${label}`);
}

async function findAvailableSeat() {
    const evRes = await requestJson('/api/eventos');
    assert.equal(evRes.status, 200);
    for (const ev of evRes.payload.data ?? []) {
        const detRes = await requestJson(`/api/eventos/${ev.id}`);
        if (detRes.status !== 200) continue;
        for (const zona of detRes.payload.data?.zonas ?? []) {
            for (const asiento of zona.asientos ?? []) {
                if (SEAT_ID ? asiento.id === SEAT_ID : asiento.estado === 'DISPONIBLE') {
                    assert.equal(asiento.estado, 'DISPONIBLE', `Asiento #${asiento.id} no esta DISPONIBLE.`);
                    return { eventoId: ev.id, eventoTitulo: ev.titulo, zonaNombre: zona.nombreZona, seat: asiento };
                }
            }
        }
    }
    throw new Error('No se encontro un asiento DISPONIBLE.');
}

async function getSeatStatus(eventoId, seatId) {
    const detRes = await requestJson(`/api/eventos/${eventoId}`);
    assert.equal(detRes.status, 200);
    for (const zona of detRes.payload.data?.zonas ?? []) {
        const found = (zona.asientos ?? []).find((a) => a.id === seatId);
        if (found) return { estado: found.estado, engine: detRes.engine };
    }
    return { estado: null, engine: detRes.engine };
}

async function main() {
    requireEnv('TEST_ADMIN_EMAIL', ADMIN_EMAIL);
    requireEnv('TEST_ADMIN_PASSWORD', ADMIN_PASSWORD);
    requireEnv('TEST_CLIENTE_EMAIL', CLIENTE_EMAIL);
    requireEnv('TEST_CLIENTE_PASSWORD', CLIENTE_PASSWORD);

    const rl = createInterface({ input, output });
    try {
        console.log('=== FASE 1: Estado inicial NORMAL ===');
        const h0 = await waitForHealth(
            (h) => h.state === 'NORMAL' && h.activeEngine === 'MYSQL' && h.mysqlUp && h.postgresUp,
            { label: 'NORMAL/MYSQL', timeoutMs: 15000 }
        );
        const conflictsBefore = h0.conflictsPgToMysql;

        const adminCookie = await login(ADMIN_EMAIL, ADMIN_PASSWORD, 'ADMIN');
        const clientCookie = await login(CLIENTE_EMAIL, CLIENTE_PASSWORD, 'CLIENTE');

        const queueBeforeRes = await requestJson('/api/admin/sync/cola?origen=postgres&limit=20', {
            cookie: adminCookie
        });
        assert.equal(queueBeforeRes.status, 200);
        const maxPgSyncIdBefore = (queueBeforeRes.payload.data ?? []).reduce(
            (max, row) => Math.max(max, Number(row.id)),
            0
        );

        const metodosRes = await requestJson('/api/metodos-pago');
        const metodo = METODO_ID
            ? metodosRes.payload.data.find((m) => m.id === METODO_ID)
            : metodosRes.payload.data[0];
        assert.ok(metodo, 'Metodo de pago no encontrado.');

        const target = await findAvailableSeat();
        console.log(
            `Asiento elegido: Evento #${target.eventoId} (${target.eventoTitulo}) · ${target.zonaNombre} · ${target.seat.etiqueta} (id=${target.seat.id})`
        );
        console.log('Asegurate de tener pnpm worker (o pnpm worker:dev) corriendo en otra terminal.');

        console.log('\n=== FASE 2: Simulacion de caida de MySQL ===');
        await rl.question('Deten el servicio de MySQL ahora y presiona Enter para continuar...');

        await waitForHealth(
            (h) => h.mysqlUp === false && h.activeEngine === 'POSTGRES' && h.state === 'FAILOVER',
            { label: 'FAILOVER/POSTGRES', timeoutMs: 45000 }
        );

        const readEventos = await requestJson('/api/eventos');
        assert.equal(readEventos.status, 200);
        assert.equal(readEventos.engine, 'POSTGRES', 'La lectura de eventos no conmuto a POSTGRES.');
        console.log('  [OK] Lectura de cartelera en POSTGRES');

        const blockedAdmin = await requestJson('/api/admin/recintos', {
            method: 'POST',
            cookie: adminCookie,
            body: {
                nombre: 'Recinto Bloqueado Failover',
                direccion: 'Calle Prueba 123',
                ciudad: 'Tantoyuca',
                capacidadTotal: 100
            }
        });
        assert.equal(
            blockedAdmin.status,
            503,
            `Se esperaba 503 en escritura admin durante failover y llego ${blockedAdmin.status}`
        );
        console.log(`  [OK] Escritura admin bloqueada (${blockedAdmin.status} ${blockedAdmin.payload?.error?.code})`);

        const compraRes = await requestJson('/api/boletaje/comprar', {
            method: 'POST',
            cookie: clientCookie,
            body: { idAsiento: target.seat.id, idMetodo: metodo.id }
        });
        assert.equal(
            compraRes.status,
            201,
            `La compra en failover fallo: ${JSON.stringify(compraRes.payload)}`
        );
        assert.equal(compraRes.engine, 'POSTGRES', 'La compra no se ejecuto en POSTGRES.');
        const folio = compraRes.payload.data.folio;
        console.log(`  [OK] Compra en respaldo confirmada: ${folio} (motor=${compraRes.engine})`);

        const misPg = await requestJson('/api/boletaje/mis-reservaciones', { cookie: clientCookie });
        assert.equal(misPg.status, 200);
        assert.equal(misPg.engine, 'POSTGRES');
        assert.ok(
            (misPg.payload.data ?? []).some((r) => r.folio === folio && r.estado === 'PAGADA'),
            'El folio no aparece en Mis Boletos desde POSTGRES.'
        );
        console.log('  [OK] Folio visible en Mis Boletos (POSTGRES)');

        const queueDuringRes = await requestJson('/api/admin/sync/cola?origen=postgres&limit=20', {
            cookie: adminCookie
        });
        assert.equal(queueDuringRes.status, 200);
        const syncItem = (queueDuringRes.payload.data ?? []).find(
            (row) => Number(row.id) > maxPgSyncIdBefore && row.entidad === 'COMPRA_ASIENTO'
        );
        assert.ok(syncItem, 'No se encontro el nuevo registro COMPRA_ASIENTO en la cola PG -> MySQL.');
        assert.equal(syncItem.estado, 'PENDIENTE', `Se esperaba estado PENDIENTE, llego ${syncItem.estado}.`);
        console.log(`  [OK] Cola PG -> MySQL encolada: id=${syncItem.id} estado=${syncItem.estado}`);

        console.log('\n=== FASE 3: Recuperacion de MySQL y reconciliacion ===');
        await rl.question('Vuelve a iniciar el servicio de MySQL ahora y presiona Enter para continuar...');

        const hAfter = await waitForHealth(
            (h) =>
                h.mysqlUp === true &&
                h.postgresUp === true &&
                h.state === 'NORMAL' &&
                h.activeEngine === 'MYSQL' &&
                h.pendingPgToMysql === 0,
            { label: 'NORMAL/MYSQL con cola PG drenada', timeoutMs: 60000 }
        );
        assert.equal(
            hAfter.conflictsPgToMysql,
            conflictsBefore,
            `Aumentaron los conflictos PG->MySQL (${conflictsBefore} -> ${hAfter.conflictsPgToMysql}).`
        );

        const misMysql = await requestJson('/api/boletaje/mis-reservaciones', { cookie: clientCookie });
        assert.equal(misMysql.status, 200);
        assert.equal(misMysql.engine, 'MYSQL', 'La lectura no regreso a MYSQL.');
        assert.ok(
            (misMysql.payload.data ?? []).some((r) => r.folio === folio && r.estado === 'PAGADA'),
            'El folio comprado en failover no se reconcilio hacia MySQL.'
        );
        console.log('  [OK] Folio reconciliado y visible en MySQL');

        const seatMysql = await getSeatStatus(target.eventoId, target.seat.id);
        assert.equal(seatMysql.engine, 'MYSQL');
        assert.equal(seatMysql.estado, 'VENDIDO', `Se esperaba asiento VENDIDO en MySQL, llego ${seatMysql.estado}.`);
        console.log(`  [OK] Asiento ${target.seat.etiqueta} marcado como VENDIDO en MySQL`);

        const queueAfterRes = await requestJson('/api/admin/sync/cola?origen=postgres&limit=20', {
            cookie: adminCookie
        });
        assert.equal(queueAfterRes.status, 200);
        const syncedItem = (queueAfterRes.payload.data ?? []).find((row) => Number(row.id) === Number(syncItem.id));
        assert.ok(syncedItem, `No se encontro el registro de cola #${syncItem.id} tras recuperar.`);
        assert.equal(
            syncedItem.estado,
            'SINCRONIZADO',
            `Se esperaba SINCRONIZADO, quedo en ${syncedItem.estado} (${syncedItem.ultimoError || 'sin detalle'}).`
        );
        console.log(`  [OK] Cola PG -> MySQL id=${syncedItem.id} en estado SINCRONIZADO`);

        const answer = (
            await rl.question(`\n¿Cancelar ahora el folio ${folio} para liberar el asiento? (s/N): `)
        )
            .trim()
            .toLowerCase();
        if (answer === 's' || answer === 'si') {
            const cancelRes = await requestJson(
                `/api/boletaje/reservaciones/${encodeURIComponent(folio)}/cancelar`,
                {
                    method: 'POST',
                    cookie: adminCookie,
                    body: { motivo: 'Limpieza automatica de prueba de failover' }
                }
            );
            assert.equal(cancelRes.status, 200, `Error al cancelar: ${JSON.stringify(cancelRes.payload)}`);
            console.log(`  [OK] Folio ${folio} cancelado en ${cancelRes.engine}; el worker lo replicara a PG.`);
        }

        console.log('\nPRUEBA DE FAILOVER Y RECONCILIACION: APROBADA');
    } finally {
        rl.close();
    }
}

main().catch((err) => {
    console.error('PRUEBA DE FAILOVER: FALLO ->', err.message);
    process.exit(1);
});