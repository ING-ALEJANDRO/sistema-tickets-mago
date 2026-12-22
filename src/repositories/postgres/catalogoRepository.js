import {
    mapAsiento,
    mapEventoResumen,
    mapHistorialPrecio,
    mapMetodoPago,
    mapRecinto,
    mapReporteReservacion,
    mapResumenEventoOcupacion,
    mapResumenMetodoPago,
    mapZona
} from '../../mappers/index.js';

export async function listarMetodosPago(pool) {
    const { rows } = await pool.query(
        'SELECT id, nombre_metodo, comision_porcentaje FROM operativa.metodos_pago ORDER BY id ASC'
    );
    return rows.map(mapMetodoPago);
}

export async function listarRecintos(pool) {
    const { rows } = await pool.query(
        'SELECT id, nombre, direccion, ciudad, capacidad_total FROM operativa.recintos ORDER BY id ASC'
    );
    return rows.map(mapRecinto);
}

export async function listarEventos(pool, { soloActivos = true } = {}) {
    const whereClause = soloActivos ? "WHERE e.estado = 'ACTIVO'" : '';
    const { rows } = await pool.query(`
        SELECT
            e.id,
            e.id_recinto,
            r.nombre AS recinto,
            r.ciudad,
            r.capacidad_total,
            e.titulo,
            e.descripcion,
            e.categoria,
            e.fecha_evento,
            e.hora_inicio,
            e.estado,
            e.imagen,
            e.creado_en,
            COUNT(DISTINCT z.id) AS total_zonas,
            COUNT(a.id) FILTER (WHERE a.estado = 'DISPONIBLE') AS asientos_disponibles
        FROM operativa.eventos e
        JOIN operativa.recintos r ON r.id = e.id_recinto
        LEFT JOIN operativa.zonas z ON z.id_evento = e.id
        LEFT JOIN operativa.asientos a ON a.id_zona = z.id
        ${whereClause}
        GROUP BY
            e.id, e.id_recinto, r.nombre, r.ciudad, r.capacidad_total,
            e.titulo, e.descripcion, e.categoria, e.fecha_evento,
            e.hora_inicio, e.estado, e.imagen, e.creado_en
        ORDER BY e.fecha_evento ASC, e.hora_inicio ASC, e.id ASC
    `);
    return rows.map(mapEventoResumen);
}

export async function obtenerEventoDetalle(pool, idEvento) {
    const { rows: eventoRows } = await pool.query(
        `
        SELECT
            e.id,
            e.id_recinto,
            r.nombre AS recinto,
            r.ciudad,
            r.capacidad_total,
            e.titulo,
            e.descripcion,
            e.categoria,
            e.fecha_evento,
            e.hora_inicio,
            e.estado,
            e.imagen,
            e.creado_en
        FROM operativa.eventos e
        JOIN operativa.recintos r ON r.id = e.id_recinto
        WHERE e.id = $1
        LIMIT 1
        `,
        [idEvento]
    );

    if (eventoRows.length === 0) return null;

    const { rows: zonasRows } = await pool.query(
        `
        SELECT
            z.id,
            z.id_evento,
            z.nombre_zona,
            z.precio_base,
            z.capacidad_zona,
            COUNT(a.id) FILTER (WHERE a.estado = 'DISPONIBLE') AS asientos_disponibles
        FROM operativa.zonas z
        LEFT JOIN operativa.asientos a ON a.id_zona = z.id
        WHERE z.id_evento = $1
        GROUP BY z.id, z.id_evento, z.nombre_zona, z.precio_base, z.capacidad_zona
        ORDER BY z.precio_base DESC, z.id ASC
        `,
        [idEvento]
    );

    const { rows: asientosRows } = await pool.query(
        `
        SELECT a.id, a.id_zona, a.fila, a.numero_asiento, a.estado
        FROM operativa.asientos a
        JOIN operativa.zonas z ON z.id = a.id_zona
        WHERE z.id_evento = $1
        ORDER BY a.id_zona ASC, a.fila ASC, a.numero_asiento ASC
        `,
        [idEvento]
    );

    const asientosPorZona = new Map();
    for (const row of asientosRows) {
        const mapped = mapAsiento(row);
        if (!asientosPorZona.has(mapped.idZona)) {
            asientosPorZona.set(mapped.idZona, []);
        }
        asientosPorZona.get(mapped.idZona).push(mapped);
    }

    const evento = mapEventoResumen(eventoRows[0]);
    evento.zonas = zonasRows.map((z) => {
        const mappedZona = mapZona(z);
        return { ...mappedZona, asientos: asientosPorZona.get(mappedZona.id) ?? [] };
    });
    evento.totalZonas = evento.zonas.length;
    evento.asientosDisponibles = evento.zonas.reduce((acc, z) => acc + z.asientosDisponibles, 0);

    return evento;
}

export async function listarReporteReservaciones(pool, filtros = {}) {
    const conditions = [];
    const params = [];

    if (filtros.idEvento) {
        params.push(filtros.idEvento);
        conditions.push(`id_evento = $${params.length}`);
    }
    if (filtros.idZona) {
        params.push(filtros.idZona);
        conditions.push(`id_zona = $${params.length}`);
    }
    if (filtros.estado) {
        params.push(filtros.estado);
        conditions.push(`estado = $${params.length}`);
    }
    if (filtros.fechaDesde) {
        params.push(filtros.fechaDesde);
        conditions.push(`(creado_en AT TIME ZONE 'UTC')::DATE >= $${params.length}::DATE`);
    }
    if (filtros.fechaHasta) {
        params.push(filtros.fechaHasta);
        conditions.push(`(creado_en AT TIME ZONE 'UTC')::DATE <= $${params.length}::DATE`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
        `SELECT * FROM operativa.v_reporte_reservaciones ${whereClause} ORDER BY creado_en DESC, id DESC`,
        params
    );
    return rows.map(mapReporteReservacion);
}

export async function obtenerResumenEventosOcupacion(pool) {
    const { rows } = await pool.query(
        'SELECT * FROM operativa.v_resumen_eventos_ocupacion ORDER BY fecha_evento ASC, id_evento ASC'
    );
    return rows.map(mapResumenEventoOcupacion);
}

export async function obtenerResumenMetodosPago(pool) {
    const { rows } = await pool.query(
        'SELECT * FROM operativa.v_resumen_metodos_pago ORDER BY id_metodo ASC'
    );
    return rows.map(mapResumenMetodoPago);
}

export async function listarHistorialPrecios(pool, filtros = {}) {
    const conditions = [];
    const params = [];

    if (filtros.idEvento) {
        params.push(filtros.idEvento);
        conditions.push(`e.id = $${params.length}`);
    }
    if (filtros.idZona) {
        params.push(filtros.idZona);
        conditions.push(`hp.id_zona = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
        `
        SELECT
            hp.id,
            hp.id_zona,
            z.nombre_zona,
            e.id AS id_evento,
            e.titulo AS evento,
            hp.precio_anterior,
            hp.precio_nuevo,
            hp.usuario_bd,
            hp.usuario_app,
            hp.fecha_cambio
        FROM auditoria.historial_precios hp
        JOIN operativa.zonas z ON z.id = hp.id_zona
        JOIN operativa.eventos e ON e.id = z.id_evento
        ${whereClause}
        ORDER BY hp.fecha_cambio DESC, hp.id DESC
        `,
        params
    );
    return rows.map(mapHistorialPrecio);
}