import { parseJsonField } from '../../utils/dates.js';
import { mapOutboxItem } from '../../mappers/index.js';

const SYNC_LOCK_KEY = 'boletaje_sync_pg_to_mysql';

async function withPgTx(pool, fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch {
            // Ignorar si se perdio la conexion
        }
        throw err;
    } finally {
        client.release();
    }
}

async function resyncSequence(client, tableName) {
    await client.query(
        `
        SELECT setval(
            pg_get_serial_sequence($1, 'id'),
            COALESCE((SELECT MAX(id) FROM ${tableName}), 1),
            (SELECT COUNT(*) > 0 FROM ${tableName})
        )
        `,
        [tableName]
    );
}

export async function ejecutarConCandado(pool, handler) {
    const client = await pool.connect();
    let locked = false;
    try {
        const { rows } = await client.query(
            'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
            [SYNC_LOCK_KEY]
        );
        locked = rows[0]?.locked === true;
        if (!locked) {
            return { acquired: false, result: null };
        }
        const result = await handler(client);
        return { acquired: true, result };
    } finally {
        if (locked) {
            try {
                await client.query('SELECT pg_advisory_unlock(hashtext($1))', [SYNC_LOCK_KEY]);
            } catch {
                // Socket cerrado; PG libera el advisory lock automaticamente
            }
        }
        client.release();
    }
}

export async function obtenerPendientes(client, { maxIntentos, limit }) {
    const { rows } = await client.query(
        `
        SELECT id, entidad, id_referencia, payload, estado, intentos, ultimo_error, creado_en, sincronizado_en
        FROM operativa.pendientes_sync
        WHERE estado = 'PENDIENTE'
           OR (estado = 'ERROR' AND intentos < $1)
        ORDER BY id ASC
        LIMIT $2
        `,
        [maxIntentos, limit]
    );
    return rows.map((row) => ({
        ...row,
        id: Number(row.id),
        id_referencia: Number(row.id_referencia),
        intentos: Number(row.intentos),
        payload: parseJsonField(row.payload)
    }));
}

export async function contarPendientes(pool, maxIntentos) {
    const { rows } = await pool.query(
        `
        SELECT COUNT(*)::INT AS pendientes
        FROM operativa.pendientes_sync
        WHERE estado = 'PENDIENTE'
           OR (estado = 'ERROR' AND intentos < $1)
        `,
        [maxIntentos]
    );
    return rows[0]?.pendientes ?? 0;
}

export async function marcarSincronizado(client, id) {
    await client.query(
        `
        UPDATE operativa.pendientes_sync
           SET estado = 'SINCRONIZADO',
               ultimo_error = NULL,
               sincronizado_en = NOW()
         WHERE id = $1
        `,
        [id]
    );
}

export async function marcarConflicto(client, id, mensaje) {
    await client.query(
        `
        UPDATE operativa.pendientes_sync
           SET estado = 'CONFLICTO',
               intentos = intentos + 1,
               ultimo_error = $2
         WHERE id = $1
        `,
        [id, String(mensaje ?? 'Conflicto de reconciliacion').slice(0, 1000)]
    );
}

export async function marcarError(client, id, mensaje) {
    await client.query(
        `
        UPDATE operativa.pendientes_sync
           SET estado = 'ERROR',
               intentos = intentos + 1,
               ultimo_error = $2
         WHERE id = $1
        `,
        [id, String(mensaje ?? 'Error de sincronizacion').slice(0, 1000)]
    );
}

// Omite payload para que sea legible tambien por rol_auditor
export async function listarCola(pool, { estado, limit = 50 } = {}) {
    const whereClause = estado ? 'WHERE estado = $1' : '';
    const params = estado ? [estado, limit] : [limit];
    const limitParam = estado ? '$2' : '$1';
    const { rows } = await pool.query(
        `
        SELECT id, entidad, id_referencia, estado, intentos, ultimo_error, creado_en, sincronizado_en
        FROM operativa.pendientes_sync
        ${whereClause}
        ORDER BY id DESC
        LIMIT ${limitParam}
        `,
        params
    );
    return rows.map(mapOutboxItem);
}

// --- Aplicadores idempotentes MySQL -> PostgreSQL ---

