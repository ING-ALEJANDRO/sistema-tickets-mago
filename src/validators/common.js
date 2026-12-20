import { z } from 'zod';

export const idParamSchema = z.object({
    id: z.coerce.number().int().positive('El ID debe ser un entero positivo')
});

export const folioParamSchema = z.object({
    folio: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^BOL-\d{8}-[A-F0-9]{8}$/, 'Formato de folio no valido')
});

export const correoSchema = z
    .string()
    .trim()
    .toLowerCase()
    .max(120, 'El correo no puede superar 120 caracteres')
    .pipe(z.email('Correo electronico no valido'));

export const positiveMoneySchema = z.coerce
    .number()
    .finite('Monto no valido')
    .positive('El monto debe ser mayor a 0')
    .refine(
        (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
        'El monto solo permite hasta 2 decimales'
    );

export const dateOnlySchema = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha invalida (formato esperado: YYYY-MM-DD)');

export const timeSchema = z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Hora invalida (formato esperado: HH:MM o HH:MM:SS)')
    .transform((v) => (v.length === 5 ? `${v}:00` : v));

export const booleanFlagSchema = z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((v) => v === true || v === 'true' || v === '1');