import { AppError } from '../../utils/AppError.js';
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

async function withReadCommittedTx(pool, fn) {
    const conn = await pool.getConnection();
    try {
        await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await conn.beginTransaction();
        const result = await fn(conn);
        await conn.commit();
        return result;
    } catch (err) {
        try {
            await conn.rollback();
        } catch {
            // La conexion pudo haberse perdido
        }
        throw err;
    } finally {
        conn.release();
    }
}

export async function listarMetodosPago(pool) {
    const [rows] = await pool.query(
        'SELECT id, nombre_metodo, comision_porcentaje FROM metodos_pago ORDER BY id ASC'
    );
    return rows.map(mapMetodoPago);
}

export async function listarRecintos(pool) {
    const [rows] = await pool.query(
        'SELECT id, nombre, direccion, ciudad, capacidad_total FROM recintos ORDER BY id ASC'
    );
    return rows.map(mapRecinto);
}

export async function listarEventos(pool, { soloActivos = true } = {}) {
    const whereClause = soloActivos ? "WHERE e.estado = 'ACTIVO'" : '';
    const [rows] = await pool.query(`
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
            COUNT(z.id) AS total_zonas,
            COALESCE(SUM(z.asientos_disponibles), 0) AS asientos_disponibles
        FROM eventos e
        JOIN recintos r ON r.id = e.id_recinto
        LEFT JOIN zonas z ON z.id_evento = e.id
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
    const [eventosRows] = await pool.query(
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
        FROM eventos e
        JOIN recintos r ON r.id = e.id_recinto
        WHERE e.id = ?
        LIMIT 1
        `,
        [idEvento]
    );

    if (eventosRows.length === 0) return null;

    const [zonasRows] = await pool.query(
        `
        SELECT id, id_evento, nombre_zona, precio_base, capacidad_zona, asientos_disponibles
        FROM zonas
        WHERE id_evento = ?
        ORDER BY precio_base DESC, id ASC
        `,
        [idEvento]
    );

    const [asientosRows] = await pool.query(
        `
        SELECT a.id, a.id_zona, a.fila, a.numero_asiento, a.estado
        FROM asientos a
        JOIN zonas z ON z.id = a.id_zona
        WHERE z.id_evento = ?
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

    const evento = mapEventoResumen(eventosRows[0]);
    evento.zonas = zonasRows.map((z) => {
        const mappedZona = mapZona(z);
        return { ...mappedZona, asientos: asientosPorZona.get(mappedZona.id) ?? [] };
    });
    evento.totalZonas = evento.zonas.length;
    evento.asientosDisponibles = evento.zonas.reduce((acc, z) => acc + z.asientosDisponibles, 0);

    return evento;
}

export async function crearRecinto(pool, { nombre, direccion, ciudad, capacidadTotal }) {
    return withReadCommittedTx(pool, async (conn) => {
        const [result] = await conn.query(
            'INSERT INTO recintos (nombre, direccion, ciudad, capacidad_total) VALUES (?, ?, ?, ?)',
            [nombre, direccion, ciudad, capacidadTotal]
        );
        const id = Number(result.insertId);
        const payload = { id, nombre, direccion, ciudad, capacidad_total: capacidadTotal };

        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['CREAR_RECINTO', id, JSON.stringify(payload)]
        );

        return {
            recinto: { id, nombre, direccion, ciudad, capacidadTotal },
            syncId: Number(syncRes.insertId)
        };
    });
}

export async function actualizarRecinto(pool, id, { nombre, direccion, ciudad, capacidadTotal }) {
    return withReadCommittedTx(pool, async (conn) => {
        const [actual] = await conn.query('SELECT id FROM recintos WHERE id = ? FOR UPDATE', [id]);
        if (actual.length === 0) {
            throw AppError.notFound(`No existe el recinto con ID ${id}.`);
        }

        await conn.query(
            'UPDATE recintos SET nombre = ?, direccion = ?, ciudad = ?, capacidad_total = ? WHERE id = ?',
            [nombre, direccion, ciudad, capacidadTotal, id]
        );

        const payload = { id, nombre, direccion, ciudad, capacidad_total: capacidadTotal };
        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['ACTUALIZAR_RECINTO', id, JSON.stringify(payload)]
        );

        return {
            recinto: { id, nombre, direccion, ciudad, capacidadTotal },
            syncId: Number(syncRes.insertId)
        };
    });
}

export async function crearEvento(pool, data) {
    return withReadCommittedTx(pool, async (conn) => {
        const [result] = await conn.query(
            `
            INSERT INTO eventos (id_recinto, titulo, descripcion, categoria, fecha_evento, hora_inicio, estado, imagen)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [
                data.idRecinto,
                data.titulo,
                data.descripcion ?? null,
                data.categoria,
                data.fechaEvento,
                data.horaInicio,
                data.estado,
                data.imagen ?? null
            ]
        );
        const id = Number(result.insertId);
        const payload = {
            id,
            id_recinto: data.idRecinto,
            titulo: data.titulo,
            descripcion: data.descripcion ?? null,
            categoria: data.categoria,
            fecha_evento: data.fechaEvento,
            hora_inicio: data.horaInicio,
            estado: data.estado,
            imagen: data.imagen ?? null
        };

        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['CREAR_EVENTO', id, JSON.stringify(payload)]
        );

        return { evento: { id, ...data }, syncId: Number(syncRes.insertId) };
    });
}

