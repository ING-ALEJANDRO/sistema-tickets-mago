import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const AUTH_COOKIE_NAME = 'boletaje_token';

export function signAuthToken(user) {
    return jwt.sign(
        {
            sub: String(user.id),
            rol: user.rol,
            correo: user.correo,
            nombre: user.nombreCompleto,
            sid: user.sessionId ?? null
        },
        env.jwt.secret,
        {
            expiresIn: env.jwt.expiresIn,
            issuer: 'sistema-boletaje-tbd'
        }
    );
}

export function verifyAuthToken(token) {
    return jwt.verify(token, env.jwt.secret, {
        issuer: 'sistema-boletaje-tbd'
    });
}

export function getAuthCookieOptions() {
    return {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.jwt.cookieSecure,
        path: '/',
        maxAge: 8 * 60 * 60 * 1000
    };
}