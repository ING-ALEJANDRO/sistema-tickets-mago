import { mapUsuarioAuth, mapUsuarioPublico } from '../../mappers/index.js';

export async function buscarPorCorreo(pool, correo) {
    const { rows } = await pool.query(
        'SELECT * FROM operativa.sp_obtener_usuario_por_correo($1)',
        [correo]
    );
    return rows.length > 0 ? mapUsuarioAuth(rows[0]) : null;
}

export async function listarUsuarios(pool) {
    const { rows } = await pool.query(`
        SELECT
            u.id,
            u.id_rol,
            r.nombre_rol,
            u.nombre_completo,
            u.correo,
            u.telefono,
            u.activo,
            u.creado_en
        FROM operativa.usuarios u
        JOIN operativa.roles_app r ON r.id = u.id_rol
        ORDER BY u.id ASC
    `);
    return rows.map(mapUsuarioPublico);
}

export async function actualizarSessionId(pool, idUsuario, sessionId) {
    await pool.query(
        'UPDATE operativa.usuarios SET session_id = $1 WHERE id = $2',
        [sessionId, idUsuario]
    );
}