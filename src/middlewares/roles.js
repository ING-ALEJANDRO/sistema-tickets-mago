import { AppError } from '../utils/AppError.js';

export function requireRoles(...allowedRoles) {
    return (req, _res, next) => {
        if (!req.user) {
            next(AppError.unauthorized('Debes iniciar sesion para continuar.'));
            return;
        }

        if (!allowedRoles.includes(req.user.rol)) {
            next(AppError.forbidden('No tienes permisos para realizar esta accion.'));
            return;
        }

        next();
    };
}