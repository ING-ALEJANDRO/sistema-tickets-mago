import { AppError } from '../utils/AppError.js';
import { AUTH_COOKIE_NAME, getAuthCookieOptions, verifyAuthToken } from '../utils/jwt.js';
import { obtenerSessionIdPorCorreo } from '../services/authService.js';
import { ENGINE_STATE, getFailoverStatus } from '../config/failoverManager.js';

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
        nombreCompleto: payload.nombre,
        sessionId: payload.sid ?? null
    };
}

function clearAuthCookie(res) {
    const { maxAge: _maxAge, ...clearOptions } = getAuthCookieOptions();
    res.clearCookie(AUTH_COOKIE_NAME, clearOptions);
}

async function isSessionValid(payload) {
    if (!payload.sid || !payload.correo) return false;
    const current = await obtenerSessionIdPorCorreo(payload.correo);
    if (!current || !current.activo) return false;

    const { state } = getFailoverStatus();
    if (state !== ENGINE_STATE.NORMAL) {
        return true;
    }

    return current.sessionId === payload.sid;
}

export async function attachUserIfPresent(req, res, next) {
    const token = extractToken(req);
    req.user = null;
    res.locals.user = null;

    if (!token) {
        next();
        return;
    }

    try {
        const payload = verifyAuthToken(token);
        const valid = await isSessionValid(payload);
        if (!valid) {
            clearAuthCookie(res);
            next();
            return;
        }
        const user = payloadToUser(payload);
        req.user = user;
        res.locals.user = user;
    } catch {
        clearAuthCookie(res);
        req.user = null;
        res.locals.user = null;
    }

    next();
}

export async function requireAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
        next(AppError.unauthorized('Debes iniciar sesion para acceder a este recurso.'));
        return;
    }

    try {
        const payload = verifyAuthToken(token);
        const valid = await isSessionValid(payload);
        if (!valid) {
            clearAuthCookie(res);
            next(
                AppError.unauthorized(
                    'Tu sesion se cerro porque iniciaste sesion en otro dispositivo.'
                )
            );
            return;
        }
        const user = payloadToUser(payload);
        req.user = user;
        res.locals.user = user;
        next();
    } catch {
        clearAuthCookie(res);
        next(AppError.unauthorized('Sesion no valida o expirada.'));
    }
}