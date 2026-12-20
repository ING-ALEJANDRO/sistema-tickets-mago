import { Router } from 'express';
import * as boletajeController from '../controllers/boletajeController.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireWriteAvailable } from '../middlewares/failoverGuard.js';
import { requireRoles } from '../middlewares/roles.js';
import { validate } from '../middlewares/validate.js';
import {
    cancelarReservacionSchema,
    comprarAsientoSchema,
    comprarAsientosLoteSchema,
    cotizarCompraSchema
} from '../validators/boletajeValidator.js';
import { folioParamSchema } from '../validators/common.js';

const router = Router();

router.post('/cotizar', validate(cotizarCompraSchema), boletajeController.cotizar);


router.post(
    '/comprar',
    requireAuth,
    requireRoles('CLIENTE'),
    requireWriteAvailable,
    validate(comprarAsientoSchema),
    boletajeController.comprarAsiento
);

router.post(
    '/comprar-lote',
    requireAuth,
    requireRoles('CLIENTE'),
    requireWriteAvailable,
    validate(comprarAsientosLoteSchema),
    boletajeController.comprarAsientosLote
);

router.post(
    '/reservaciones/:folio/cancelar',
    requireAuth,
    requireRoles('ADMIN'),
    requireWriteAvailable,
    validate(folioParamSchema, 'params'),
    validate(cancelarReservacionSchema),
    boletajeController.cancelarReservacion
);

router.get(
    '/mis-reservaciones',
    requireAuth,
    requireRoles('CLIENTE'),
    boletajeController.listarMisReservaciones
);

export default router;