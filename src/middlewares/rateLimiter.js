import rateLimit from 'express-rate-limit';

export const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    max: 10, // máximo 10 intentos por IP en esa ventana
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        ok: false,
        error: {
            code: 'TOO_MANY_REQUESTS',
            message: 'Demasiados intentos de inicio de sesión. Espera 15 minutos e intenta de nuevo.'
        }
    }
});

export const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hora
    max: 5, // máximo 5 cuentas creadas por IP por hora
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        ok: false,
        error: {
            code: 'TOO_MANY_REQUESTS',
            message: 'Has alcanzado el límite de registros por hora. Intenta más tarde.'
        }
    }
});