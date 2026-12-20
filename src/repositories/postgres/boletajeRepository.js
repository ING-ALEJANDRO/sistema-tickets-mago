import { toIsoUtc } from '../../utils/dates.js';
import {
    mapCancelacionOut,
    mapCompraIndividualOut,
    mapCotizacion,
    mapReservacionCliente
} from '../../mappers/index.js';

export async function cotizarCompra(pool, { idZona, idMetodo }) {
    const { rows } = await pool.query(
        `
        SELECT
            z.id AS id_zona,
            z.nombre_zona,
            z.precio_base,
            mp.id AS id_metodo,
            mp.nombre_metodo,
            mp.comision_porcentaje,
            operativa.fn_calcular_comision(z.precio_base, mp.comision_porcentaje) AS comision,
            operativa.fn_calcular_iva(
                z.precio_base,
                operativa.fn_calcular_comision(z.precio_base, mp.comision_porcentaje)
            ) AS iva,
            operativa.fn_calcular_cargo_servicio(z.precio_base, mp.comision_porcentaje) AS cargo_servicio
        FROM operativa.zonas z
        JOIN operativa.metodos_pago mp ON mp.id = $1
        WHERE z.id = $2
        LIMIT 1
        `,
        [idMetodo, idZona]
    );
    return rows.length > 0 ? mapCotizacion(rows[0]) : null;
}

export async function listarMisReservaciones(pool, idUsuario) {
    const { rows } = await pool.query(
        'SELECT * FROM operativa.sp_mis_reservaciones($1)',
        [idUsuario]
    );
    return rows.map(mapReservacionCliente);
}

export async function comprarAsiento(pool, { idUsuario, idAsiento, idMetodo, esFailover = false }) {
    const { rows } = await pool.query(
        `
        SELECT
            p_exito AS exito,
            p_mensaje AS mensaje,
            p_folio AS folio,
            p_id_reservacion AS id_reservacion,
            p_subtotal AS subtotal,
            p_cargo_servicio AS cargo_servicio,
            p_total_pagar AS total_pagar,
            p_creado_en AS creado_en
        FROM operativa.sp_comprar_asiento($1, $2, $3, $4)
        `,
        [idUsuario, idAsiento, idMetodo, esFailover]
    );
    return mapCompraIndividualOut(rows[0]);
}

export async function comprarAsientosLote(
    pool,
    { idUsuario, idsAsientos, idMetodo, esFailover = false }
) {
    const { rows } = await pool.query(
        `
        SELECT
            p_exito AS exito,
            p_mensaje AS mensaje,
            p_resultados AS resultados
        FROM operativa.sp_comprar_asientos_lote($1, $2::INT[], $3, $4)
        `,
        [idUsuario, idsAsientos, idMetodo, esFailover]
    );
    const out = rows[0];
    const parsed = Array.isArray(out.resultados) ? out.resultados : [];
    return {
        exito: out.exito === true,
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
}

export async function cancelarReservacion(pool, { folio, motivo, esFailover = false }) {
    const { rows } = await pool.query(
        `
        SELECT
            p_exito AS exito,
            p_mensaje AS mensaje,
            p_monto_reembolsado AS monto_reembolsado,
            p_fecha_cancelacion AS fecha_cancelacion
        FROM operativa.sp_cancelar_reservacion($1, $2, $3)
        `,
        [folio, motivo, esFailover]
    );
    return mapCancelacionOut(rows[0]);
}