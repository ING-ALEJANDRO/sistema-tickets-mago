import { Router } from 'express';
import * as authController from '../controllers/authController.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireMysqlForAdminWrite } from '../middlewares/failoverGuard.js';
import { loginLimiter, registerLimiter } from '../middlewares/rateLimiter.js';
import { validate } from '../middlewares/validate.js';
import { loginSchema, registerSchema } from '../validators/authValidator.js';

const router = Router();

router.post('/login', loginLimiter, validate(loginSchema), authController.login);
router.post('/register', registerLimiter, requireMysqlForAdminWrite, validate(registerSchema), authController.register);
router.post('/logout', authController.logout);
router.get('/me', requireAuth, authController.me);

export default router;