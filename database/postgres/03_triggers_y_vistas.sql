 -- ============================================================================
-- PostgreSQL 15+ | Script 03: Funciones de calculo, Triggers y Vistas
-- ============================================================================

SET client_encoding TO 'UTF8';
SET TIME ZONE 'UTC';

-- ----------------------------------------------------------------------------
-- FUNCIONES ESCALARES DE CALCULO FINANCIERO (paridad exacta al centavo)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION operativa.fn_calcular_comision(
    p_precio_base  NUMERIC,
    p_comision_pct NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = operativa, pg_temp
AS $$
BEGIN
    RETURN ROUND(p_precio_base * (p_comision_pct / 100.00), 2)::NUMERIC(10,2);
END;
$$;

CREATE OR REPLACE FUNCTION operativa.fn_calcular_iva(
    p_precio_base NUMERIC,
    p_comision    NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = operativa, pg_temp
AS $$
BEGIN
    RETURN ROUND((p_precio_base + p_comision) * 0.16, 2)::NUMERIC(10,2);
END;
$$;

CREATE OR REPLACE FUNCTION operativa.fn_calcular_cargo_servicio(
    p_precio_base  NUMERIC,
    p_comision_pct NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_comision NUMERIC(10,2);
    v_iva      NUMERIC(10,2);
BEGIN
    v_comision := operativa.fn_calcular_comision(p_precio_base, p_comision_pct);
    v_iva      := operativa.fn_calcular_iva(p_precio_base, v_comision);
    RETURN (v_comision + v_iva)::NUMERIC(10,2);
END;
$$;

-- ----------------------------------------------------------------------------
-- TRIGGERS DE INTEGRIDAD Y AUDITORIA (4 triggers activos)
-- ----------------------------------------------------------------------------

-- 1. BEFORE INSERT OR UPDATE zonas: valida capacidad total del recinto
CREATE OR REPLACE FUNCTION operativa.fn_validar_capacidad_zona()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_cap_recinto      INT;
    v_cap_otras_zonas  INT;
    v_asientos_creados INT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.capacidad_zona = OLD.capacidad_zona AND NEW.id_evento = OLD.id_evento THEN
            RETURN NEW;
        END IF;

        SELECT COUNT(*)
          INTO v_asientos_creados
          FROM operativa.asientos
         WHERE id_zona = OLD.id;

        IF NEW.capacidad_zona < v_asientos_creados THEN
            RAISE EXCEPTION 'La capacidad de zona no puede ser menor a los asientos ya creados.';
        END IF;

        SELECT COALESCE(SUM(z.capacidad_zona), 0)
          INTO v_cap_otras_zonas
          FROM operativa.zonas z
         WHERE z.id_evento = NEW.id_evento
           AND z.id <> OLD.id;
    ELSE
        SELECT COALESCE(SUM(z.capacidad_zona), 0)
          INTO v_cap_otras_zonas
          FROM operativa.zonas z
         WHERE z.id_evento = NEW.id_evento;
    END IF;

    SELECT r.capacidad_total
      INTO v_cap_recinto
      FROM operativa.eventos e
      JOIN operativa.recintos r ON r.id = e.id_recinto
     WHERE e.id = NEW.id_evento;

    IF v_cap_recinto IS NOT NULL AND (v_cap_otras_zonas + NEW.capacidad_zona) > v_cap_recinto THEN
        RAISE EXCEPTION 'La capacidad acumulada de zonas excede la capacidad del recinto.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zonas_before_capacidad ON operativa.zonas;
CREATE TRIGGER trg_zonas_before_capacidad
    BEFORE INSERT OR UPDATE OF capacidad_zona, id_evento ON operativa.zonas
    FOR EACH ROW
    EXECUTE FUNCTION operativa.fn_validar_capacidad_zona();

-- 2. AFTER UPDATE precio_base en zonas: bitacora automatica inmutable
CREATE OR REPLACE FUNCTION auditoria.fn_log_cambio_precio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, auditoria, pg_temp
AS $$
BEGIN
    IF OLD.precio_base IS DISTINCT FROM NEW.precio_base THEN
        INSERT INTO auditoria.historial_precios (
            id_zona, precio_anterior, precio_nuevo, usuario_bd, usuario_app
        ) VALUES (
            NEW.id,
            OLD.precio_base,
            NEW.precio_base,
            SESSION_USER,
            NULLIF(BTRIM(current_setting('app.usuario_app', TRUE)), '')
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zonas_after_update_precio ON operativa.zonas;
CREATE TRIGGER trg_zonas_after_update_precio
    AFTER UPDATE OF precio_base ON operativa.zonas
    FOR EACH ROW
    EXECUTE FUNCTION auditoria.fn_log_cambio_precio();

-- 3. BEFORE INSERT OR UPDATE asientos: impide exceder capacidad_zona
CREATE OR REPLACE FUNCTION operativa.fn_validar_capacidad_asiento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_cap_zona          INT;
    v_asientos_actuales INT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.id_zona = OLD.id_zona THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT capacidad_zona
      INTO v_cap_zona
      FROM operativa.zonas
     WHERE id = NEW.id_zona;

    IF v_cap_zona IS NOT NULL THEN
        SELECT COUNT(*)
          INTO v_asientos_actuales
          FROM operativa.asientos
         WHERE id_zona = NEW.id_zona;

        IF v_asientos_actuales >= v_cap_zona THEN
            RAISE EXCEPTION 'La zona ya alcanzo su capacidad maxima de asientos.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_asientos_before_capacidad ON operativa.asientos;
CREATE TRIGGER trg_asientos_before_capacidad
    BEFORE INSERT OR UPDATE OF id_zona ON operativa.asientos
    FOR EACH ROW
    EXECUTE FUNCTION operativa.fn_validar_capacidad_asiento();

-- 4. BEFORE UPDATE reservaciones: protege transicion de estados y motivo
CREATE OR REPLACE FUNCTION operativa.fn_validar_transicion_reservacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = operativa, pg_temp
AS $$
BEGIN
    IF OLD.estado = 'CANCELADA' AND NEW.estado <> 'CANCELADA' THEN
        RAISE EXCEPTION 'No se puede reactivar una reservacion cancelada.';
    END IF;

    IF NEW.estado = 'CANCELADA' THEN
        IF BTRIM(COALESCE(NEW.motivo_cancelacion, '')) = '' THEN
            RAISE EXCEPTION 'El motivo de cancelacion es obligatorio.';
        END IF;
        IF NEW.fecha_cancelacion IS NULL THEN
            NEW.fecha_cancelacion := NOW();
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservaciones_before_update_estado ON operativa.reservaciones;
CREATE TRIGGER trg_reservaciones_before_update_estado
    BEFORE UPDATE ON operativa.reservaciones
    FOR EACH ROW
    EXECUTE FUNCTION operativa.fn_validar_transicion_reservacion();

-- ----------------------------------------------------------------------------
-- VISTAS DE REPORTES Y DASHBOARD (3 vistas, paridad exacta con MySQL)
-- security_invoker = true aplica privilegios del rol conectado (PG 15+)
-- ----------------------------------------------------------------------------

-- Vista 1: Reporte detallado filtrable (RF-07)
CREATE OR REPLACE VIEW operativa.v_reporte_reservaciones
WITH (security_invoker = true) AS
SELECT
    r.id,
    r.folio,
    r.id_usuario,
    u.nombre_completo AS cliente,
    u.correo          AS correo_cliente,
    e.id              AS id_evento,
    e.titulo          AS evento,
    e.fecha_evento,
    z.id              AS id_zona,
    z.nombre_zona     AS zona,
    a.id              AS id_asiento,
    a.fila,
    a.numero_asiento,
    mp.id             AS id_metodo,
    mp.nombre_metodo  AS metodo_pago,
    r.subtotal,
    r.cargo_servicio,
    r.total_pagar,
    r.referencia,
    r.estado,
    r.motivo_cancelacion,
    r.fecha_cancelacion,
    r.creado_en
FROM operativa.reservaciones r
JOIN operativa.usuarios u      ON u.id = r.id_usuario
JOIN operativa.asientos a      ON a.id = r.id_asiento
JOIN operativa.zonas z         ON z.id = a.id_zona
JOIN operativa.eventos e       ON e.id = z.id_evento
JOIN operativa.metodos_pago mp ON mp.id = r.id_metodo;

-- Vista 2: Ocupacion e ingresos por evento (incluye eventos sin zonas)
CREATE OR REPLACE VIEW operativa.v_resumen_eventos_ocupacion
WITH (security_invoker = true) AS
SELECT
    e.id                                                                  AS id_evento,
    e.titulo                                                              AS evento,
    e.categoria,
    e.fecha_evento,
    e.hora_inicio,
    e.estado                                                              AS estado_evento,
    rec.nombre                                                            AS recinto,
    rec.ciudad,
    rec.capacidad_total,
    COUNT(DISTINCT z.id)                                                  AS total_zonas,
    COUNT(DISTINCT a.id)                                                  AS asientos_creados,
    COALESCE(SUM(CASE WHEN a.estado = 'DISPONIBLE' THEN 1 ELSE 0 END), 0) AS asientos_disponibles,
    COALESCE(SUM(CASE WHEN a.estado = 'VENDIDO' THEN 1 ELSE 0 END), 0)    AS asientos_vendidos,
    COALESCE(SUM(CASE WHEN a.estado = 'BLOQUEADO' THEN 1 ELSE 0 END), 0)  AS asientos_bloqueados,
    ROUND(
        CASE
            WHEN COUNT(DISTINCT a.id) = 0 THEN 0.00
            ELSE (SUM(CASE WHEN a.estado = 'VENDIDO' THEN 1 ELSE 0 END) * 100.00) / COUNT(DISTINCT a.id)
        END,
        2
    )                                                                     AS porcentaje_ocupacion,
    COALESCE((
        SELECT SUM(r.total_pagar)
        FROM operativa.reservaciones r
        JOIN operativa.asientos a2 ON a2.id = r.id_asiento
        JOIN operativa.zonas z2    ON z2.id = a2.id_zona
        WHERE z2.id_evento = e.id AND r.estado = 'PAGADA'
    ), 0.00)                                                              AS ingresos_totales
FROM operativa.eventos e
JOIN operativa.recintos rec    ON rec.id = e.id_recinto
LEFT JOIN operativa.zonas z    ON z.id_evento = e.id
LEFT JOIN operativa.asientos a ON a.id_zona = z.id
GROUP BY
    e.id, e.titulo, e.categoria, e.fecha_evento, e.hora_inicio, e.estado,
    rec.nombre, rec.ciudad, rec.capacidad_total;

-- Vista 3: Resumen financiero por metodo de pago
CREATE OR REPLACE VIEW operativa.v_resumen_metodos_pago
WITH (security_invoker = true) AS
SELECT
    mp.id                                        AS id_metodo,
    mp.nombre_metodo,
    mp.comision_porcentaje,
    COUNT(r.id)                                  AS total_reservaciones_pagadas,
    COALESCE(SUM(r.subtotal), 0.00)              AS suma_subtotales,
    COALESCE(SUM(r.cargo_servicio), 0.00)        AS suma_cargos_servicio,
    COALESCE(SUM(r.total_pagar), 0.00)           AS suma_total_pagado,
    ROUND(COALESCE(AVG(r.total_pagar), 0.00), 2) AS ticket_promedio
FROM operativa.metodos_pago mp
LEFT JOIN operativa.reservaciones r
       ON r.id_metodo = mp.id AND r.estado = 'PAGADA'
GROUP BY mp.id, mp.nombre_metodo, mp.comision_porcentaje;