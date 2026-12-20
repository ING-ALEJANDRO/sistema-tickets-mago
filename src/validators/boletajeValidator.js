import { z } from 'zod';

export const cotizarCompraSchema = z.object({
    idZona: z.coerce.number().int().positive(),
    idMetodo: z.coerce.number().int().positive()
});

export const comprarAsientoSchema = z.object({
    idAsiento: z.coerce.number().int().positive(),
    idMetodo: z.coerce.number().int().positive()
});

export const comprarAsientosLoteSchema = z.object({
    idsAsientos: z
        .array(z.coerce.number().int().positive())
        .min(1, 'Debes seleccionar al menos 1 asiento')
        .max(10, 'Maximo 10 asientos por compra')
        .refine(
            (ids) => new Set(ids).size === ids.length,
            'No puedes repetir el mismo asiento en la solicitud'
        ),
    idMetodo: z.coerce.number().int().positive()
});

export const cancelarReservacionSchema = z.object({
    motivo: z
        .string()
        .trim()
        .min(5, 'El motivo debe tener al menos 5 caracteres')
        .max(500, 'El motivo no puede superar 500 caracteres')
});