import * as authService from '../services/authService.js';
import * as catalogoService from '../services/catalogoService.js';
import * as syncService from '../services/syncService.js';
import { AppError } from '../utils/AppError.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as reportExportService from '../services/reportExportService.js';
import { UPLOADS_DIR, ensureUploadsDir } from '../utils/uploads.js';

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
export async function exportarReportes(req, res) {
    const { formato = 'xlsx', ...filtros } = req.validated?.query ?? {};
    const rol = req.user.rol;

    const [{ data: ocupacion, engine }, { data: metodos }, { data: reservaciones }] =
        await Promise.all([
            catalogoService.obtenerResumenEventosOcupacion(rol),
            catalogoService.obtenerResumenMetodosPago(rol),
            catalogoService.listarReporteReservaciones(filtros, rol)
        ]);

    const stamp = new Date().toISOString().slice(0, 10);
    res.set('X-DB-Engine', engine);

    if (formato === 'pdf') {
        const filtrosText = [
            filtros.idEvento ? `Evento #${filtros.idEvento}` : null,
            filtros.estado ? `Estado: ${filtros.estado}` : null,
            filtros.fechaDesde ? `Desde: ${filtros.fechaDesde}` : null,
            filtros.fechaHasta ? `Hasta: ${filtros.fechaHasta}` : null
        ].filter(Boolean).join(' · ') || 'Todos los registros';

        res.set('Content-Type', 'application/pdf');
        res.set('Content-Disposition', `attachment; filename="reportes-${stamp}.pdf"`);
        reportExportService.generarPdfReportes(res, { ocupacion, reservaciones, filtrosText });
        return;
    }

    res.set(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.set('Content-Disposition', `attachment; filename="reportes-${stamp}.xlsx"`);
    await reportExportService.generarExcelReportes(res, { ocupacion, metodos, reservaciones });
}

export async function exportarHistorialPrecios(req, res) {
    const { formato = 'xlsx', ...filtros } = req.validated?.query ?? {};
    const { data: historial, engine } = await catalogoService.listarHistorialPrecios(
        filtros,
        req.user.rol
    );

    const stamp = new Date().toISOString().slice(0, 10);
    res.set('X-DB-Engine', engine);

    if (formato === 'pdf') {
        res.set('Content-Type', 'application/pdf');
        res.set('Content-Disposition', `attachment; filename="historial-precios-${stamp}.pdf"`);
        reportExportService.generarPdfHistorialPrecios(res, { historial });
        return;
    }

    res.set(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.set('Content-Disposition', `attachment; filename="historial-precios-${stamp}.xlsx"`);
    await reportExportService.generarExcelHistorialPrecios(res, { historial });
}



const __dirname = path.dirname(fileURLToPath(import.meta.url));
const imagesDir = path.resolve(__dirname, '../public/images');
const ALLOWED_IMG_EXT = /\.(jpe?g|png|webp)$/i;

export async function listarImagenesEventos(_req, res) {
    ensureUploadsDir();
    const [baseEntries, uploadEntries] = await Promise.all([
        fs.readdir(imagesDir, { withFileTypes: true }),
        fs.readdir(UPLOADS_DIR, { withFileTypes: true })
    ]);

    const base = baseEntries
        .filter((e) => e.isFile() && ALLOWED_IMG_EXT.test(e.name))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));

    const uploaded = uploadEntries
        .filter((e) => e.isFile() && ALLOWED_IMG_EXT.test(e.name))
        .map((e) => `uploads/${e.name}`)
        .sort((a, b) => a.localeCompare(b));

    res.json({ ok: true, data: [...base, ...uploaded] });
}


export function subirImagenEvento(req, res) {
    if (!req.file) {
        throw AppError.badRequest('No se recibió ninguna imagen.');
    }
    res.status(201).json({
        ok: true,
        data: {
            imagen: `uploads/${req.file.filename}`,
            url: `/uploads/${req.file.filename}`
        }
    });
}