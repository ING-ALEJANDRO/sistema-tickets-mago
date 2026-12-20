import { z } from 'zod';
import { booleanFlagSchema, correoSchema } from './common.js';

export const registerSchema = z.object({
    nombreCompleto: z
        .string()
        .trim()
        .min(3, 'El nombre debe tener al menos 3 caracteres')
        .max(120, 'El nombre no puede superar 120 caracteres'),
    correo: correoSchema,
    password: z
        .string()
        .min(6, 'La contrasena debe tener al menos 6 caracteres')
        .max(72, 'La contrasena no puede superar 72 caracteres'),
    telefono: z
        .string()
        .trim()
        .max(20, 'El telefono no puede superar 20 caracteres')
        .optional()
        .transform((v) => (v && v.length > 0 ? v : null))
});

export const loginSchema = z.object({
    correo: correoSchema,
    password: z.string().min(1, 'La contrasena es obligatoria').max(72)
});

export const updateUsuarioEstadoSchema = z.object({
    activo: booleanFlagSchema
});