export async function actualizarEvento(pool, id, data) {
    return withReadCommittedTx(pool, async (conn) => {
        const [actual] = await conn.query('SELECT id FROM eventos WHERE id = ? FOR UPDATE', [id]);
        if (actual.length === 0) {
            throw AppError.notFound(`No existe el evento con ID ${id}.`);
        }

        await conn.query(
            `
            UPDATE eventos
               SET id_recinto = ?, titulo = ?, descripcion = ?, categoria = ?,
                   fecha_evento = ?, hora_inicio = ?, estado = ?, imagen = ?
             WHERE id = ?
            `,
            [
                data.idRecinto,
                data.titulo,
                data.descripcion ?? null,
                data.categoria,
                data.fechaEvento,
                data.horaInicio,
                data.estado,
                data.imagen ?? null,
                id
            ]
        );

        const payload = {
            id,
            id_recinto: data.idRecinto,
            titulo: data.titulo,
            descripcion: data.descripcion ?? null,
            categoria: data.categoria,
            fecha_evento: data.fechaEvento,
            hora_inicio: data.horaInicio,
            estado: data.estado,
            imagen: data.imagen ?? null
        };

        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['ACTUALIZAR_EVENTO', id, JSON.stringify(payload)]
        );

        return { evento: { id, ...data }, syncId: Number(syncRes.insertId) };
    });
}

export async function crearZonaConAsientos(
    pool,
    { idEvento, nombreZona, precioBase, fila, cantidadAsientos }
) {
    return withReadCommittedTx(pool, async (conn) => {
        const [zonaRes] = await conn.query(
            `
            INSERT INTO zonas (id_evento, nombre_zona, precio_base, capacidad_zona)
            VALUES (?, ?, ?, ?)
            `,
            [idEvento, nombreZona, precioBase, cantidadAsientos]
        );
        const idZona = Number(zonaRes.insertId);

        const valuePlaceholders = [];
        const params = [];
        for (let num = 1; num <= cantidadAsientos; num += 1) {
            valuePlaceholders.push('(?, ?, ?, ?)');
            params.push(idZona, fila, num, 'DISPONIBLE');
        }

        await conn.query(
            `INSERT INTO asientos (id_zona, fila, numero_asiento, estado) VALUES ${valuePlaceholders.join(', ')}`,
            params
        );

        const [asientosRows] = await conn.query(
            `
            SELECT id, id_zona, fila, numero_asiento, estado
            FROM asientos
            WHERE id_zona = ?
            ORDER BY numero_asiento ASC
            `,
            [idZona]
        );

        const payload = {
            zona: {
                id: idZona,
                id_evento: idEvento,
                nombre_zona: nombreZona,
                precio_base: precioBase,
                capacidad_zona: cantidadAsientos
            },
            asientos: asientosRows.map((a) => ({
                id: Number(a.id),
                id_zona: Number(a.id_zona),
                fila: a.fila,
                numero_asiento: Number(a.numero_asiento),
                estado: a.estado
            }))
        };

        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['CREAR_ZONA_ASIENTOS', idZona, JSON.stringify(payload)]
        );

        return {
            zona: {
                id: idZona,
                idEvento,
                nombreZona,
                precioBase,
                capacidadZona: cantidadAsientos,
                asientosDisponibles: cantidadAsientos,
                asientos: asientosRows.map(mapAsiento)
            },
            syncId: Number(syncRes.insertId)
        };
    });
}

export async function actualizarZona(pool, id, { nombreZona, precioBase, capacidadZona }, usuarioApp) {
    const conn = await pool.getConnection();
    try {
        await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await conn.beginTransaction();
        await conn.query('SET @usuario_app = ?', [usuarioApp ?? null]);

        const [actual] = await conn.query(
            'SELECT id, id_evento, nombre_zona, precio_base, capacidad_zona, asientos_disponibles FROM zonas WHERE id = ? FOR UPDATE',
            [id]
        );
        if (actual.length === 0) {
            throw AppError.notFound(`No existe la zona con ID ${id}.`);
        }

        await conn.query(
            'UPDATE zonas SET nombre_zona = ?, precio_base = ?, capacidad_zona = ? WHERE id = ?',
            [nombreZona, precioBase, capacidadZona, id]
        );

        const payload = {
            id,
            nombre_zona: nombreZona,
            precio_base: precioBase,
            capacidad_zona: capacidadZona,
            usuario_app: usuarioApp ?? null
        };

        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['ACTUALIZAR_ZONA', id, JSON.stringify(payload)]
        );

        await conn.commit();

        return {
            zona: {
                id,
                idEvento: Number(actual[0].id_evento),
                nombreZona,
                precioBase,
                capacidadZona,
                asientosDisponibles: Number(actual[0].asientos_disponibles)
            },
            syncId: Number(syncRes.insertId)
        };
    } catch (err) {
        try {
            await conn.rollback();
        } catch {
            // Ignorar si se corto el socket
        }
        throw err;
    } finally {
        try {
            await conn.query('SET @usuario_app = NULL');
        } catch {
            // Ignorar si se corto el socket
        }
        conn.release();
    }
}

