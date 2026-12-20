-- ============================================================================
-- MySQL 8+ | Script 06: Roles de grupo, permisos minimos y usuarios tecnicos
-- IMPORTANTE: Reemplazar las contrasenas de ejemplo por valores seguros en .env
-- ============================================================================

SET NAMES utf8mb4;

-- 1. Roles de grupo
CREATE ROLE IF NOT EXISTS 'rol_admin', 'rol_cliente', 'rol_auditor';

-- 2. Privilegios para rol_admin
-- historial_precios queda en solo lectura para proteger la auditoria inmutable
GRANT SELECT ON db_boletaje_operativa.roles_app TO 'rol_admin';
GRANT SELECT ON db_boletaje_operativa.historial_precios TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.usuarios TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.recintos TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.eventos TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.zonas TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.asientos TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.metodos_pago TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.reservaciones TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE ON db_boletaje_operativa.reembolsos TO 'rol_admin';
GRANT SELECT, INSERT, UPDATE, DELETE ON db_boletaje_operativa.pendientes_sync_pg TO 'rol_admin';

GRANT SELECT ON db_boletaje_operativa.v_reporte_reservaciones TO 'rol_admin';
GRANT SELECT ON db_boletaje_operativa.v_resumen_eventos_ocupacion TO 'rol_admin';
GRANT SELECT ON db_boletaje_operativa.v_resumen_metodos_pago TO 'rol_admin';

GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_comision TO 'rol_admin';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_iva TO 'rol_admin';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_cargo_servicio TO 'rol_admin';

GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_obtener_usuario_por_correo TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_registrar_cliente TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_mis_reservaciones TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_comprar_asiento TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_comprar_asientos_lote TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_cancelar_reservacion TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_sync_reservacion_failover TO 'rol_admin';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_sync_cancelacion_failover TO 'rol_admin';

-- 3. Privilegios para rol_cliente (sin DML directo ni acceso global a usuarios/reservaciones)
GRANT SELECT ON db_boletaje_operativa.recintos TO 'rol_cliente';
GRANT SELECT ON db_boletaje_operativa.eventos TO 'rol_cliente';
GRANT SELECT ON db_boletaje_operativa.zonas TO 'rol_cliente';
GRANT SELECT ON db_boletaje_operativa.asientos TO 'rol_cliente';
GRANT SELECT ON db_boletaje_operativa.metodos_pago TO 'rol_cliente';

GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_comision TO 'rol_cliente';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_iva TO 'rol_cliente';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_cargo_servicio TO 'rol_cliente';

GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_obtener_usuario_por_correo TO 'rol_cliente';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_registrar_cliente TO 'rol_cliente';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_mis_reservaciones TO 'rol_cliente';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_comprar_asiento TO 'rol_cliente';
GRANT EXECUTE ON PROCEDURE db_boletaje_operativa.sp_comprar_asientos_lote TO 'rol_cliente';

-- 4. Privilegios para rol_auditor (solo lectura, omitiendo password_hash y payload)
GRANT SELECT ON db_boletaje_operativa.roles_app TO 'rol_auditor';
GRANT SELECT (id, id_rol, nombre_completo, correo, telefono, activo, creado_en)
    ON db_boletaje_operativa.usuarios TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.recintos TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.eventos TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.zonas TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.asientos TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.metodos_pago TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.reservaciones TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.reembolsos TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.historial_precios TO 'rol_auditor';
GRANT SELECT (id, entidad, id_referencia, estado, intentos, ultimo_error, creado_en, sincronizado_en)
    ON db_boletaje_operativa.pendientes_sync_pg TO 'rol_auditor';

GRANT SELECT ON db_boletaje_operativa.v_reporte_reservaciones TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.v_resumen_eventos_ocupacion TO 'rol_auditor';
GRANT SELECT ON db_boletaje_operativa.v_resumen_metodos_pago TO 'rol_auditor';

GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_comision TO 'rol_auditor';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_iva TO 'rol_auditor';
GRANT EXECUTE ON FUNCTION db_boletaje_operativa.fn_calcular_cargo_servicio TO 'rol_auditor';

-- 5. Usuarios tecnicos para los 3 pools de Node.js (cambiar contrasenas)
CREATE USER IF NOT EXISTS 'app_admin'@'%' IDENTIFIED BY 'Cambiar_Admin#2026!';
CREATE USER IF NOT EXISTS 'app_cliente'@'%' IDENTIFIED BY 'Cambiar_Cliente#2026!';
CREATE USER IF NOT EXISTS 'app_auditor'@'%' IDENTIFIED BY 'Cambiar_Auditor#2026!';

GRANT 'rol_admin' TO 'app_admin'@'%';
GRANT 'rol_cliente' TO 'app_cliente'@'%';
GRANT 'rol_auditor' TO 'app_auditor'@'%';

SET DEFAULT ROLE 'rol_admin' TO 'app_admin'@'%';
SET DEFAULT ROLE 'rol_cliente' TO 'app_cliente'@'%';
SET DEFAULT ROLE 'rol_auditor' TO 'app_auditor'@'%';

FLUSH PRIVILEGES;