export async function aplicarRegistroUsuario(pool, payload) {
    const { rows } = await pool.query(
        `
        SELECT p_estado_sync AS estado_sync, p_mensaje AS mensaje
        FROM operativa.sp_sync_usuario_desde_mysql($1, $2, $3, $4, $5, $6, $7, $8::TIMESTAMPTZ)
        `,
        [
            payload.id,
            payload.id_rol,
            payload.nombre_completo,
            payload.correo,
            payload.password_hash,
            payload.telefono ?? null,
            Boolean(payload.activo),
            payload.creado_en
        ]
    );
    return { estadoSync: rows[0].estado_sync, mensaje: rows[0].mensaje };
}

export async function aplicarCompraAsiento(pool, payload) {
    const { rows } = await pool.query(
        `
        SELECT p_estado_sync AS estado_sync, p_mensaje AS mensaje
        FROM operativa.sp_sync_reservacion_desde_mysql($1, $2, $3, $4, $5, $6, $7, $8, $9::TIMESTAMPTZ)
        `,
        [
            payload.folio,
            payload.id_usuario,
            payload.id_asiento,
            payload.id_metodo,
            payload.subtotal,
            payload.cargo_servicio,
            payload.total_pagar,
            payload.referencia ?? null,
            payload.creado_en
        ]
    );
    return { estadoSync: rows[0].estado_sync, mensaje: rows[0].mensaje };
}

export async function aplicarCancelacionReservacion(pool, payload) {
    const { rows } = await pool.query(
        `
        SELECT p_estado_sync AS estado_sync, p_mensaje AS mensaje
        FROM operativa.sp_sync_cancelacion_desde_mysql($1, $2, $3, $4, $5::TIMESTAMPTZ)
        `,
        [
            payload.folio,
            payload.id_asiento ?? null,
            payload.monto_reembolsado ?? null,
            payload.motivo ?? null,
            payload.fecha_cancelacion ?? null
        ]
    );
    return { estadoSync: rows[0].estado_sync, mensaje: rows[0].mensaje };
}

export async function aplicarCrearRecinto(pool, payload) {
    return withPgTx(pool, async (client) => {
        const byId = await client.query('SELECT nombre FROM operativa.recintos WHERE id = $1', [
            payload.id
        ]);
        if (byId.rows.length > 0) {
            return byId.rows[0].nombre === payload.nombre
                ? { estadoSync: 'YA_SINCRONIZADO', mensaje: `Recinto ${payload.id} ya existe.` }
                : { estadoSync: 'CONFLICTO', mensaje: `ID ${payload.id} ocupado por otro recinto.` };
        }

        const byName = await client.query('SELECT id FROM operativa.recintos WHERE nombre = $1', [
            payload.nombre
        ]);
        if (byName.rows.length > 0) {
            return {
                estadoSync: 'CONFLICTO',
                mensaje: `Nombre de recinto ya existe con ID ${byName.rows[0].id}.`
            };
        }

        await client.query(
            `
            INSERT INTO operativa.recintos (id, nombre, direccion, ciudad, capacidad_total)
            OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5)
            `,
            [payload.id, payload.nombre, payload.direccion, payload.ciudad, payload.capacidad_total]
        );
        await resyncSequence(client, 'operativa.recintos');
        return { estadoSync: 'SINCRONIZADO', mensaje: `Recinto ${payload.id} sincronizado.` };
    });
}

export async function aplicarActualizarRecinto(pool, payload) {
    const res = await pool.query(
        `
        UPDATE operativa.recintos
           SET nombre = $2, direccion = $3, ciudad = $4, capacidad_total = $5
         WHERE id = $1
        `,
        [payload.id, payload.nombre, payload.direccion, payload.ciudad, payload.capacidad_total]
    );
    if (res.rowCount === 0) {
        return { estadoSync: 'ERROR', mensaje: `Recinto ${payload.id} no encontrado en PG.` };
    }
    return { estadoSync: 'SINCRONIZADO', mensaje: `Recinto ${payload.id} actualizado.` };
}

export async function aplicarCrearEvento(pool, payload) {
    return withPgTx(pool, async (client) => {
        const byId = await client.query('SELECT id FROM operativa.eventos WHERE id = $1', [
            payload.id
        ]);
        if (byId.rows.length > 0) {
            return { estadoSync: 'YA_SINCRONIZADO', mensaje: `Evento ${payload.id} ya existe.` };
        }

        await client.query(
            `
            INSERT INTO operativa.eventos (id, id_recinto, titulo, descripcion, categoria, fecha_evento, hora_inicio, estado, imagen)
            OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            `,
            [
                payload.id,
                payload.id_recinto,
                payload.titulo,
                payload.descripcion ?? null,
                payload.categoria,
                payload.fecha_evento,
                payload.hora_inicio,
                payload.estado,
                payload.imagen ?? null
            ]
        );
        await resyncSequence(client, 'operativa.eventos');
        return { estadoSync: 'SINCRONIZADO', mensaje: `Evento ${payload.id} sincronizado.` };
    });
}

