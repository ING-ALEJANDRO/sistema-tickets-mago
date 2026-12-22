-- ============================================================================
-- PostgreSQL 15+ | Script 05: Roles NOLOGIN, permisos minimos y usuarios app
-- IMPORTANTE: Reemplazar las contrasenas de ejemplo por valores seguros en .env
-- ============================================================================

SET client_encoding TO 'UTF8';

-- 1. Roles de grupo (NOLOGIN)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rol_admin') THEN
        CREATE ROLE rol_admin NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rol_cliente') THEN
        CREATE ROLE rol_cliente NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rol_auditor') THEN
        CREATE ROLE rol_auditor NOLOGIN;
    END IF;
END
$$;

-- 2. Cierre total de privilegios heredados por defecto en PUBLIC
REVOKE ALL ON SCHEMA operativa, auditoria FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA operativa, auditoria FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA operativa, auditoria FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA operativa, auditoria FROM PUBLIC;

-- 3. Acceso a esquemas
GRANT USAGE ON SCHEMA operativa, auditoria TO rol_admin;
GRANT USAGE ON SCHEMA operativa TO rol_cliente;
GRANT USAGE ON SCHEMA operativa, auditoria TO rol_auditor;

-- 4. Privilegios para rol_admin
-- auditoria.historial_precios queda en solo lectura (el trigger SECURITY DEFINER inserta)
GRANT SELECT ON operativa.roles_app TO rol_admin;
GRANT SELECT, INSERT, UPDATE ON
    operativa.usuarios,
    operativa.recintos,
    operativa.eventos,
    operativa.zonas,
    operativa.asientos,
    operativa.metodos_pago,
    operativa.reservaciones,
    operativa.reembolsos
TO rol_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON operativa.pendientes_sync TO rol_admin;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA operativa TO rol_admin;
GRANT SELECT ON auditoria.historial_precios TO rol_admin;

GRANT SELECT ON
    operativa.v_reporte_reservaciones,
    operativa.v_resumen_eventos_ocupacion,
    operativa.v_resumen_metodos_pago
TO rol_admin;

GRANT EXECUTE ON FUNCTION
    operativa.fn_calcular_comision(NUMERIC, NUMERIC),
    operativa.fn_calcular_iva(NUMERIC, NUMERIC),
    operativa.fn_calcular_cargo_servicio(NUMERIC, NUMERIC),
    operativa.sp_obtener_usuario_por_correo(VARCHAR),
    operativa.sp_mis_reservaciones(INT),
    operativa.sp_comprar_asiento(INT, INT, INT, BOOLEAN),
    operativa.sp_comprar_asientos_lote(INT, INT[], INT, BOOLEAN),
    operativa.sp_cancelar_reservacion(VARCHAR, TEXT, BOOLEAN),
    operativa.sp_sync_usuario_desde_mysql(INT, INT, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, TIMESTAMPTZ),
    operativa.sp_sync_reservacion_desde_mysql(VARCHAR, INT, INT, INT, NUMERIC, NUMERIC, NUMERIC, VARCHAR, TIMESTAMPTZ),
    operativa.sp_sync_cancelacion_desde_mysql(VARCHAR, INT, NUMERIC, TEXT, TIMESTAMPTZ)
TO rol_admin;

-- 5. Privilegios para rol_cliente (sin DML directo ni acceso global a usuarios/reservaciones)
GRANT SELECT ON
    operativa.recintos,
    operativa.eventos,
    operativa.zonas,
    operativa.asientos,
    operativa.metodos_pago
TO rol_cliente;

GRANT EXECUTE ON FUNCTION
    operativa.fn_calcular_comision(NUMERIC, NUMERIC),
    operativa.fn_calcular_iva(NUMERIC, NUMERIC),
    operativa.fn_calcular_cargo_servicio(NUMERIC, NUMERIC),
    operativa.sp_obtener_usuario_por_correo(VARCHAR),
    operativa.sp_mis_reservaciones(INT),
    operativa.sp_comprar_asiento(INT, INT, INT, BOOLEAN),
    operativa.sp_comprar_asientos_lote(INT, INT[], INT, BOOLEAN)
TO rol_cliente;

-- 6. Privilegios para rol_auditor (solo lectura, omitiendo password_hash y payload)
GRANT SELECT ON
    operativa.roles_app,
    operativa.recintos,
    operativa.eventos,
    operativa.zonas,
    operativa.asientos,
    operativa.metodos_pago,
    operativa.reservaciones,
    operativa.reembolsos
TO rol_auditor;

GRANT SELECT (id, id_rol, nombre_completo, correo, telefono, activo, creado_en)
    ON operativa.usuarios TO rol_auditor;

GRANT SELECT (id, entidad, id_referencia, estado, intentos, ultimo_error, creado_en, sincronizado_en)
    ON operativa.pendientes_sync TO rol_auditor;

GRANT SELECT ON auditoria.historial_precios TO rol_auditor;

GRANT SELECT ON
    operativa.v_reporte_reservaciones,
    operativa.v_resumen_eventos_ocupacion,
    operativa.v_resumen_metodos_pago
TO rol_auditor;

GRANT EXECUTE ON FUNCTION
    operativa.fn_calcular_comision(NUMERIC, NUMERIC),
    operativa.fn_calcular_iva(NUMERIC, NUMERIC),
    operativa.fn_calcular_cargo_servicio(NUMERIC, NUMERIC)
TO rol_auditor;

-- 7. Usuarios tecnicos para los 3 pools de Node.js (cambiar contrasenas)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
        CREATE ROLE app_admin LOGIN INHERIT PASSWORD 'Cambiar_Admin#2026!';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_cliente') THEN
        CREATE ROLE app_cliente LOGIN INHERIT PASSWORD 'Cambiar_Cliente#2026!';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_auditor') THEN
        CREATE ROLE app_auditor LOGIN INHERIT PASSWORD 'Cambiar_Auditor#2026!';
    END IF;
END
$$;

GRANT rol_admin TO app_admin;
GRANT rol_cliente TO app_cliente;
GRANT rol_auditor TO app_auditor;

ALTER ROLE app_admin SET timezone = 'UTC';
ALTER ROLE app_cliente SET timezone = 'UTC';
ALTER ROLE app_auditor SET timezone = 'UTC';

