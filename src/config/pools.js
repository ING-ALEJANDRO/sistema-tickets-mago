import mysql from 'mysql2/promise';
import pg from 'pg';
import { env } from './env.js';
import { logger } from './logger.js';

const { Pool: PgPool } = pg;
pg.types.setTypeParser(1082, (value) => value);
export const DB_ROLES = Object.freeze({
    ADMIN: 'ADMIN',
    CLIENTE: 'CLIENTE',
    AUDITOR: 'AUDITOR'
});

function createMysqlRolePool(roleName) {
    const creds = env.mysql.roles[roleName];
    const pool = mysql.createPool({
        host: env.mysql.host,
        port: env.mysql.port,
        database: env.mysql.database,
        user: creds.user,
        password: creds.password,
        waitForConnections: true,
        connectionLimit: creds.connectionLimit,
        queueLimit: 0,
        connectTimeout: env.mysql.connectTimeout,
        charset: 'utf8mb4',
        timezone: 'Z',
        multipleStatements: false,
        ssl: env.mysql.ssl,
        allowPublicKeyRetrieval: env.mysql.ssl ? false : env.mysql.allowPublicKeyRetrieval,
        dateStrings: ['DATE'],
    });

    // El evento 'connection' entrega el socket crudo; mysql2 encola FIFO
    pool.on('connection', (connection) => {
        connection.query("SET time_zone = '+00:00'");
    });

    return pool;
}

function createPgRolePool(roleName) {
    const creds = env.postgres.roles[roleName];
    const pool = new PgPool({
        host: env.postgres.host,
        port: env.postgres.port,
        database: env.postgres.database,
        user: creds.user,
        password: creds.password,
        max: creds.max,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: env.postgres.connectionTimeoutMillis,
        query_timeout: env.postgres.queryTimeout,
        options: '-c timezone=UTC',
        ssl: env.postgres.ssl
    });

    // Evita caidas del proceso si un socket ocioso se pierde al reiniciar PG
    pool.on('error', (err) => {
        logger.warn(`Socket ocioso perdido en pool PG (${roleName})`, err);
    });

    return pool;
}

export const mysqlPools = Object.freeze({
    [DB_ROLES.ADMIN]: createMysqlRolePool(DB_ROLES.ADMIN),
    [DB_ROLES.CLIENTE]: createMysqlRolePool(DB_ROLES.CLIENTE),
    [DB_ROLES.AUDITOR]: createMysqlRolePool(DB_ROLES.AUDITOR)
});

export const pgPools = Object.freeze({
    [DB_ROLES.ADMIN]: createPgRolePool(DB_ROLES.ADMIN),
    [DB_ROLES.CLIENTE]: createPgRolePool(DB_ROLES.CLIENTE),
    [DB_ROLES.AUDITOR]: createPgRolePool(DB_ROLES.AUDITOR)
});

export function getMysqlPool(role) {
    const pool = mysqlPools[role];
    if (!pool) {
        throw new Error(`Rol de pool MySQL no valido: ${role}`);
    }
    return pool;
}

export function getPgPool(role) {
    const pool = pgPools[role];
    if (!pool) {
        throw new Error(`Rol de pool PostgreSQL no valido: ${role}`);
    }
    return pool;
}

export async function pingMysql(timeoutMs = env.failover.probeTimeoutMs) {
    let conn = null;
    try {
        conn = await mysqlPools[DB_ROLES.ADMIN].getConnection();
        await conn.query({ sql: 'SELECT 1 AS ok', timeout: timeoutMs });
        return { ok: true, error: null };
    } catch (err) {
        if (conn) {
            try {
                conn.destroy();
                conn = null;
            } catch {
                // Socket ya cerrado
            }
        }
        return { ok: false, error: err };
    } finally {
        if (conn) conn.release();
    }
}

export async function pingPostgres(timeoutMs = env.failover.probeTimeoutMs) {
    let client = null;
    let timer = null;
    try {
        let timedOut = false;
        const connectPromise = pgPools[DB_ROLES.ADMIN].connect().then((c) => {
    if (timedOut) {
        c.release();
        return null;
    }
    return c;
});
        client = await Promise.race([
            connectPromise,
            new Promise((_, reject) => {
               timer = setTimeout(() => {
    timedOut = true;
    const err = new Error('Timeout al verificar PostgreSQL');
    err.code = 'ETIMEDOUT';
    reject(err);
}, timeoutMs);
            })
        ]);
        await client.query({ text: 'SELECT 1 AS ok', queryMode: 'simple' });
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err };
    } finally {
        if (timer) clearTimeout(timer);
        if (client) client.release();
    }
}

export async function closeAllPools() {
    const tasks = [
        ...Object.values(mysqlPools).map((p) => p.end().catch(() => {})),
        ...Object.values(pgPools).map((p) => p.end().catch(() => {}))
    ];
    await Promise.all(tasks);
}