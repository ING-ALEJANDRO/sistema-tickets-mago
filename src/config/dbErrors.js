const NETWORK_CODES = new Set([
    'ECONNREFUSED',
    'ETIMEDOUT',
    'EHOSTUNREACH',
    'ENETUNREACH',
    'ENOTFOUND',
    'ECONNRESET',
    'EPIPE'
]);

const MYSQL_UNAVAILABLE_CODES = new Set([
    ...NETWORK_CODES,
    'PROTOCOL_CONNECTION_LOST',
    'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
    'PROTOCOL_SEQUENCE_TIMEOUT',
    'ER_SERVER_SHUTDOWN',
    'ER_CON_COUNT_ERROR'
]);

const MYSQL_UNAVAILABLE_ERRNOS = new Set([
    1040, // Too many connections
    1053, // Server shutdown in progress
    2002, // Can't connect through socket
    2003, // Can't connect to MySQL server
    2006, // MySQL server has gone away
    2013  // Lost connection during query
]);

const PG_UNAVAILABLE_CODES = new Set([
    ...NETWORK_CODES,
    '57P01', // admin_shutdown
    '57P02', // crash_shutdown
    '57P03', // cannot_connect_now
    '08000', // connection_exception
    '08001', // sqlclient_unable_to_establish_sqlconnection
    '08003', // connection_does_not_exist
    '08006', // connection_failure
    '53300'  // too_many_connections
]);

function collectErrorSignals(err, visited = new Set()) {
    const codes = new Set();
    const errnos = new Set();

    if (!err || typeof err !== 'object' || visited.has(err)) {
        return { codes, errnos };
    }
    visited.add(err);

    if (typeof err.code === 'string') codes.add(err.code);
    if (typeof err.errno === 'number') errnos.add(err.errno);

    if (err.cause) {
        const nested = collectErrorSignals(err.cause, visited);
        nested.codes.forEach((c) => codes.add(c));
        nested.errnos.forEach((n) => errnos.add(n));
    }

    if (Array.isArray(err.errors)) {
        for (const inner of err.errors) {
            const nested = collectErrorSignals(inner, visited);
            nested.codes.forEach((c) => codes.add(c));
            nested.errnos.forEach((n) => errnos.add(n));
        }
    }

    return { codes, errnos };
}

export function isMysqlConnectionError(err) {
    const { codes, errnos } = collectErrorSignals(err);
    for (const code of codes) {
        if (MYSQL_UNAVAILABLE_CODES.has(code)) return true;
    }
    for (const errno of errnos) {
        if (MYSQL_UNAVAILABLE_ERRNOS.has(errno)) return true;
    }
    return false;
}

export function isPostgresConnectionError(err) {
    const { codes } = collectErrorSignals(err);
    for (const code of codes) {
        if (PG_UNAVAILABLE_CODES.has(code)) return true;
    }
    return false;
}

export function summarizeDbError(err) {
    if (!err) return null;
    const code = err.code ?? err.errno ?? 'UNKNOWN';
    const message = typeof err.message === 'string' && err.message.length > 0
        ? err.message
        : String(err);
    return `${code}: ${message}`;
}