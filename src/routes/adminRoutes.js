import { Router } from 'express';
import { z } from 'zod';
import * as adminController from '../controllers/adminController.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireMysqlForAdminWrite } from '../middlewares/failoverGuard.js';
import { requireRoles } from '../middlewares/roles.js';
import { validate } from '../middlewares/validate.js';
import { updateUsuarioEstadoSchema } from '../validators/authValidator.js';
import { uploadEventoImagen } from '../middlewares/uploadMiddleware.js';
import {
    actualizarZonaSchema,
    cambiarEstadoAsientoSchema,
    crearZonaSchema,
    eventoSchema,
    filtrosColaSyncQuerySchema,
    filtrosHistorialPreciosQuerySchema,
    filtrosReporteQuerySchema,
    recintoSchema
} from '../validators/catalogoValidator.js';
import { idParamSchema } from '../validators/common.js';

const router = Router();

const colaSyncQuerySchema = filtrosColaSyncQuerySchema.extend({
    origen: z.enum(['mysql', 'postgres']).default('mysql')
});

const exportarReporteQuerySchema = filtrosReporteQuerySchema.extend({
    formato: z.enum(['xlsx', 'pdf']).default('xlsx')
});

const exportarHistorialQuerySchema = filtrosHistorialPreciosQuerySchema.extend({
    formato: z.enum(['xlsx', 'pdf']).default('xlsx')
});

router.use(requireAuth);

// --- Consultas de auditoria y reportes (ADMIN / AUDITOR) ---
router.get('/usuarios', requireRoles('ADMIN', 'AUDITOR'), adminController.listarUsuarios);
router.get('/imagenes-eventos', requireRoles('ADMIN', 'AUDITOR'), adminController.listarImagenesEventos);

router.get(
    '/reportes/exportar',
    requireRoles('ADMIN', 'AUDITOR'),
    validate(exportarReporteQuerySchema, 'query'),
    adminController.exportarReportes
);

router.get(
    '/auditoria/precios/exportar',
    requireRoles('ADMIN', 'AUDITOR'),
    validate(exportarHistorialQuerySchema, 'query'),
    adminController.exportarHistorialPrecios
);

router.get(
    '/reportes/reservaciones',
    requireRoles('ADMIN', 'AUDITOR'),
    validate(filtrosReporteQuerySchema, 'query'),
    adminController.listarReporteReservaciones
);

router.get(
    '/reportes/eventos-ocupacion',
    requireRoles('ADMIN', 'AUDITOR'),
    adminController.obtenerResumenEventosOcupacion
);

router.get(
    '/reportes/metodos-pago',
    requireRoles('ADMIN', 'AUDITOR'),
    adminController.obtenerResumenMetodosPago
);

router.get(
    '/auditoria/precios',
    requireRoles('ADMIN', 'AUDITOR'),
    validate(filtrosHistorialPreciosQuerySchema, 'query'),
    adminController.listarHistorialPrecios
);

router.get(
    '/sync/cola',
    requireRoles('ADMIN', 'AUDITOR'),
    validate(colaSyncQuerySchema, 'query'),
    adminController.listarColaSync
);

// --- Escrituras de catalogo y cuentas (solo ADMIN + MySQL NORMAL) ---
router.post(
    '/recintos',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(recintoSchema),
    adminController.crearRecinto
);

router.put(
    '/recintos/:id',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(idParamSchema, 'params'),
    validate(recintoSchema),
    adminController.actualizarRecinto
);

router.post(
    '/eventos',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(eventoSchema),
    adminController.crearEvento
);

router.put(
    '/eventos/:id',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(idParamSchema, 'params'),
    validate(eventoSchema),
    adminController.actualizarEvento
);

router.post(
    '/zonas',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(crearZonaSchema),
    adminController.crearZonaConAsientos
);

router.put(
    '/zonas/:id',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(idParamSchema, 'params'),
    validate(actualizarZonaSchema),
    adminController.actualizarZona
);

router.patch(
    '/asientos/:id/estado',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(idParamSchema, 'params'),
    validate(cambiarEstadoAsientoSchema),
    adminController.cambiarEstadoAsiento
);

router.patch(
    '/usuarios/:id/estado',
    requireRoles('ADMIN'),
    requireMysqlForAdminWrite,
    validate(idParamSchema, 'params'),
    validate(updateUsuarioEstadoSchema),
    adminController.actualizarEstadoUsuario
);

router.post(
    '/imagenes-eventos',
    requireRoles('ADMIN'),
    uploadEventoImagen.single('imagen'),
    adminController.subirImagenEvento
);

export default router;