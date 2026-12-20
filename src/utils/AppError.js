export class AppError extends Error {
    constructor(message, statusCode = 500, { code = 'INTERNAL_ERROR', details = null } = {}) {
        super(message);
        this.name = 'AppError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.isOperational = true;
    }

    static badRequest(message, details = null) {
        return new AppError(message, 400, { code: 'BAD_REQUEST', details });
    }

    static unauthorized(message = 'Sesion no valida o expirada.') {
        return new AppError(message, 401, { code: 'UNAUTHORIZED' });
    }

    static forbidden(message = 'No tienes permisos para realizar esta accion.') {
        return new AppError(message, 403, { code: 'FORBIDDEN' });
    }

    static notFound(message = 'Recurso no encontrado.') {
        return new AppError(message, 404, { code: 'NOT_FOUND' });
    }

    static conflict(message, details = null) {
        return new AppError(message, 409, { code: 'CONFLICT', details });
    }

    static serviceUnavailable(message, code = 'SERVICE_UNAVAILABLE') {
        return new AppError(message, 503, { code });
    }
}