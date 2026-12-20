import { parseJsonField, toMysqlDatetime } from '../../utils/dates.js';
import { mapOutboxItem } from '../../mappers/index.js';

const SYNC_LOCK_NAME = 'boletaje_sync_mysql_to_pg';

export async function ejecutarConCandado(pool, handler) {
    const conn = await pool.getConnection();
    let locked = false;
    try {
        const [[lockRow]] = await conn.query('SELECT GET_LOCK(?, 0) AS locked', [SYNC_LOCK_NAME]);
        locked = Number(lockRow?.locked) === 1;
        if (!locked) {
            return { acquired: false, result: null };
        }
        const result = await handler(conn);
        return { acquired: true, result };
    } finally {
        if (locked) {
            try {
                await conn.query('SELECT RELEASE_LOCK(?)', [SYNC_LOCK_NAME]);
            } catch {
                // Socket cerrado; MySQL libera el lock automaticamente
            }
        }
        conn.release();
    }
}

export async function obtenerPendientes(conn, { maxIntentos, limit }) {
    const [rows] = await conn.query(
        `
        SELECT id, entidad, id_referencia, payload, estado, intentos, ultimo_error, creado_en, sincronizado_en
        FROM pendientes_sync_pg
        WHERE estado = 'PENDIENTE'
           OR (estado = 'ERROR' AND intentos < ?)
        ORDER BY id ASC
        LIMIT ?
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

export async function marcarSincronizado(conn, id) {
    await conn.query(
        `
        UPDATE pendientes_sync_pg
           SET estado = 'SINCRONIZADO',
               ultimo_error = NULL,
               sincronizado_en = UTC_TIMESTAMP()
         WHERE id = ?
        `,
        [id]
    );
}

export async function marcarConflicto(conn, id, mensaje) {
    await conn.query(
        `
        UPDATE pendientes_sync_pg
           SET estado = 'CONFLICTO',
               intentos = intentos + 1,
               ultimo_error = ?
         WHERE id = ?
        `,
        [String(mensaje ?? 'Conflicto de reconciliacion').slice(0, 1000), id]
    );
}

export async function marcarError(conn, id, mensaje) {
    await conn.query(
        `
        UPDATE pendientes_sync_pg
           SET estado = 'ERROR',
               intentos = intentos + 1,
               ultimo_error = ?
         WHERE id = ?
        `,
        [String(mensaje ?? 'Error de sincronizacion').slice(0, 1000), id]
    );
}

// Omite payload para que sea legible tambien por rol_auditor
export async function listarCola(pool, { estado, limit = 50 } = {}) {
    const whereClause = estado ? 'WHERE estado = ?' : '';
    const params = estado ? [estado, limit] : [limit];
    const [rows] = await pool.query(
        `
        SELECT id, entidad, id_referencia, estado, intentos, ultimo_error, creado_en, sincronizado_en
        FROM pendientes_sync_pg
        ${whereClause}
        ORDER BY id DESC
        LIMIT ?
        `,
        params
    );
    return rows.map(mapOutboxItem);
}

export async function aplicarCompraFailover(pool, payload) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            `CALL sp_sync_reservacion_failover(
                ?, ?, ?, ?, ?, ?, ?, ?, ?,
                @p_estado_sync, @p_mensaje
            )`,
            [
                payload.folio,
                payload.id_usuario,
                payload.id_asiento,
                payload.id_metodo,
                payload.subtotal,
                payload.cargo_servicio,
                payload.total_pagar,
                payload.referencia ?? null,
                toMysqlDatetime(payload.creado_en)
            ]
        );
        const [[out]] = await conn.query(
            'SELECT @p_estado_sync AS estado_sync, @p_mensaje AS mensaje'
        );
        return { estadoSync: out.estado_sync, mensaje: out.mensaje };
    } finally {
        conn.release();
    }
}

export async function aplicarCancelacionFailover(pool, payload) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            `CALL sp_sync_cancelacion_failover(
                ?, ?, ?, ?, ?,
                @p_estado_sync, @p_mensaje
            )`,
            [
                payload.folio,
                payload.id_asiento ?? null,
                payload.monto_reembolsado ?? null,
                payload.motivo ?? null,
                toMysqlDatetime(payload.fecha_cancelacion)
            ]
        );
        const [[out]] = await conn.query(
            'SELECT @p_estado_sync AS estado_sync, @p_mensaje AS mensaje'
        );
        return { estadoSync: out.estado_sync, mensaje: out.mensaje };
    } finally {
        conn.release();
    }
}