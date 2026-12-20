import { env } from './env.js';
import { logger } from './logger.js';
import { summarizeDbError } from './dbErrors.js';
import {
    DB_ROLES,
    mysqlPools,
    pgPools,
    pingMysql,
    pingPostgres
} from './pools.js';

export const ENGINE_STATE = Object.freeze({
    NORMAL: 'NORMAL',
    FAILOVER: 'FAILOVER',
    RECUPERANDO: 'RECUPERANDO'
});

export const ACTIVE_ENGINE = Object.freeze({
    MYSQL: 'MYSQL',
    POSTGRES: 'POSTGRES'
});

const status = {
    state: ENGINE_STATE.NORMAL,
    activeEngine: ACTIVE_ENGINE.MYSQL,
    mysqlUp: null,
    postgresUp: null,
    pendingPgToMysql: 0,
    conflictsPgToMysql: 0,
    pendingMysqlToPg: 0,
    conflictsMysqlToPg: 0,
    lastMysqlCheckAt: null,
    lastPostgresCheckAt: null,
    lastTransitionAt: new Date().toISOString(),
    lastMysqlError: null,
    lastPostgresError: null
};

let monitorTimer = null;
let probing = false;

function transition(newState, newEngine, reason) {
    if (status.state === newState && status.activeEngine === newEngine) {
        return;
    }
    const previous = `${status.state}/${status.activeEngine}`;
    status.state = newState;
    status.activeEngine = newEngine;
    status.lastTransitionAt = new Date().toISOString();
    logger.warn(`Transicion failover: ${previous} -> ${newState}/${newEngine} (${reason})`);
}

async function readOutboxCountsPostgres() {
    const sql = `
        SELECT
            COUNT(*) FILTER (
                WHERE estado = 'PENDIENTE'
                   OR (estado = 'ERROR' AND intentos < $1)
            )::INT AS pendientes,
            COUNT(*) FILTER (
                WHERE estado = 'CONFLICTO'
                   OR (estado = 'ERROR' AND intentos >= $1)
            )::INT AS revision_manual
        FROM operativa.pendientes_sync;
    `;
    const { rows } = await pgPools[DB_ROLES.ADMIN].query(sql, [env.sync.maxIntentos]);
    return {
        pendientes: rows[0]?.pendientes ?? 0,
        revisionManual: rows[0]?.revision_manual ?? 0
    };
}

async function readOutboxCountsMysql() {
    const sql = `
        SELECT
            COALESCE(SUM(CASE
                WHEN estado = 'PENDIENTE' OR (estado = 'ERROR' AND intentos < ?) THEN 1
                ELSE 0
            END), 0) AS pendientes,
            COALESCE(SUM(CASE
                WHEN estado = 'CONFLICTO' OR (estado = 'ERROR' AND intentos >= ?) THEN 1
                ELSE 0
            END), 0) AS revision_manual
        FROM pendientes_sync_pg;
    `;
    const [rows] = await mysqlPools[DB_ROLES.ADMIN].query(sql, [
        env.sync.maxIntentos,
        env.sync.maxIntentos
    ]);
    return {
        pendientes: Number(rows[0]?.pendientes ?? 0),
        revisionManual: Number(rows[0]?.revision_manual ?? 0)
    };
}

export async function runHealthCheck() {
    if (probing) return getFailoverStatus();
    probing = true;

    try {
        const now = new Date().toISOString();
        const [mysqlProbe, pgProbe] = await Promise.all([
            pingMysql(),
            pingPostgres()
        ]);

        status.lastMysqlCheckAt = now;
        status.lastPostgresCheckAt = now;
        status.mysqlUp = mysqlProbe.ok;
        status.postgresUp = pgProbe.ok;
        status.lastMysqlError = mysqlProbe.ok ? null : summarizeDbError(mysqlProbe.error);
        status.lastPostgresError = pgProbe.ok ? null : summarizeDbError(pgProbe.error);

        if (pgProbe.ok) {
            try {
                const counts = await readOutboxCountsPostgres();
                status.pendingPgToMysql = counts.pendientes;
                status.conflictsPgToMysql = counts.revisionManual;
            } catch (err) {
                status.postgresUp = false;
                status.lastPostgresError = summarizeDbError(err);
            }
        }

        if (mysqlProbe.ok) {
            try {
                const counts = await readOutboxCountsMysql();
                status.pendingMysqlToPg = counts.pendientes;
                status.conflictsMysqlToPg = counts.revisionManual;
            } catch (err) {
                status.mysqlUp = false;
                status.lastMysqlError = summarizeDbError(err);
            }
        }

        // Maquina de estados deterministica
        if (!status.mysqlUp) {
            transition(
                ENGINE_STATE.FAILOVER,
                ACTIVE_ENGINE.POSTGRES,
                status.postgresUp
                    ? 'MySQL no responde; conmutando trafico a PostgreSQL'
                    : 'CRITICO: MySQL y PostgreSQL no responden'
            );
            return getFailoverStatus();
        }

        // MySQL responde
        if (status.state === ENGINE_STATE.NORMAL) {
            return getFailoverStatus();
        }

        if (!status.postgresUp) {
            // No volver a NORMAL sin confirmar que la cola de failover en PG esta en 0
            transition(
                ENGINE_STATE.RECUPERANDO,
                ACTIVE_ENGINE.MYSQL,
                'MySQL volvio, pero PG no responde para verificar cola pendiente'
            );
            return getFailoverStatus();
        }

        if (status.pendingPgToMysql > 0) {
            transition(
                ENGINE_STATE.RECUPERANDO,
                ACTIVE_ENGINE.POSTGRES,
                `Esperando drenar ${status.pendingPgToMysql} registro(s) pendientes en PG`
            );
            return getFailoverStatus();
        }

        transition(
            ENGINE_STATE.NORMAL,
            ACTIVE_ENGINE.MYSQL,
            'MySQL operativo y cola de failover vacia'
        );
    } finally {
        probing = false;
    }

    return getFailoverStatus();
}

export function reportMysqlDown(err) {
    status.mysqlUp = false;
    status.lastMysqlError = summarizeDbError(err);
    status.lastMysqlCheckAt = new Date().toISOString();
    transition(
        ENGINE_STATE.FAILOVER,
        ACTIVE_ENGINE.POSTGRES,
        `Fallo detectado en peticion MySQL: ${status.lastMysqlError}`
    );
}

export function reportPostgresDown(err) {
    status.postgresUp = false;
    status.lastPostgresError = summarizeDbError(err);
    status.lastPostgresCheckAt = new Date().toISOString();
    logger.warn(`Fallo detectado en peticion PostgreSQL: ${status.lastPostgresError}`);
}

export function getFailoverStatus() {
    return Object.freeze({ ...status });
}

export function isFailoverActive() {
    return status.state === ENGINE_STATE.FAILOVER;
}

export function isRecovering() {
    return status.state === ENGINE_STATE.RECUPERANDO;
}

export function startFailoverMonitor() {
    if (monitorTimer) return;
    monitorTimer = setInterval(() => {
        runHealthCheck().catch((err) => {
            logger.error('Error inesperado en monitor de failover', err);
        });
    }, env.failover.healthIntervalMs);
    monitorTimer.unref?.();
}

export function stopFailoverMonitor() {
    if (monitorTimer) {
        clearInterval(monitorTimer);
        monitorTimer = null;
    }
}