import * as authService from '../services/authService.js';
import * as catalogoService from '../services/catalogoService.js';
import * as syncService from '../services/syncService.js';
import { AppError } from '../utils/AppError.js';

// --- Consultas y reportes (ADMIN / AUDITOR) ---

export async function listarUsuarios(req, res) {
    const { data, engine } = await authService.listarUsuarios(req.user.rol);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarReporteReservaciones(req, res) {
    const filtros = req.validated?.query ?? {};
    const { data, engine } = await catalogoService.listarReporteReservaciones(filtros, req.user.rol);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function obtenerResumenEventosOcupacion(req, res) {
    const { data, engine } = await catalogoService.obtenerResumenEventosOcupacion(req.user.rol);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function obtenerResumenMetodosPago(req, res) {
    const { data, engine } = await catalogoService.obtenerResumenMetodosPago(req.user.rol);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarHistorialPrecios(req, res) {
    const filtros = req.validated?.query ?? {};
    const { data, engine } = await catalogoService.listarHistorialPrecios(filtros, req.user.rol);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function listarColaSync(req, res) {
    const { origen = 'mysql', estado, limit = 50 } = req.validated?.query ?? {};
    const { data, engine } = await syncService.listarColaSync(
        { origen, estado, limit },
        req.user.rol
    );
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

// --- Escrituras de catalogo y cuentas (solo ADMIN, solo en MySQL NORMAL) ---

export async function crearRecinto(req, res) {
    const { data, engine } = await catalogoService.crearRecinto(req.body);
    res.set('X-DB-Engine', engine);
    res.status(201).json({ ok: true, data });
}

export async function actualizarRecinto(req, res) {
    const { id } = req.validated.params;
    const { data, engine } = await catalogoService.actualizarRecinto(id, req.body);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function crearEvento(req, res) {
    const { data, engine } = await catalogoService.crearEvento(req.body);
    res.set('X-DB-Engine', engine);
    res.status(201).json({ ok: true, data });
}

export async function actualizarEvento(req, res) {
    const { id } = req.validated.params;
    const { data, engine } = await catalogoService.actualizarEvento(id, req.body);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function crearZonaConAsientos(req, res) {
    const { data, engine } = await catalogoService.crearZonaConAsientos(req.body);
    res.set('X-DB-Engine', engine);
    res.status(201).json({ ok: true, data });
}

export async function actualizarZona(req, res) {
    const { id } = req.validated.params;
    const { data, engine } = await catalogoService.actualizarZona(
        id,
        req.body,
        req.user.correo
    );
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function cambiarEstadoAsiento(req, res) {
    const { id } = req.validated.params;
    const { data, engine } = await catalogoService.cambiarEstadoAsiento(id, req.body.estado);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}

export async function actualizarEstadoUsuario(req, res) {
    const { id } = req.validated.params;
    if (id === req.user.id && !req.body.activo) {
        throw AppError.conflict('No puedes desactivar tu propia cuenta de administrador.');
    }

    const { data, engine } = await authService.actualizarEstadoUsuario(id, req.body.activo);
    res.set('X-DB-Engine', engine);
    res.status(200).json({ ok: true, data });
}