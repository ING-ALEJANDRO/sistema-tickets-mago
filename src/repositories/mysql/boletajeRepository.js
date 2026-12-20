import { parseJsonField, toIsoUtc } from '../../utils/dates.js';
import {
    mapCancelacionOut,
    mapCompraIndividualOut,
    mapCotizacion,
    mapReservacionCliente
} from '../../mappers/index.js';

export async function cotizarCompra(pool, { idZona, idMetodo }) {
    const [rows] = await pool.query(
        `
        SELECT
            z.id AS id_zona,
            z.nombre_zona,
            z.precio_base,
            mp.id AS id_metodo,
            mp.nombre_metodo,
            mp.comision_porcentaje,
            fn_calcular_comision(z.precio_base, mp.comision_porcentaje) AS comision,
            fn_calcular_iva(
                z.precio_base,
                fn_calcular_comision(z.precio_base, mp.comision_porcentaje)
            ) AS iva,
            fn_calcular_cargo_servicio(z.precio_base, mp.comision_porcentaje) AS cargo_servicio
        FROM zonas z
        JOIN metodos_pago mp ON mp.id = ?
        WHERE z.id = ?
        LIMIT 1
        `,
        [idMetodo, idZona]
    );
    return rows.length > 0 ? mapCotizacion(rows[0]) : null;
}

export async function listarMisReservaciones(pool, idUsuario) {
    const [resultSets] = await pool.query('CALL sp_mis_reservaciones(?)', [idUsuario]);
    const rows = resultSets?.[0] ?? [];
    return rows.map(mapReservacionCliente);
}

export async function comprarAsiento(pool, { idUsuario, idAsiento, idMetodo }) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            `CALL sp_comprar_asiento(
                ?, ?, ?,
                @p_exito, @p_mensaje, @p_folio, @p_id_reservacion,
                @p_subtotal, @p_cargo_servicio, @p_total_pagar, @p_creado_en
            )`,
            [idUsuario, idAsiento, idMetodo]
        );
        const [[out]] = await conn.query(`
            SELECT
                @p_exito AS exito,
                @p_mensaje AS mensaje,
                @p_folio AS folio,
                @p_id_reservacion AS id_reservacion,
                @p_subtotal AS subtotal,
                @p_cargo_servicio AS cargo_servicio,
                @p_total_pagar AS total_pagar,
                @p_creado_en AS creado_en
        `);
        return mapCompraIndividualOut(out);
    } finally {
        conn.release();
    }
}

export async function comprarAsientosLote(pool, { idUsuario, idsAsientos, idMetodo }) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            'CALL sp_comprar_asientos_lote(?, ?, ?, @p_exito, @p_mensaje, @p_resultados)',
            [idUsuario, JSON.stringify(idsAsientos), idMetodo]
        );
        const [[out]] = await conn.query(
            'SELECT @p_exito AS exito, @p_mensaje AS mensaje, @p_resultados AS resultados'
        );
        const parsed = parseJsonField(out.resultados) ?? [];
        return {
            exito: out.exito === 1 || out.exito === true,
            mensaje: out.mensaje,
            resultados: parsed.map((item) => ({
                idReservacion: Number(item.id_reservacion),
                folio: item.folio,
                idAsiento: Number(item.id_asiento),
                subtotal: Number(item.subtotal),
                cargoServicio: Number(item.cargo_servicio),
                totalPagar: Number(item.total_pagar),
                creadoEn: toIsoUtc(item.creado_en)
            }))
        };
    } finally {
        conn.release();
    }
}

export async function cancelarReservacion(pool, { folio, motivo }) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            `CALL sp_cancelar_reservacion(
                ?, ?,
                @p_exito, @p_mensaje, @p_monto_reembolsado, @p_fecha_cancelacion
            )`,
            [folio, motivo]
        );
        const [[out]] = await conn.query(`
            SELECT
                @p_exito AS exito,
                @p_mensaje AS mensaje,
                @p_monto_reembolsado AS monto_reembolsado,
                @p_fecha_cancelacion AS fecha_cancelacion
        `);
        return mapCancelacionOut(out);
    } finally {
        conn.release();
    }
}