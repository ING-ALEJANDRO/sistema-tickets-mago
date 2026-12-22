import { z } from 'zod';
import { booleanFlagSchema, correoSchema } from './common.js';

export const registerSchema = z.object({
    nombreCompleto: z
        .string()
        .trim()
        .min(3, 'El nombre debe tener al menos 3 caracteres')
        .max(120, 'El nombre no puede superar 120 caracteres')
        .refine((v) => !/^\d+$/.test(v), 'Ingresa un nombre completo válido'),
    correo: correoSchema,
    password: z
        .string()
        .min(8, 'La contraseña debe tener al menos 8 caracteres')
        .max(72, 'La contraseña no puede superar 72 caracteres')
        .regex(
            /^(?=.*[A-Za-z])(?=.*\d).{8,}$/,
            'La contraseña debe incluir al menos una letra y un número'
        ),
    telefono: z
        .string()
        .trim()
        .optional()
        .transform((v) => {
            if (!v) return null;
            const digits = v.replace(/\D/g, '');
            return digits.length > 0 ? digits : null;
        })
        .refine(
            (v) => v === null || /^\d{10}$/.test(v),
            'El teléfono debe contener exactamente 10 dígitos'
        )
});

export const loginSchema = z.object({
    correo: correoSchema,
    password: z.string().min(1, 'La contraseña es obligatoria').max(72)
});

export const updateUsuarioEstadoSchema = z.object({
    activo: booleanFlagSchema
});