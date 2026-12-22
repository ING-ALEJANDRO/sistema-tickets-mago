import { toDateOnly, toIsoUtc } from '../utils/dates.js';

const toNum = (v) => (v === null || v === undefined ? 0 : Number(v));
const toNullableNum = (v) => (v === null || v === undefined ? null : Number(v));
const toBool = (v) => v === true || v === 1 || v === '1';

export function mapUsuarioAuth(row) {
    if (!row) return null;
    return {
        id: Number(row.id),
        idRol: Number(row.id_rol),
        rol: row.nombre_rol,
        nombreCompleto: row.nombre_completo,
        correo: row.correo,
        telefono: row.telefono ?? null,
        activo: toBool(row.activo),
        creadoEn: toIsoUtc(row.creado_en),
        passwordHash: row.password_hash,
        sessionId: row.session_id ?? null
    };
}

export function mapUsuarioPublico(row) {
    if (!row) return null;
    return {
        id: Number(row.id),
        idRol: Number(row.id_rol),
        rol: row.nombre_rol ?? null,
        nombreCompleto: row.nombre_completo,
        correo: row.correo,
        telefono: row.telefono ?? null,
        activo: toBool(row.activo),
        creadoEn: toIsoUtc(row.creado_en)
    };
}

export function mapRecinto(row) {
    return {
        id: Number(row.id),
        nombre: row.nombre,
        direccion: row.direccion,
        ciudad: row.ciudad,
        capacidadTotal: Number(row.capacidad_total)
    };
}

export function mapEventoResumen(row) {
    return {
        id: Number(row.id),
        idRecinto: Number(row.id_recinto),
        recinto: row.recinto,
        ciudad: row.ciudad,
        capacidadTotal: Number(row.capacidad_total),
        titulo: row.titulo,
        descripcion: row.descripcion ?? null,
        categoria: row.categoria,
        fechaEvento: toDateOnly(row.fecha_evento),
        horaInicio: String(row.hora_inicio).slice(0, 8),
        estado: row.estado,
        imagen: row.imagen ?? null,
        totalZonas: Number(row.total_zonas ?? 0),
        asientosDisponibles: Number(row.asientos_disponibles ?? 0),
        creadoEn: toIsoUtc(row.creado_en)
    };
}

export function mapZona(row) {
    return {
        id: Number(row.id),
        idEvento: Number(row.id_evento),
        nombreZona: row.nombre_zona,
        precioBase: toNum(row.precio_base),
        capacidadZona: Number(row.capacidad_zona),
        asientosDisponibles: Number(row.asientos_disponibles ?? 0)
    };
}

export function mapAsiento(row) {
    return {
        id: Number(row.id),
        idZona: Number(row.id_zona),
        fila: row.fila,
        numeroAsiento: Number(row.numero_asiento),
        etiqueta: `${row.fila}${row.numero_asiento}`,
        estado: row.estado
    };
}

export function mapMetodoPago(row) {
    return {
        id: Number(row.id),
        nombreMetodo: row.nombre_metodo,
        comisionPorcentaje: toNum(row.comision_porcentaje)
    };
}

export function mapReservacionCliente(row) {
    return {
        id: Number(row.id),
        folio: row.folio,
        idEvento: Number(row.id_evento),
        evento: row.evento,
        fechaEvento: toDateOnly(row.fecha_evento),
        horaInicio: String(row.hora_inicio).slice(0, 8),
        recinto: row.recinto,
        zona: row.zona,
        fila: row.fila,
        numeroAsiento: Number(row.numero_asiento),
        asiento: `${row.fila}${row.numero_asiento}`,
        metodoPago: row.metodo_pago,
        subtotal: toNum(row.subtotal),
        cargoServicio: toNum(row.cargo_servicio),
        totalPagar: toNum(row.total_pagar),
        referencia: row.referencia ?? null,
        estado: row.estado,
        motivoCancelacion: row.motivo_cancelacion ?? null,
        fechaCancelacion: toIsoUtc(row.fecha_cancelacion),
        creadoEn: toIsoUtc(row.creado_en)
    };
}