export async function aplicarActualizarEvento(pool, payload) {
    const res = await pool.query(
        `
        UPDATE operativa.eventos
           SET id_recinto = $2, titulo = $3, descripcion = $4, categoria = $5,
               fecha_evento = $6, hora_inicio = $7, estado = $8, imagen = $9
         WHERE id = $1
        `,
        [
            payload.id,
            payload.id_recinto,
            payload.titulo,
            payload.descripcion ?? null,
            payload.categoria,
            payload.fecha_evento,
            payload.hora_inicio,
            payload.estado,
            payload.imagen ?? null
        ]
    );
    if (res.rowCount === 0) {
        return { estadoSync: 'ERROR', mensaje: `Evento ${payload.id} no encontrado en PG.` };
    }
    return { estadoSync: 'SINCRONIZADO', mensaje: `Evento ${payload.id} actualizado.` };
}

export async function aplicarCrearZonaAsientos(pool, { zona, asientos }) {
    return withPgTx(pool, async (client) => {
        const existingZona = await client.query(
            'SELECT id_evento, nombre_zona FROM operativa.zonas WHERE id = $1',
            [zona.id]
        );
        if (existingZona.rows.length > 0) {
            const z = existingZona.rows[0];
            if (Number(z.id_evento) !== Number(zona.id_evento) || z.nombre_zona !== zona.nombre_zona) {
                return { estadoSync: 'CONFLICTO', mensaje: `Zona ID ${zona.id} difiere en PG.` };
            }
        } else {
            await client.query(
                `
                INSERT INTO operativa.zonas (id, id_evento, nombre_zona, precio_base, capacidad_zona)
                OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5)
                `,
                [zona.id, zona.id_evento, zona.nombre_zona, zona.precio_base, zona.capacidad_zona]
            );
            await resyncSequence(client, 'operativa.zonas');
        }

        for (const a of asientos) {
            await client.query(
                `
                INSERT INTO operativa.asientos (id, id_zona, fila, numero_asiento, estado)
                OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (id) DO NOTHING
                `,
                [a.id, a.id_zona, a.fila, a.numero_asiento, a.estado]
            );
        }
        await resyncSequence(client, 'operativa.asientos');

        return {
            estadoSync: existingZona.rows.length > 0 ? 'YA_SINCRONIZADO' : 'SINCRONIZADO',
            mensaje: `Zona ${zona.id} y ${asientos.length} asiento(s) sincronizados.`
        };
    });
}

export async function aplicarActualizarZona(pool, payload) {
    return withPgTx(pool, async (client) => {
        await client.query("SELECT set_config('app.usuario_app', $1, true)", [
            payload.usuario_app ?? ''
        ]);
        const res = await client.query(
            `
            UPDATE operativa.zonas
               SET nombre_zona = $2, precio_base = $3, capacidad_zona = $4
             WHERE id = $1
            `,
            [payload.id, payload.nombre_zona, payload.precio_base, payload.capacidad_zona]
        );
        if (res.rowCount === 0) {
            return { estadoSync: 'ERROR', mensaje: `Zona ${payload.id} no encontrada en PG.` };
        }
        return { estadoSync: 'SINCRONIZADO', mensaje: `Zona ${payload.id} actualizada.` };
    });
}

export async function aplicarCambiarEstadoAsiento(pool, payload) {
    const res = await pool.query(
        'UPDATE operativa.asientos SET estado = $2 WHERE id = $1',
        [payload.id, payload.estado]
    );
    if (res.rowCount === 0) {
        return { estadoSync: 'ERROR', mensaje: `Asiento ${payload.id} no encontrado en PG.` };
    }
    return {
        estadoSync: 'SINCRONIZADO',
        mensaje: `Asiento ${payload.id} actualizado a ${payload.estado}.`
    };
}

export async function aplicarActualizarEstadoUsuario(pool, payload) {
    const res = await pool.query(
        'UPDATE operativa.usuarios SET activo = $2 WHERE id = $1',
        [payload.id, Boolean(payload.activo)]
    );
    if (res.rowCount === 0) {
        return { estadoSync: 'ERROR', mensaje: `Usuario ${payload.id} no encontrado en PG.` };
    }
    return {
        estadoSync: 'SINCRONIZADO',
        mensaje: `Usuario ${payload.id} actualizado (activo=${Boolean(payload.activo)}).`
    };
}