import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DB_ROLES } from '../config/pools.js';
import { getFailoverStatus } from '../config/failoverManager.js';
import { AppError } from '../utils/AppError.js';
import { signAuthToken } from '../utils/jwt.js';
import * as mysqlAuth from '../repositories/mysql/authRepository.js';
import * as pgAuth from '../repositories/postgres/authRepository.js';
import * as mysqlCatalogo from '../repositories/mysql/catalogoRepository.js';
import dns from 'node:dns/promises';
import {
    runMysqlOnlyWrite,
    runReadWithFallback
} from './dbRouter.js';

const BCRYPT_ROUNDS = 10;

function stripSensitive(user) {
    if (!user) return null;
    const { passwordHash: _ignored, sessionId: _sid, ...safeUser } = user;
    return safeUser;
}

export async function login({ correo, password }) {
    const { data: user, engine } = await runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlAuth.buscarPorCorreo(pool, correo),
        pgFn: (pool) => pgAuth.buscarPorCorreo(pool, correo)
    });

    if (!user) {
        throw AppError.unauthorized('Correo o contrasena incorrectos.');
    }

    const passwordValido = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValido) {
        throw AppError.unauthorized('Correo o contrasena incorrectos.');
    }

    if (!user.activo) {
        throw AppError.forbidden('Tu cuenta esta desactivada. Contacta al administrador.');
    }

    const sessionId = crypto.randomUUID();
    const status = getFailoverStatus();

    // En modo NORMAL se persiste el nuevo sessionId en MySQL para invalidar sesiones previas
    if (status.state === 'NORMAL' && status.mysqlUp !== false) {
        await runMysqlOnlyWrite({
            role: DB_ROLES.ADMIN,
            actionLabel: 'la actualizacion de sesion',
            mysqlFn: (pool) => mysqlAuth.actualizarSessionId(pool, user.id, sessionId)
        });
    }

    const usuario = stripSensitive(user);
    const token = signAuthToken({ ...usuario, sessionId });
    return { usuario, token, engine };
}

export async function register({ nombreCompleto, correo, password, telefono }) {
    const correoNormalizado = await assertCorreoConDominioReal(correo);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const { data: result, engine } = await runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'el registro de usuarios',
        mysqlFn: (pool) =>
            mysqlAuth.registrarCliente(pool, {
                nombreCompleto,
                correo: correoNormalizado,
                passwordHash,
                telefono: telefono ?? null
            })
    });

    if (!result.exito) {
        throw AppError.conflict(result.mensaje);
    }

    const sessionId = crypto.randomUUID();
    await runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la creacion de sesion',
        mysqlFn: (pool) => mysqlAuth.actualizarSessionId(pool, result.idUsuario, sessionId)
    });

    const usuario = {
        id: result.idUsuario,
        idRol: null,
        rol: DB_ROLES.CLIENTE,
        nombreCompleto,
        correo: correoNormalizado,
        telefono: telefono ?? null,
        activo: true,
        creadoEn: new Date().toISOString()
    };

    const token = signAuthToken({ ...usuario, sessionId });
    return { usuario, token, mensaje: result.mensaje, engine };
}

export async function logout(idUsuario) {
    if (!idUsuario) return;
    const status = getFailoverStatus();
    if (status.state !== 'NORMAL' || status.mysqlUp === false) return;

    try {
        await runMysqlOnlyWrite({
            role: DB_ROLES.ADMIN,
            actionLabel: 'el cierre de sesion',
            mysqlFn: (pool) => mysqlAuth.actualizarSessionId(pool, idUsuario, null)
        });
    } catch {
        // El logout nunca debe fallar para el usuario aunque la BD no responda
    }
}

export async function obtenerSessionIdPorCorreo(correo) {
    const { data: user } = await runReadWithFallback({
        role: DB_ROLES.CLIENTE,
        mysqlFn: (pool) => mysqlAuth.buscarPorCorreo(pool, correo),
        pgFn: (pool) => pgAuth.buscarPorCorreo(pool, correo)
    });
    return user ? { activo: user.activo, sessionId: user.sessionId ?? null } : null;
}

export async function listarUsuarios(role = DB_ROLES.ADMIN) {
    return runReadWithFallback({
        role,
        mysqlFn: (pool) => mysqlAuth.listarUsuarios(pool),
        pgFn: (pool) => pgAuth.listarUsuarios(pool)
    });
}

export async function actualizarEstadoUsuario(idUsuario, activo) {
    return runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'la actualizacion de estado de usuario',
        mysqlFn: (pool) => mysqlCatalogo.actualizarEstadoUsuario(pool, idUsuario, activo)
    });
}
async function assertCorreoConDominioReal(correo) {
    const emailNorm = String(correo ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(emailNorm)) {
        throw AppError.badRequest('El formato del correo electrónico no es válido.');
    }

    const dominio = emailNorm.split('@')[1];
    try {
        const records = await dns.resolveMx(dominio);
        if (!Array.isArray(records) || records.length === 0) {
            throw AppError.badRequest('El dominio del correo no puede recibir mensajes.');
        }
    } catch (err) {
        if (err instanceof AppError) throw err;
        if (err.code === 'ENOTFOUND' || err.code === 'ENODATA' || err.code === 'ENAMETOOLONG') {
            throw AppError.badRequest('El dominio del correo electrónico no existe.');
        }
        // Si es un fallo temporal de red/DNS, permite continuar
    }
    return emailNorm;
}