import bcrypt from 'bcryptjs';
import { DB_ROLES } from '../config/pools.js';
import { AppError } from '../utils/AppError.js';
import { signAuthToken } from '../utils/jwt.js';
import * as mysqlAuth from '../repositories/mysql/authRepository.js';
import * as pgAuth from '../repositories/postgres/authRepository.js';
import * as mysqlCatalogo from '../repositories/mysql/catalogoRepository.js';
import {
    runMysqlOnlyWrite,
    runReadWithFallback
} from './dbRouter.js';

const BCRYPT_ROUNDS = 10;

function stripPassword(user) {
    if (!user) return null;
    const { passwordHash: _ignored, ...safeUser } = user;
    return safeUser;
}

export async function login({ correo, password }) {
    const { data: user, engine } = await runReadWithFallback({
        role: DB_ROLES.ADMIN,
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

    const usuario = stripPassword(user);
    const token = signAuthToken(usuario);
    return { usuario, token, engine };
}

export async function register({ nombreCompleto, correo, password, telefono }) {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const { data: result, engine } = await runMysqlOnlyWrite({
        role: DB_ROLES.ADMIN,
        actionLabel: 'el registro de usuarios',
        mysqlFn: (pool) =>
            mysqlAuth.registrarCliente(pool, {
                nombreCompleto,
                correo,
                passwordHash,
                telefono: telefono ?? null
            })
    });

    if (!result.exito) {
        throw AppError.conflict(result.mensaje);
    }

    const usuario = {
        id: result.idUsuario,
        idRol: null,
        rol: DB_ROLES.CLIENTE,
        nombreCompleto,
        correo,
        telefono: telefono ?? null,
        activo: true,
        creadoEn: new Date().toISOString()
    };

    const token = signAuthToken(usuario);
    return { usuario, token, mensaje: result.mensaje, engine };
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