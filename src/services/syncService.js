import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';
import {
    isMysqlConnectionError,
    isPostgresConnectionError
} from '../config/dbErrors.js';
import {
    reportMysqlDown,
    reportPostgresDown,
    runHealthCheck
} from '../config/failoverManager.js';
import { DB_ROLES, getMysqlPool, getPgPool } from '../config/pools.js';
import * as mysqlOutbox from '../repositories/mysql/outboxRepository.js';
import * as pgOutbox from '../repositories/postgres/outboxRepository.js';
import { runReadWithFallback } from './dbRouter.js';

function isSyncOk(estadoSync) {
    return estadoSync === 'SINCRONIZADO' || estadoSync === 'YA_SINCRONIZADO';
}

function emptyStats() {
    return {
        acquired: false,
        processed: 0,
        synced: 0,
        conflicts: 0,
        errors: 0,
        aborted: false
    };
}

async function applyPgToMysqlItem(mysqlPool, item) {
    if (!item.payload || typeof item.payload !== 'object') {
        return { estadoSync: 'CONFLICTO', mensaje: 'Payload vacio o invalido en pendientes_sync.' };
    }

    switch (item.entidad) {
        case 'COMPRA_ASIENTO':
            return mysqlOutbox.aplicarCompraFailover(mysqlPool, item.payload);
        case 'CANCELACION_RESERVACION':
            return mysqlOutbox.aplicarCancelacionFailover(mysqlPool, item.payload);
        default:
            return {
                estadoSync: 'CONFLICTO',
                mensaje: `Entidad no soportada en reconciliacion PG -> MySQL: ${item.entidad}`
            };
    }
}

async function applyMysqlToPgItem(pgPool, item) {
    if (!item.payload || typeof item.payload !== 'object') {
        return { estadoSync: 'CONFLICTO', mensaje: 'Payload vacio o invalido en pendientes_sync_pg.' };
    }

    switch (item.entidad) {
        case 'REGISTRO_USUARIO':
            return pgOutbox.aplicarRegistroUsuario(pgPool, item.payload);
        case 'COMPRA_ASIENTO':
            return pgOutbox.aplicarCompraAsiento(pgPool, item.payload);
        case 'CANCELACION_RESERVACION':
            return pgOutbox.aplicarCancelacionReservacion(pgPool, item.payload);
        case 'CREAR_RECINTO':
            return pgOutbox.aplicarCrearRecinto(pgPool, item.payload);
        case 'ACTUALIZAR_RECINTO':
            return pgOutbox.aplicarActualizarRecinto(pgPool, item.payload);
        case 'CREAR_EVENTO':
            return pgOutbox.aplicarCrearEvento(pgPool, item.payload);
        case 'ACTUALIZAR_EVENTO':
            return pgOutbox.aplicarActualizarEvento(pgPool, item.payload);
        case 'CREAR_ZONA_ASIENTOS':
            return pgOutbox.aplicarCrearZonaAsientos(pgPool, item.payload);
        case 'ACTUALIZAR_ZONA':
            return pgOutbox.aplicarActualizarZona(pgPool, item.payload);
        case 'CAMBIAR_ESTADO_ASIENTO':
            return pgOutbox.aplicarCambiarEstadoAsiento(pgPool, item.payload);
        case 'ACTUALIZAR_ESTADO_USUARIO':
            return pgOutbox.aplicarActualizarEstadoUsuario(pgPool, item.payload);
        default:
            return {
                estadoSync: 'CONFLICTO',
                mensaje: `Entidad no soportada en replicacion MySQL -> PG: ${item.entidad}`
            };
    }
}

export async function sincronizarPostgresAMysql() {
    const pgPool = getPgPool(DB_ROLES.ADMIN);
    const mysqlPool = getMysqlPool(DB_ROLES.ADMIN);
    const stats = emptyStats();

    try {
        const lockRun = await pgOutbox.ejecutarConCandado(pgPool, async (client) => {
            stats.acquired = true;
            const items = await pgOutbox.obtenerPendientes(client, {
                maxIntentos: env.sync.maxIntentos,
                limit: env.sync.batchSize
            });

            for (const item of items) {
                stats.processed += 1;
                try {
                    const out = await applyPgToMysqlItem(mysqlPool, item);
                    if (isSyncOk(out.estadoSync)) {
                        await pgOutbox.marcarSincronizado(client, item.id);
                        stats.synced += 1;
                    } else if (out.estadoSync === 'CONFLICTO') {
                        await pgOutbox.marcarConflicto(client, item.id, out.mensaje);
                        stats.conflicts += 1;
                        logger.warn(`Conflicto sync PG->MySQL #${item.id} (${item.entidad}): ${out.mensaje}`);
                    } else {
                        await pgOutbox.marcarError(client, item.id, out.mensaje);
                        stats.errors += 1;
                    }
                } catch (err) {
                    if (isMysqlConnectionError(err)) {
                        reportMysqlDown(err);
                        stats.aborted = true;
                        break;
                    }
                    if (isPostgresConnectionError(err)) {
                        reportPostgresDown(err);
                        stats.aborted = true;
                        break;
                    }
                    await pgOutbox.marcarError(client, item.id, err.message);
                    stats.errors += 1;
                }
            }
        });

        if (!lockRun.acquired) {
            stats.acquired = false;
        }
    } catch (err) {
        if (isPostgresConnectionError(err)) {
            reportPostgresDown(err);
        } else {
            logger.error('Error en sincronizarPostgresAMysql', err);
        }
        stats.aborted = true;
    }

    return stats;
}

