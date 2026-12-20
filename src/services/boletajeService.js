import { DB_ROLES } from '../config/pools.js';
import { AppError } from '../utils/AppError.js';
import * as mysqlBoletaje from '../repositories/mysql/boletajeRepository.js';
import * as pgBoletaje from '../repositories/postgres/boletajeRepository.js';
import {
    runBoletajeWriteWithFailover,
    runReadWithFallback
} from './dbRouter.js';

export async function cotizarCompra({ idZona, idMetodo }) {
    const result = await runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlBoletaje.cotizarCompra(pool, { idZona, idMetodo }),
        pgFn: (pool) => pgBoletaje.cotizarCompra(pool, { idZona, idMetodo })
    });

    if (!result.data) {
        throw AppError.notFound('Zona o metodo de pago no encontrado.');
    }
    return result;
}

export async function listarMisReservaciones(idUsuario) {
    return runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlBoletaje.listarMisReservaciones(pool, idUsuario),
        pgFn: (pool) => pgBoletaje.listarMisReservaciones(pool, idUsuario)
    });
}

export async function comprarAsiento({ idUsuario, idAsiento, idMetodo }) {
    const { data, engine } = await runBoletajeWriteWithFailover({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlBoletaje.comprarAsiento(pool, { idUsuario, idAsiento, idMetodo }),
        pgFn: (pool) =>
            pgBoletaje.comprarAsiento(pool, {
                idUsuario,
                idAsiento,
                idMetodo,
                esFailover: true
            })
    });

    if (!data.exito) {
        throw AppError.conflict(data.mensaje);
    }

    return { data, engine };
}

export async function comprarAsientosLote({ idUsuario, idsAsientos, idMetodo }) {
    const { data, engine } = await runBoletajeWriteWithFailover({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) =>
            mysqlBoletaje.comprarAsientosLote(pool, { idUsuario, idsAsientos, idMetodo }),
        pgFn: (pool) =>
            pgBoletaje.comprarAsientosLote(pool, {
                idUsuario,
                idsAsientos,
                idMetodo,
                esFailover: true
            })
    });

    if (!data.exito) {
        throw AppError.conflict(data.mensaje);
    }

    return { data, engine };
}

export async function cancelarReservacion({ folio, motivo }) {
    const { data, engine } = await runBoletajeWriteWithFailover({
        role: DB_ROLES.ADMIN,
        mysqlFn: (pool) => mysqlBoletaje.cancelarReservacion(pool, { folio, motivo }),
        pgFn: (pool) =>
            pgBoletaje.cancelarReservacion(pool, {
                folio,
                motivo,
                esFailover: true
            })
    });

    if (!data.exito) {
        throw AppError.conflict(data.mensaje);
    }

    return { data, engine };
}