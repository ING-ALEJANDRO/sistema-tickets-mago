import {
    ACTIVE_ENGINE,
    getFailoverStatus,
    reportMysqlDown,
    reportPostgresDown
} from '../config/failoverManager.js';
import {
    isMysqlConnectionError,
    isPostgresConnectionError
} from '../config/dbErrors.js';
import { DB_ROLES, getMysqlPool, getPgPool } from '../config/pools.js';
import { AppError } from '../utils/AppError.js';

export function resolveDbRole(rol) {
    if (rol === DB_ROLES.ADMIN || rol === DB_ROLES.AUDITOR || rol === DB_ROLES.CLIENTE) {
        return rol;
    }
    return DB_ROLES.CLIENTE;
}

export async function runReadWithFallback({ role = DB_ROLES.CLIENTE, mysqlFn, pgFn }) {
    const dbRole = resolveDbRole(role);
    const status = getFailoverStatus();

    const executeOnPg = async () => {
        try {
            const data = await pgFn(getPgPool(dbRole));
            return { data, engine: ACTIVE_ENGINE.POSTGRES };
        } catch (err) {
            if (isPostgresConnectionError(err)) {
                reportPostgresDown(err);
                throw AppError.serviceUnavailable(
                    'Ambos motores de base de datos no estan disponibles en este momento.',
                    'DATABASES_UNAVAILABLE'
                );
            }
            throw err;
        }
    };

    if (status.activeEngine === ACTIVE_ENGINE.POSTGRES || status.mysqlUp === false) {
        return executeOnPg();
    }

    try {
        const data = await mysqlFn(getMysqlPool(dbRole));
        return { data, engine: ACTIVE_ENGINE.MYSQL };
    } catch (err) {
        if (!isMysqlConnectionError(err)) {
            throw err;
        }
        reportMysqlDown(err);
        return executeOnPg();
    }
}

export async function runMysqlOnlyWrite({ role = DB_ROLES.ADMIN, actionLabel = 'esta operacion', mysqlFn }) {
    const dbRole = resolveDbRole(role);
    const status = getFailoverStatus();

    if (status.state === 'RECUPERANDO') {
        throw AppError.serviceUnavailable(
            'El sistema esta reconciliando datos pendientes. Intenta de nuevo en unos segundos.',
            'SYSTEM_RECOVERING'
        );
    }

    if (status.state === 'FAILOVER' || status.mysqlUp === false) {
        throw AppError.serviceUnavailable(
            `No se puede completar ${actionLabel} mientras el sistema opera en respaldo PostgreSQL.`,
            'ADMIN_WRITE_PAUSED_FAILOVER'
        );
    }

    try {
        const data = await mysqlFn(getMysqlPool(dbRole));
        return { data, engine: ACTIVE_ENGINE.MYSQL };
    } catch (err) {
        if (isMysqlConnectionError(err)) {
            reportMysqlDown(err);
            throw AppError.serviceUnavailable(
                `MySQL no respondio durante ${actionLabel}. El sistema conmuto a respaldo.`,
                'MYSQL_UNAVAILABLE'
            );
        }
        throw err;
    }
}

export async function runBoletajeWriteWithFailover({ role = DB_ROLES.CLIENTE, mysqlFn, pgFn }) {
    const dbRole = resolveDbRole(role);
    const status = getFailoverStatus();

    if (status.state === 'RECUPERANDO') {
        throw AppError.serviceUnavailable(
            'El sistema esta reconciliando compras de respaldo con el servidor principal. Intenta en unos segundos.',
            'SYSTEM_RECOVERING'
        );
    }

    const executeOnPg = async () => {
        try {
            const data = await pgFn(getPgPool(dbRole));
            return { data, engine: ACTIVE_ENGINE.POSTGRES };
        } catch (err) {
            if (isPostgresConnectionError(err)) {
                reportPostgresDown(err);
                throw AppError.serviceUnavailable(
                    'Ambos motores de base de datos no estan disponibles en este momento.',
                    'DATABASES_UNAVAILABLE'
                );
            }
            throw err;
        }
    };

    if (status.state === 'FAILOVER' || status.mysqlUp === false) {
        return executeOnPg();
    }

    try {
        const data = await mysqlFn(getMysqlPool(dbRole));
        return { data, engine: ACTIVE_ENGINE.MYSQL };
    } catch (err) {
        if (!isMysqlConnectionError(err)) {
            throw err;
        }
        reportMysqlDown(err);
        return executeOnPg();
    }
}