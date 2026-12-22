import fs from 'node:fs';
import path from 'node:path';

export const UPLOADS_DIR = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.resolve(process.cwd(), 'uploads');

export function ensureUploadsDir() {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}