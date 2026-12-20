import { Router } from 'express';
import adminRoutes from './adminRoutes.js';
import authRoutes from './authRoutes.js';
import boletajeRoutes from './boletajeRoutes.js';
import catalogoRoutes from './catalogoRoutes.js';
import healthRoutes from './healthRoutes.js';
import viewRoutes from './viewRoutes.js';

const router = Router();

router.use('/api/health', healthRoutes);
router.use('/api/auth', authRoutes);
router.use('/api/boletaje', boletajeRoutes);
router.use('/api/admin', adminRoutes);
router.use('/api', catalogoRoutes);
router.use('/', viewRoutes);

export default router;