import { mapUsuarioAuth, mapUsuarioPublico } from '../../mappers/index.js';

export async function buscarPorCorreo(pool, correo) {
    const [resultSets] = await pool.query('CALL sp_obtener_usuario_por_correo(?)', [correo]);
    const rows = resultSets?.[0] ?? [];
    return rows.length > 0 ? mapUsuarioAuth(rows[0]) : null;
}

export async function registrarCliente(pool, { nombreCompleto, correo, passwordHash, telefono }) {
    const conn = await pool.getConnection();
    try {
        await conn.query(
            'CALL sp_registrar_cliente(?, ?, ?, ?, @p_exito, @p_mensaje, @p_id_usuario)',
            [nombreCompleto, correo, passwordHash, telefono ?? null]
        );
        const [[out]] = await conn.query(
            'SELECT @p_exito AS exito, @p_mensaje AS mensaje, @p_id_usuario AS id_usuario'
        );
        return {
            exito: out.exito === 1 || out.exito === true,
            mensaje: out.mensaje,
            idUsuario: out.id_usuario ? Number(out.id_usuario) : null
        };
    } finally {
        conn.release();
    }
}

export async function listarUsuarios(pool) {
    const [rows] = await pool.query(`
        SELECT
            u.id,
            u.id_rol,
            r.nombre_rol,
            u.nombre_completo,
            u.correo,
            u.telefono,
            u.activo,
            u.creado_en
        FROM usuarios u
        JOIN roles_app r ON r.id = u.id_rol
        ORDER BY u.id ASC
    `);
    return rows.map(mapUsuarioPublico);
}

export async function actualizarSessionId(pool, idUsuario, sessionId) {
    await pool.execute(
        'UPDATE usuarios SET session_id = ? WHERE id = ?',
        [sessionId, idUsuario]
    );
}