export function mapReporteReservacion(row) {
    return {
        id: Number(row.id),
        folio: row.folio,
        idUsuario: Number(row.id_usuario),
        cliente: row.cliente,
        correoCliente: row.correo_cliente,
        idEvento: Number(row.id_evento),
        evento: row.evento,
        fechaEvento: toDateOnly(row.fecha_evento),
        idZona: Number(row.id_zona),
        zona: row.zona,
        idAsiento: Number(row.id_asiento),
        fila: row.fila,
        numeroAsiento: Number(row.numero_asiento),
        asiento: `${row.fila}${row.numero_asiento}`,
        idMetodo: Number(row.id_metodo),
        metodoPago: row.metodo_pago,
        subtotal: toNum(row.subtotal),
        cargoServicio: toNum(row.cargo_servicio),
        totalPagar: toNum(row.total_pagar),
        referencia: row.referencia ?? null,
        estado: row.estado,
        motivoCancelacion: row.motivo_cancelacion ?? null,
        fechaCancelacion: toIsoUtc(row.fecha_cancelacion),
        creadoEn: toIsoUtc(row.creado_en)
    };
}

export function mapResumenEventoOcupacion(row) {
    return {
        idEvento: Number(row.id_evento),
        evento: row.evento,
        categoria: row.categoria,
        fechaEvento: toDateOnly(row.fecha_evento),
        horaInicio: String(row.hora_inicio).slice(0, 8),
        estadoEvento: row.estado_evento,
        recinto: row.recinto,
        ciudad: row.ciudad,
        capacidadTotal: Number(row.capacidad_total),
        totalZonas: Number(row.total_zonas),
        asientosCreados: Number(row.asientos_creados),
        asientosDisponibles: Number(row.asientos_disponibles),
        asientosVendidos: Number(row.asientos_vendidos),
        asientosBloqueados: Number(row.asientos_bloqueados),
        porcentajeOcupacion: toNum(row.porcentaje_ocupacion),
        ingresosTotales: toNum(row.ingresos_totales)
    };
}

export function mapResumenMetodoPago(row) {
    return {
        idMetodo: Number(row.id_metodo),
        nombreMetodo: row.nombre_metodo,
        comisionPorcentaje: toNum(row.comision_porcentaje),
        totalReservacionesPagadas: Number(row.total_reservaciones_pagadas),
        sumaSubtotales: toNum(row.suma_subtotales),
        sumaCargosServicio: toNum(row.suma_cargos_servicio),
        sumaTotalPagado: toNum(row.suma_total_pagado),
        ticketPromedio: toNum(row.ticket_promedio)
    };
}

export function mapHistorialPrecio(row) {
    return {
        id: Number(row.id),
        idZona: Number(row.id_zona),
        zona: row.nombre_zona,
        idEvento: Number(row.id_evento),
        evento: row.evento,
        precioAnterior: toNum(row.precio_anterior),
        precioNuevo: toNum(row.precio_nuevo),
        usuarioBd: row.usuario_bd,
        usuarioApp: row.usuario_app ?? null,
        fechaCambio: toIsoUtc(row.fecha_cambio)
    };
}

export function mapOutboxItem(row) {
    return {
        id: Number(row.id),
        entidad: row.entidad,
        idReferencia: Number(row.id_referencia),
        estado: row.estado,
        intentos: Number(row.intentos),
        ultimoError: row.ultimo_error ?? null,
        creadoEn: toIsoUtc(row.creado_en),
        sincronizadoEn: toIsoUtc(row.sincronizado_en)
    };
}

export function mapCotizacion(row) {
    if (!row) return null;
    const subtotal = toNum(row.precio_base);
    const comision = toNum(row.comision);
    const iva = toNum(row.iva);
    const cargoServicio = toNum(row.cargo_servicio);
    return {
        idZona: Number(row.id_zona),
        zona: row.nombre_zona,
        idMetodo: Number(row.id_metodo),
        metodoPago: row.nombre_metodo,
        comisionPorcentaje: toNum(row.comision_porcentaje),
        subtotal,
        comision,
        iva,
        cargoServicio,
        totalPagar: Number((subtotal + cargoServicio).toFixed(2))
    };
}

export function mapCompraIndividualOut(row) {
    return {
        exito: toBool(row.exito),
        mensaje: row.mensaje,
        folio: row.folio ?? null,
        idReservacion: toNullableNum(row.id_reservacion),
        subtotal: toNullableNum(row.subtotal),
        cargoServicio: toNullableNum(row.cargo_servicio),
        totalPagar: toNullableNum(row.total_pagar),
        creadoEn: toIsoUtc(row.creado_en)
    };
}

export function mapCancelacionOut(row) {
    return {
        exito: toBool(row.exito),
        mensaje: row.mensaje,
        montoReembolsado: toNullableNum(row.monto_reembolsado),
        fechaCancelacion: toIsoUtc(row.fecha_cancelacion)
    };
}