import { AppError } from '../utils/AppError.js';
import { AUTH_COOKIE_NAME, verifyAuthToken } from '../utils/jwt.js';

function extractToken(req) {
    const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
    if (typeof cookieToken === 'string' && cookieToken.length > 0) {
        return cookieToken;
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        const bearerToken = authHeader.slice(7).trim();
        if (bearerToken.length > 0) {
            return bearerToken;
        }
    }

    return null;
}

function payloadToUser(payload) {
    return {
        id: Number(payload.sub),
        rol: payload.rol,
        correo: payload.correo,
        nombreCompleto: payload.nombre
    };
}

export function attachUserIfPresent(req, res, next) {
    const token = extractToken(req);
    req.user = null;
    res.locals.user = null;

    if (!token) {
        next();
        return;
    }

    try {
        const payload = verifyAuthToken(token);
        const user = payloadToUser(payload);
        req.user = user;
        res.locals.user = user;
    } catch {
        req.user = null;
        res.locals.user = null;
    }

    next();
}

export function requireAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
        next(AppError.unauthorized('Debes iniciar sesion para acceder a este recurso.'));
        return;
    }

    try {
        const payload = verifyAuthToken(token);
        const user = payloadToUser(payload);
        req.user = user;
        res.locals.user = user;
        next();
    } catch {
        next(AppError.unauthorized('Sesion no valida o expirada.'));
    }
}