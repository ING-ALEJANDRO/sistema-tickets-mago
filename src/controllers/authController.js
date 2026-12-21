import * as authService from '../services/authService.js';
import { AUTH_COOKIE_NAME, getAuthCookieOptions } from '../utils/jwt.js';

export async function login(req, res) {
    const { usuario, token, engine } = await authService.login(req.body);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    res.set('X-DB-Engine', engine);
    res.status(200).json({
        ok: true,
        data: { usuario }
    });
}

export async function register(req, res) {
    const { usuario, token, mensaje, engine } = await authService.register(req.body);
    res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    res.set('X-DB-Engine', engine);
    res.status(201).json({
        ok: true,
        message: mensaje,
        data: { usuario }
    });
}

export async function logout(req, res) {
    if (req.user?.id) {
        await authService.logout(req.user.id);
    }
    const { maxAge: _maxAge, ...clearOptions } = getAuthCookieOptions();
    res.clearCookie(AUTH_COOKIE_NAME, clearOptions);
    res.status(200).json({
        ok: true,
        message: 'Sesion cerrada correctamente.'
    });
}

export function me(req, res) {
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
        ok: true,
        data: { usuario: req.user }
    });
}