import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { AppError } from '../utils/AppError.js';
import { UPLOADS_DIR, ensureUploadsDir } from '../utils/uploads.js';

const ALLOWED_MIMES = new Map([
    ['image/jpeg', '.jpg'],
    ['image/png', '.png'],
    ['image/webp', '.webp']
]);

const storage = multer.diskStorage({
    destination(_req, _file, cb) {
        ensureUploadsDir();
        cb(null, UPLOADS_DIR);
    },
    filename(_req, file, cb) {
        const ext = ALLOWED_MIMES.get(file.mimetype) || path.extname(file.originalname).toLowerCase();
        const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
        cb(null, `evento-${unique}${ext}`);
    }
});

export const uploadEventoImagen = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter(_req, file, cb) {
        if (!ALLOWED_MIMES.has(file.mimetype)) {
            cb(AppError.badRequest('Solo se permiten imágenes JPG, PNG o WEBP.'));
            return;
        }
        cb(null, true);
    }
});