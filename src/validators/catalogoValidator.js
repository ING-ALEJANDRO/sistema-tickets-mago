import { z } from 'zod';
import { dateOnlySchema, positiveMoneySchema, timeSchema } from './common.js';

export const EVENTO_ESTADOS = ['PROGRAMADO', 'ACTIVO', 'CANCELADO', 'FINALIZADO'];

export const recintoSchema = z.object({
    nombre: z.string().trim().min(2).max(120),
    direccion: z.string().trim().min(4).max(200),
    ciudad: z.string().trim().min(2).max(80),
    capacidadTotal: z.coerce.number().int().positive().max(100000)
});

export const eventoSchema = z.object({
    idRecinto: z.coerce.number().int().positive(),
    titulo: z.string().trim().min(3).max(150),
    descripcion: z
        .string()
        .trim()
        .max(2000)
        .optional()
        .transform((v) => (v && v.length > 0 ? v : null)),
    categoria: z.string().trim().min(2).max(50),
    fechaEvento: dateOnlySchema,
    horaInicio: timeSchema,
    estado: z.enum(EVENTO_ESTADOS).default('PROGRAMADO'),
    imagen: z
        .string()
        .trim()
        .max(255)
        .regex(/^(uploads\/)?[a-zA-Z0-9._-]+\.(jpe?g|png|webp)$/i, 'Nombre de imagen no válido')
        .nullable()
        .optional()
        .transform((v) => (v && v.length > 0 ? v : null))
});

export const crearZonaSchema = z.object({
    idEvento: z.coerce.number().int().positive(),
    nombreZona: z.string().trim().min(1).max(60),
    precioBase: positiveMoneySchema,
    fila: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{1,5}$/, 'La fila debe tener de 1 a 5 caracteres alfanumericos'),
    cantidadAsientos: z.coerce.number().int().min(1).max(200)
});

export const actualizarZonaSchema = z.object({
    nombreZona: z.string().trim().min(1).max(60),
    precioBase: positiveMoneySchema,
    capacidadZona: z.coerce.number().int().positive().max(100000)
});

export const cambiarEstadoAsientoSchema = z.object({
    estado: z.enum(['DISPONIBLE', 'BLOQUEADO'])
});

export const filtrosEventosQuerySchema = z.object({
    todos: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => v === 'true')
});

export const filtrosReporteQuerySchema = z.object({
    idEvento: z.coerce.number().int().positive().optional(),
    idZona: z.coerce.number().int().positive().optional(),
    estado: z.enum(['PAGADA', 'CANCELADA']).optional(),
    fechaDesde: dateOnlySchema.optional(),
    fechaHasta: dateOnlySchema.optional()
});

export const filtrosHistorialPreciosQuerySchema = z.object({
    idEvento: z.coerce.number().int().positive().optional(),
    idZona: z.coerce.number().int().positive().optional()
});

export const filtrosColaSyncQuerySchema = z.object({
    estado: z.enum(['PENDIENTE', 'SINCRONIZADO', 'ERROR', 'CONFLICTO']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50)
});


