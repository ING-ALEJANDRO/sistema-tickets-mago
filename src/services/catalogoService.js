import { DB_ROLES } from '../config/pools.js';
import { AppError } from '../utils/AppError.js';
import * as mysqlCatalogo from '../repositories/mysql/catalogoRepository.js';
import * as pgCatalogo from '../repositories/postgres/catalogoRepository.js';
import { runMysqlOnlyWrite, runReadWithFallback } from './dbRouter.js';

export async function listarMetodosPago() {
    return runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlCatalogo.listarMetodosPago(pool),
        pgFn: (pool) => pgCatalogo.listarMetodosPago(pool)
    });
}

export async function listarRecintos() {
    return runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlCatalogo.listarRecintos(pool),
        pgFn: (pool) => pgCatalogo.listarRecintos(pool)
    });
}

export async function listarEventos({ soloActivos = true, role = DB_ROLES.CLIENTE } = {}) {
    const effectiveRole = soloActivos ? DB_ROLES.CLIENTE : role;
    return runReadWithFallback({
        role: effectiveRole,
        mysqlFn: (pool) => mysqlCatalogo.listarEventos(pool, { soloActivos }),
        pgFn: (pool) => pgCatalogo.listarEventos(pool, { soloActivos })
    });
}

export async function obtenerEventoDetalle(idEvento, role = DB_ROLES.CLIENTE) {
    const result = await runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlCatalogo.obtenerEventoDetalle(pool, idEvento),
        pgFn: (pool) => pgCatalogo.obtenerEventoDetalle(pool, idEvento)
    });

    if (!result.data) {
        throw AppError.notFound(`No existe el evento con ID ${idEvento}.`);
    }
    return result;
}

export async function crearRecinto(data) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la creacion de recintos',
        mysqlFn: (pool) => mysqlCatalogo.crearRecinto(pool, data)
    });
}

export async function actualizarRecinto(id, data) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la actualizacion de recintos',
        mysqlFn: (pool) => mysqlCatalogo.actualizarRecinto(pool, id, data)
    });
}

export async function crearEvento(data) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la creacion de eventos',
        mysqlFn: (pool) => mysqlCatalogo.crearEvento(pool, data)
    });
}

export async function actualizarEvento(id, data) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la actualizacion de eventos',
        mysqlFn: (pool) => mysqlCatalogo.actualizarEvento(pool, id, data)
    });
}

export async function crearZonaConAsientos(data) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la creacion de zonas y asientos',
        mysqlFn: (pool) => mysqlCatalogo.crearZonaConAsientos(pool, data)
    });
}

export async function actualizarZona(id, data, usuarioApp) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la actualizacion de zonas',
        mysqlFn: (pool) => mysqlCatalogo.actualizarZona(pool, id, data, usuarioApp)
    });
}

export async function cambiarEstadoAsiento(idAsiento, nuevoEstado) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'el cambio de estado de asiento',
        mysqlFn: (pool) => mysqlCatalogo.cambiarEstadoAsiento(pool, idAsiento, nuevoEstado)
    });
}

export async function listarReporteReservaciones(filtros = {}, role = DB_ROLES.ADMIN) {
    return runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlCatalogo.listarReporteReservaciones(pool, filtros),
        pgFn: (pool) => pgCatalogo.listarReporteReservaciones(pool, filtros)
    });
}

export async function obtenerResumenEventosOcupacion(role = DB_ROLES.ADMIN) {
    return runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlCatalogo.obtenerResumenEventosOcupacion(pool),
        pgFn: (pool) => pgCatalogo.obtenerResumenEventosOcupacion(pool)
    });
}

export async function obtenerResumenMetodosPago(role = DB_ROLES.ADMIN) {
    return runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlCatalogo.obtenerResumenMetodosPago(pool),
        pgFn: (pool) => pgCatalogo.obtenerResumenMetodosPago(pool)
    });
}

export async function listarHistorialPrecios(filtros = {}, role = DB_ROLES.ADMIN) {
    return runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlCatalogo.listarHistorialPrecios(pool, filtros),
        pgFn: (pool) => pgCatalogo.listarHistorialPrecios(pool, filtros)
    });
}