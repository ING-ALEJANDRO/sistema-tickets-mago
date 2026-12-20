import { logger } from '../config/logger.js';
import {
    isMysqlConnectionError,
    isPostgresConnectionError
} from '../config/dbErrors.js';
import { AppError } from '../utils/AppError.js';

function escapeHtml(str) {
    return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function wantsJson(req) {
    if (req.originalUrl?.startsWith('/api/')) return true;
    const accept = req.headers.accept ?? '';
    return accept.includes('application/json') && !accept.includes('text/html');
}

function normalizeError(err) {
    if (err instanceof AppError) {
        return {
            statusCode: err.statusCode,
            code: err.code,
            message: err.message,
            details: err.details ?? null,
            shouldLog: err.statusCode >= 500
        };
    }

    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return {
            statusCode: 400,
            code: 'INVALID_JSON',
            message: 'El cuerpo JSON de la peticion no es valido.',
            details: null,
            shouldLog: false
        };
    }

    if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError') {
        return {
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Sesion no valida o expirada.',
            details: null,
            shouldLog: false
        };
    }

    if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062 || err?.code === '23505') {
        return {
            statusCode: 409,
            code: 'DUPLICATE_ENTRY',
            message: 'Ya existe un registro con esos datos unicos.',
            details: null,
            shouldLog: false
        };
    }

    if (
        err?.code === 'ER_NO_REFERENCED_ROW_2' ||
        err?.code === 'ER_ROW_IS_REFERENCED_2' ||
        err?.errno === 1451 ||
        err?.errno === 1452 ||
        err?.code === '23503'
    ) {
        return {
            statusCode: 409,
            code: 'FOREIGN_KEY_VIOLATION',
            message: 'La referencia indicada no existe o esta siendo utilizada por otros registros.',
            details: null,
            shouldLog: false
        };
    }

    if (
        err?.code === 'ER_SIGNAL_EXCEPTION' ||
        err?.errno === 1644 ||
        err?.sqlState === '45000' ||
        err?.code === 'P0001'
    ) {
        return {
            statusCode: 409,
            code: 'BUSINESS_RULE_VIOLATION',
            message: err.sqlMessage || err.message || 'La operacion incumple una regla del negocio.',
            details: null,
            shouldLog: false
        };
    }

    if (
        err?.code === 'ER_CHECK_CONSTRAINT_VIOLATED' ||
        err?.errno === 3819 ||
        err?.code === '23514'
    ) {
        return {
            statusCode: 400,
            code: 'CHECK_CONSTRAINT_VIOLATION',
            message: 'Uno o mas valores incumplen las restricciones de la base de datos.',
            details: null,
            shouldLog: false
        };
    }

    if (
        err?.code === 'ER_TABLEACCESS_DENIED_ERROR' ||
        err?.code === 'ER_PROCACCESS_DENIED_ERROR' ||
        err?.code === '42501'
    ) {
        return {
            statusCode: 403,
            code: 'DB_PERMISSION_DENIED',
            message: 'El rol de base de datos no tiene permisos para ejecutar esta accion.',
            details: null,
            shouldLog: true
        };
    }

    if (isMysqlConnectionError(err) || isPostgresConnectionError(err)) {
        return {
            statusCode: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Base de datos temporalmente no disponible. Intenta de nuevo en unos momentos.',
            details: null,
            shouldLog: true
        };
    }

    return {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Ocurrio un error interno en el servidor.',
        details: null,
        shouldLog: true
    };
}

export function notFoundHandler(req, _res, next) {
    next(AppError.notFound(`Ruta no encontrada: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, req, res, _next) {
    const normalized = normalizeError(err);

    if (normalized.shouldLog) {
        logger.error(`${req.method} ${req.originalUrl} -> ${normalized.statusCode} ${normalized.code}`, err);
    }

    if (res.headersSent) {
        return;
    }

    if (wantsJson(req)) {
        res.status(normalized.statusCode).json({
            ok: false,
            error: {
                code: normalized.code,
                message: normalized.message,
                ...(normalized.details ? { details: normalized.details } : {})
            }
        });
        return;
    }

    res.status(normalized.statusCode).render(
        'error',
        {
            title: `Error ${normalized.statusCode}`,
            statusCode: normalized.statusCode,
            code: normalized.code,
            message: normalized.message
        },
        (renderErr, html) => {
            if (!renderErr) {
                res.send(html);
                return;
            }
            res.type('html').send(
                `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Error ${normalized.statusCode}</title></head>` +
                    `<body style="font-family:system-ui,sans-serif;padding:2rem;">` +
                    `<h1>Error ${normalized.statusCode}</h1><p>${escapeHtml(normalized.message)}</p>` +
                    `<a href="/">Volver al inicio</a></body></html>`
            );
        }
    );
}