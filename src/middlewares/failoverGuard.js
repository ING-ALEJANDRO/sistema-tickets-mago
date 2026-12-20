import { ENGINE_STATE, getFailoverStatus } from '../config/failoverManager.js';
import { AppError } from '../utils/AppError.js';

export function requireWriteAvailable(_req, _res, next) {
    const status = getFailoverStatus();

    if (status.state === ENGINE_STATE.RECUPERANDO) {
        next(
            AppError.serviceUnavailable(
                'El sistema esta reconciliando operaciones de respaldo. Intenta nuevamente en unos segundos.',
                'SYSTEM_RECOVERING'
            )
        );
        return;
    }

    if (status.state === ENGINE_STATE.FAILOVER && status.postgresUp === false) {
        next(
            AppError.serviceUnavailable(
                'Ambos motores de base de datos no estan disponibles en este momento.',
                'DATABASES_UNAVAILABLE'
            )
        );
        return;
    }

    next();
}

export function requireMysqlForAdminWrite(_req, _res, next) {
    const status = getFailoverStatus();

    if (status.state !== ENGINE_STATE.NORMAL || status.mysqlUp === false) {
        next(
            AppError.serviceUnavailable(
                'Las modificaciones de catalogo y administracion estan pausadas temporalmente mientras el sistema se encuentra en respaldo o recuperacion.',
                'ADMIN_WRITE_PAUSED_FAILOVER'
            )
        );
        return;
    }

    next();
}