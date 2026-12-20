import { Router } from 'express';
import * as catalogoController from '../controllers/catalogoController.js';
import { validate } from '../middlewares/validate.js';
import { filtrosEventosQuerySchema } from '../validators/catalogoValidator.js';
import { idParamSchema } from '../validators/common.js';

const router = Router();

router.get('/metodos-pago', catalogoController.listarMetodosPago);
router.get('/recintos', catalogoController.listarRecintos);
router.get('/eventos', validate(filtrosEventosQuerySchema, 'query'), catalogoController.listarEventos);
router.get('/eventos/:id', validate(idParamSchema, 'params'), catalogoController.obtenerEventoDetalle);

export default router;