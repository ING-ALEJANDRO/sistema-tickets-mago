import { DB_ROLES } from '../config/pools.js';
import * as catalogoService from '../services/catalogoService.js';
import { AppError } from '../utils/AppError.js';

function isStaff(user) {
    return user?.rol === DB_ROLES.ADMIN || user?.rol === DB_ROLES.AUDITOR;
}

export async function listarMetodosPago(_req, res) {
    const { data, engine } = await catalogoService.listarMetodosPago();
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarRecintos(_req, res) {
    const { data, engine } = await catalogoService.listarRecintos();
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarEventos(req, res) {
    const { todos = false } = req.validated?.query ?? {};
    const canSeeAll = isStaff(req.user);
    const soloActivos = !(todos && canSeeAll);
    const role = canSeeAll ? req.user.rol : DB_ROLES.CLIENTE;

    const { data, engine } = await catalogoService.listarEventos({ soloActivos, role });
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function obtenerEventoDetalle(req, res) {
    const { id } = req.validated.params;
    const canSeeAll = isStaff(req.user);
    const role = canSeeAll ? req.user.rol : DB_ROLES.CLIENTE;

    const { data, engine } = await catalogoService.obtenerEventoDetalle(id, role);
    if (!canSeeAll && data.estado !== 'ACTIVO') {
        throw AppError.notFound(`No existe el evento con ID ${id}.`);
    }

    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}