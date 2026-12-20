import { Router } from 'express';
import * as viewController from '../controllers/viewController.js';
import { requireRoles } from '../middlewares/roles.js';
import { validate } from '../middlewares/validate.js';
import { idParamSchema } from '../validators/common.js';

const router = Router();

function requirePageAuth(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!req.user) {
        const nextUrl = encodeURIComponent(req.originalUrl || '/');
        res.redirect(`/login?next=${nextUrl}`);
        return;
    }
    next();
}

router.get('/', viewController.renderHome);
router.get('/eventos/:id', validate(idParamSchema, 'params'), viewController.renderEvento);
router.get('/login', viewController.renderLogin);
router.get('/register', viewController.renderRegister);
router.get('/mis-boletos',requirePageAuth,requireRoles('CLIENTE'),viewController.renderMisBoletos);
router.get(
    '/admin',
    requirePageAuth,
    requireRoles('ADMIN', 'AUDITOR'),
    viewController.renderAdmin
);

export default router;