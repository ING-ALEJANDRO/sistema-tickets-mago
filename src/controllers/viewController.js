import { DB_ROLES } from '../config/pools.js';
import * as boletajeService from '../services/boletajeService.js';
import * as catalogoService from '../services/catalogoService.js';
import { AppError } from '../utils/AppError.js';

function isStaff(user) {
    return user?.rol === DB_ROLES.ADMIN || user?.rol === DB_ROLES.AUDITOR;
}

function sanitizeNextUrl(raw) {
    if (typeof raw !== 'string') return '/';
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
    return trimmed;
}

export async function renderHome(_req, res) {
    const { data: eventos, engine } = await catalogoService.listarEventos({
        soloActivos: true,
        role: DB_ROLES.CLIENTE
    });
    res.render('index', {
        title: 'Cartelera de Eventos',
        eventos,
        dbEngine: engine
    });
}

export async function renderEvento(req, res) {
    const { id } = req.validated.params;
    const canSeeAll = isStaff(req.user);
    const role = canSeeAll ? req.user.rol : DB_ROLES.CLIENTE;

    const [{ data: evento, engine }, { data: metodosPago }] = await Promise.all([
        catalogoService.obtenerEventoDetalle(id, role),
        catalogoService.listarMetodosPago()
    ]);

    if (!canSeeAll && evento.estado !== 'ACTIVO') {
        throw AppError.notFound(`No existe el evento con ID ${id}.`);
    }

    res.render('evento', {
        title: evento.titulo,
        evento,
        metodosPago,
        dbEngine: engine
    });
}

export function renderLogin(req, res) {
    if (req.user) {
        res.redirect('/');
        return;
    }
    res.render('login', {
        title: 'Iniciar sesion',
        nextUrl: sanitizeNextUrl(req.query.next)
    });
}

export function renderRegister(req, res) {
    if (req.user) {
        res.redirect('/');
        return;
    }
    res.render('register', {
        title: 'Crear cuenta'
    });
}

export async function renderMisBoletos(req, res) {
    const { data: reservaciones, engine } = await boletajeService.listarMisReservaciones(
        req.user.id
    );
    res.render('mis-boletos', {
        title: 'Mis Boletos',
        reservaciones,
        dbEngine: engine
    });
}

export function renderAdmin(req, res) {
    res.render('admin', {
        title: 'Panel de Administracion',
        esAdmin: req.user.rol === DB_ROLES.ADMIN,
        esAuditor: req.user.rol === DB_ROLES.AUDITOR
    });
}