export async function cambiarEstadoAsiento(pool, idAsiento, nuevoEstado) {
    return withReadCommittedTx(pool, async (conn) => {
        const [rows] = await conn.query(
            'SELECT id, id_zona, fila, numero_asiento, estado FROM asientos WHERE id = ? FOR UPDATE',
            [idAsiento]
        );
        if (rows.length === 0) {
            throw AppError.notFound(`No existe el asiento con ID ${idAsiento}.`);
        }
        if (rows[0].estado === 'VENDIDO') {
            throw AppError.conflict(
                'No se puede cambiar manualmente un asiento VENDIDO. Cancela la reservacion primero.'
            );
        }

        await conn.query('UPDATE asientos SET estado = ? WHERE id = ?', [nuevoEstado, idAsiento]);

        const payload = { id: idAsiento, estado: nuevoEstado };
        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['CAMBIAR_ESTADO_ASIENTO', idAsiento, JSON.stringify(payload)]
        );

        return {
            asiento: mapAsiento({ ...rows[0], estado: nuevoEstado }),
            syncId: Number(syncRes.insertId)
        };
    });
}

export async function actualizarEstadoUsuario(pool, idUsuario, activo) {
    return withReadCommittedTx(pool, async (conn) => {
        const [rows] = await conn.query(
            'SELECT id, correo, activo FROM usuarios WHERE id = ? FOR UPDATE',
            [idUsuario]
        );
        if (rows.length === 0) {
            throw AppError.notFound(`No existe el usuario con ID ${idUsuario}.`);
        }

        const flag = activo ? 1 : 0;
        await conn.query('UPDATE usuarios SET activo = ? WHERE id = ?', [flag, idUsuario]);

        const payload = { id: idUsuario, activo: Boolean(activo) };
        const [syncRes] = await conn.query(
            'INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload) VALUES (?, ?, ?)',
            ['ACTUALIZAR_ESTADO_USUARIO', idUsuario, JSON.stringify(payload)]
        );

        return {
            usuario: { id: idUsuario, correo: rows[0].correo, activo: Boolean(activo) },
            syncId: Number(syncRes.insertId)
        };
    });
}

export async function listarReporteReservaciones(pool, filtros = {}) {
    const conditions = [];
    const params = [];

    if (filtros.idEvento) {
        conditions.push('id_evento = ?');
        params.push(filtros.idEvento);
    }
    if (filtros.idZona) {
        conditions.push('id_zona = ?');
        params.push(filtros.idZona);
    }
    if (filtros.estado) {
        conditions.push('estado = ?');
        params.push(filtros.estado);
    }
    if (filtros.fechaDesde) {
        conditions.push('DATE(creado_en) >= ?');
        params.push(filtros.fechaDesde);
    }
    if (filtros.fechaHasta) {
        conditions.push('DATE(creado_en) <= ?');
        params.push(filtros.fechaHasta);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.query(
        `SELECT * FROM v_reporte_reservaciones ${whereClause} ORDER BY creado_en DESC, id DESC`,
        params
    );
    return rows.map(mapReporteReservacion);
}

export async function obtenerResumenEventosOcupacion(pool) {
    const [rows] = await pool.query(
        'SELECT * FROM v_resumen_eventos_ocupacion ORDER BY fecha_evento ASC, id_evento ASC'
    );
    return rows.map(mapResumenEventoOcupacion);
}

export async function obtenerResumenMetodosPago(pool) {
    const [rows] = await pool.query(
        'SELECT * FROM v_resumen_metodos_pago ORDER BY id_metodo ASC'
    );
    return rows.map(mapResumenMetodoPago);
}

export async function listarHistorialPrecios(pool, filtros = {}) {
    const conditions = [];
    const params = [];

    if (filtros.idEvento) {
        conditions.push('e.id = ?');
        params.push(filtros.idEvento);
    }
    if (filtros.idZona) {
        conditions.push('hp.id_zona = ?');
        params.push(filtros.idZona);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.query(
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
        FROM historial_precios hp
        JOIN zonas z ON z.id = hp.id_zona
        JOIN eventos e ON e.id = z.id_evento
        ${whereClause}
        ORDER BY hp.fecha_cambio DESC, hp.id DESC
        `,
        params
    );
    return rows.map(mapHistorialPrecio);
}