export async function sincronizarMysqlAPostgres() {
    const mysqlPool = getMysqlPool(DB_ROLES.ADMIN);
    const pgPool = getPgPool(DB_ROLES.ADMIN);
    const stats = emptyStats();

    try {
        const lockRun = await mysqlOutbox.ejecutarConCandado(mysqlPool, async (conn) => {
            stats.acquired = true;
            const items = await mysqlOutbox.obtenerPendientes(conn, {
                maxIntentos: env.sync.maxIntentos,
                limit: env.sync.batchSize
            });

            for (const item of items) {
                stats.processed += 1;
                try {
                    const out = await applyMysqlToPgItem(pgPool, item);
                    if (isSyncOk(out.estadoSync)) {
                        await mysqlOutbox.marcarSincronizado(conn, item.id);
                        stats.synced += 1;
                    } else if (out.estadoSync === 'CONFLICTO') {
                        await mysqlOutbox.marcarConflicto(conn, item.id, out.mensaje);
                        stats.conflicts += 1;
                        logger.warn(`Conflicto sync MySQL->PG #${item.id} (${item.entidad}): ${out.mensaje}`);
                    } else {
                        await mysqlOutbox.marcarError(conn, item.id, out.mensaje);
                        stats.errors += 1;
                    }
                } catch (err) {
                    if (isPostgresConnectionError(err)) {
                        reportPostgresDown(err);
                        stats.aborted = true;
                        break;
                    }
                    if (isMysqlConnectionError(err)) {
                        reportMysqlDown(err);
                        stats.aborted = true;
                        break;
                    }
                    await mysqlOutbox.marcarError(conn, item.id, err.message);
                    stats.errors += 1;
                }
            }
        });

        if (!lockRun.acquired) {
            stats.acquired = false;
        }
    } catch (err) {
        if (isMysqlConnectionError(err)) {
            reportMysqlDown(err);
        } else {
            logger.error('Error en sincronizarMysqlAPostgres', err);
        }
        stats.aborted = true;
    }

    return stats;
}

export async function ejecutarCicloSincronizacion() {
    const healthBefore = await runHealthCheck();

    if (!healthBefore.mysqlUp || !healthBefore.postgresUp) {
        return {
            status: healthBefore,
            pgToMysql: emptyStats(),
            mysqlToPg: emptyStats()
        };
    }

    const pgToMysql = await sincronizarPostgresAMysql();

    let pendingPgAfter = 0;
    if (pgToMysql.processed > 0 || healthBefore.pendingPgToMysql > 0) {
        try {
            pendingPgAfter = await pgOutbox.contarPendientes(
                getPgPool(DB_ROLES.ADMIN),
                env.sync.maxIntentos
            );
        } catch (err) {
            if (isPostgresConnectionError(err)) {
                reportPostgresDown(err);
            }
            pendingPgAfter = 1;
        }
    }

    const mysqlToPg =
        !pgToMysql.aborted && pendingPgAfter === 0
            ? await sincronizarMysqlAPostgres()
            : emptyStats();

    const huboActividadOError =
        pgToMysql.processed > 0 ||
        pgToMysql.aborted ||
        mysqlToPg.processed > 0 ||
        mysqlToPg.aborted;

    const statusAfter = huboActividadOError
        ? await runHealthCheck()
        : healthBefore;

    return {
        status: statusAfter,
        pgToMysql,
        mysqlToPg
    };
}

export async function listarColaSync({ origen = 'mysql', estado, limit = 50 } = {}, role = DB_ROLES.ADMIN) {
    const dbRole = role === DB_ROLES.AUDITOR ? DB_ROLES.AUDITOR : DB_ROLES.ADMIN;

    if (origen === 'postgres') {
        try {
            const data = await pgOutbox.listarCola(getPgPool(dbRole), { estado, limit });
            return { data, engine: 'POSTGRES' };
        } catch (err) {
            if (isPostgresConnectionError(err)) {
                reportPostgresDown(err);
                throw AppError.serviceUnavailable(
                    'La base de datos de respaldo (PostgreSQL) no esta disponible.',
                    'POSTGRES_UNAVAILABLE'
                );
            }
            throw err;
        }
    }

    try {
        const data = await mysqlOutbox.listarCola(getMysqlPool(dbRole), { estado, limit });
        return { data, engine: 'MYSQL' };
    } catch (err) {
        if (isMysqlConnectionError(err)) {
            reportMysqlDown(err);
            throw AppError.serviceUnavailable(
                'La base de datos principal (MySQL) no esta disponible para consultar su cola.',
                'MYSQL_UNAVAILABLE'
            );
        }
        throw err;
    }
}