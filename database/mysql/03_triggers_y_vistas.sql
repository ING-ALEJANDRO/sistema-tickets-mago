-- ============================================================================
-- MySQL 8+ | Script 03: Funciones de calculo, Triggers y Vistas
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

USE db_boletaje_operativa;

DELIMITER $$

-- ----------------------------------------------------------------------------
-- FUNCIONES ESCALARES DE CALCULO FINANCIERO (paridad exacta al centavo)
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS fn_calcular_comision$$
CREATE FUNCTION fn_calcular_comision(
    p_precio_base  DECIMAL(10,2),
    p_comision_pct DECIMAL(5,2)
)
RETURNS DECIMAL(10,2)
DETERMINISTIC
NO SQL
BEGIN
    RETURN ROUND(p_precio_base * (p_comision_pct / 100.00), 2);
END$$

DROP FUNCTION IF EXISTS fn_calcular_iva$$
CREATE FUNCTION fn_calcular_iva(
    p_precio_base DECIMAL(10,2),
    p_comision    DECIMAL(10,2)
)
RETURNS DECIMAL(10,2)
DETERMINISTIC
NO SQL
BEGIN
    RETURN ROUND((p_precio_base + p_comision) * 0.16, 2);
END$$

DROP FUNCTION IF EXISTS fn_calcular_cargo_servicio$$
CREATE FUNCTION fn_calcular_cargo_servicio(
    p_precio_base  DECIMAL(10,2),
    p_comision_pct DECIMAL(5,2)
)
RETURNS DECIMAL(10,2)
DETERMINISTIC
NO SQL
BEGIN
    DECLARE v_comision DECIMAL(10,2);
    DECLARE v_iva      DECIMAL(10,2);

    SET v_comision = fn_calcular_comision(p_precio_base, p_comision_pct);
    SET v_iva      = fn_calcular_iva(p_precio_base, v_comision);

    RETURN v_comision + v_iva;
END$$

-- ----------------------------------------------------------------------------
-- TRIGGERS DE INTEGRIDAD, DISPONIBILIDAD Y AUDITORIA
-- ----------------------------------------------------------------------------

-- 1. BEFORE INSERT zonas: valida capacidad total del recinto e inicia disp. en 0
DROP TRIGGER IF EXISTS trg_zonas_before_insert_capacidad$$
CREATE TRIGGER trg_zonas_before_insert_capacidad
BEFORE INSERT ON zonas
FOR EACH ROW
BEGIN
    DECLARE v_cap_recinto INT UNSIGNED;
    DECLARE v_cap_actual  INT UNSIGNED;

    SELECT r.capacidad_total
      INTO v_cap_recinto
      FROM eventos e
      JOIN recintos r ON r.id = e.id_recinto
     WHERE e.id = NEW.id_evento;

    IF v_cap_recinto IS NOT NULL THEN
        SELECT COALESCE(SUM(capacidad_zona), 0)
          INTO v_cap_actual
          FROM zonas
         WHERE id_evento = NEW.id_evento;

        IF (v_cap_actual + NEW.capacidad_zona) > v_cap_recinto THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'La capacidad acumulada de zonas excede la capacidad del recinto.';
        END IF;
    END IF;

    -- Toda zona nueva nace sin asientos creados aun
    SET NEW.asientos_disponibles = 0;
END$$

-- 2. BEFORE UPDATE zonas: valida reglas solo si cambia capacidad o evento
DROP TRIGGER IF EXISTS trg_zonas_before_update_reglas$$
CREATE TRIGGER trg_zonas_before_update_reglas
BEFORE UPDATE ON zonas
FOR EACH ROW
BEGIN
    DECLARE v_cap_recinto      INT UNSIGNED;
    DECLARE v_cap_otras_zonas  INT UNSIGNED;
    DECLARE v_asientos_creados INT UNSIGNED;

    IF NEW.capacidad_zona <> OLD.capacidad_zona OR NEW.id_evento <> OLD.id_evento THEN
        SELECT COUNT(*)
          INTO v_asientos_creados
          FROM asientos
         WHERE id_zona = OLD.id;

        IF NEW.capacidad_zona < v_asientos_creados THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'La capacidad de zona no puede ser menor a los asientos ya creados.';
        END IF;

        SELECT r.capacidad_total
          INTO v_cap_recinto
          FROM eventos e
          JOIN recintos r ON r.id = e.id_recinto
         WHERE e.id = NEW.id_evento;

        IF v_cap_recinto IS NOT NULL THEN
            SELECT COALESCE(SUM(capacidad_zona), 0)
              INTO v_cap_otras_zonas
              FROM zonas
             WHERE id_evento = NEW.id_evento
               AND id <> OLD.id;

            IF (v_cap_otras_zonas + NEW.capacidad_zona) > v_cap_recinto THEN
                SIGNAL SQLSTATE '45000'
                    SET MESSAGE_TEXT = 'La capacidad acumulada de zonas excede la capacidad del recinto.';
            END IF;
        END IF;
    END IF;
END$$

-- 3. AFTER UPDATE zonas: bitacora automatica de cambios de tarifa
DROP TRIGGER IF EXISTS trg_zonas_after_update_precio$$
CREATE TRIGGER trg_zonas_after_update_precio
AFTER UPDATE ON zonas
FOR EACH ROW
BEGIN
    IF OLD.precio_base <> NEW.precio_base THEN
        INSERT INTO historial_precios (
            id_zona, precio_anterior, precio_nuevo, usuario_bd, usuario_app
        ) VALUES (
            NEW.id,
            OLD.precio_base,
            NEW.precio_base,
            USER(),
            NULLIF(TRIM(@usuario_app), '')
        );
    END IF;
END$$

-- 4. BEFORE INSERT asientos: impide exceder capacidad_zona
DROP TRIGGER IF EXISTS trg_asientos_before_insert_capacidad$$
CREATE TRIGGER trg_asientos_before_insert_capacidad
BEFORE INSERT ON asientos
FOR EACH ROW
BEGIN
    DECLARE v_cap_zona          INT UNSIGNED;
    DECLARE v_asientos_actuales INT UNSIGNED;

    SELECT capacidad_zona
      INTO v_cap_zona
      FROM zonas
     WHERE id = NEW.id_zona;

    IF v_cap_zona IS NOT NULL THEN
        SELECT COUNT(*)
          INTO v_asientos_actuales
          FROM asientos
         WHERE id_zona = NEW.id_zona;

        IF v_asientos_actuales >= v_cap_zona THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'La zona ya alcanzo su capacidad maxima de asientos.';
        END IF;
    END IF;
END$$

-- 5. AFTER INSERT asientos: mantiene asientos_disponibles por delta atomico
DROP TRIGGER IF EXISTS trg_asientos_after_insert_disp$$
CREATE TRIGGER trg_asientos_after_insert_disp
AFTER INSERT ON asientos
FOR EACH ROW
BEGIN
    IF NEW.estado = 'DISPONIBLE' THEN
        UPDATE zonas
           SET asientos_disponibles = asientos_disponibles + 1
         WHERE id = NEW.id_zona;
    END IF;
END$$

-- 6. AFTER UPDATE asientos: sincroniza asientos_disponibles ante venta,
-- cancelacion o bloqueo administrativo sin riesgo de deadlock
DROP TRIGGER IF EXISTS trg_asientos_after_update_disp$$
CREATE TRIGGER trg_asientos_after_update_disp
AFTER UPDATE ON asientos
FOR EACH ROW
BEGIN
    IF OLD.id_zona = NEW.id_zona THEN
        IF OLD.estado = 'DISPONIBLE' AND NEW.estado <> 'DISPONIBLE' THEN
            UPDATE zonas
               SET asientos_disponibles = asientos_disponibles - 1
             WHERE id = NEW.id_zona
               AND asientos_disponibles > 0;
        ELSEIF OLD.estado <> 'DISPONIBLE' AND NEW.estado = 'DISPONIBLE' THEN
            UPDATE zonas
               SET asientos_disponibles = LEAST(capacidad_zona, asientos_disponibles + 1)
             WHERE id = NEW.id_zona;
        END IF;
    ELSE
        IF OLD.estado = 'DISPONIBLE' THEN
            UPDATE zonas
               SET asientos_disponibles = asientos_disponibles - 1
             WHERE id = OLD.id_zona
               AND asientos_disponibles > 0;
        END IF;
        IF NEW.estado = 'DISPONIBLE' THEN
            UPDATE zonas
               SET asientos_disponibles = LEAST(capacidad_zona, asientos_disponibles + 1)
             WHERE id = NEW.id_zona;
        END IF;
    END IF;
END$$

-- 7. BEFORE UPDATE reservaciones: protege transicion de estados y motivo
DROP TRIGGER IF EXISTS trg_reservaciones_before_update_estado$$
CREATE TRIGGER trg_reservaciones_before_update_estado
BEFORE UPDATE ON reservaciones
FOR EACH ROW
BEGIN
    IF OLD.estado = 'CANCELADA' AND NEW.estado <> 'CANCELADA' THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'No se puede reactivar una reservacion cancelada.';
    END IF;

    IF NEW.estado = 'CANCELADA' THEN
        IF TRIM(COALESCE(NEW.motivo_cancelacion, '')) = '' THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'El motivo de cancelacion es obligatorio.';
        END IF;
        IF NEW.fecha_cancelacion IS NULL THEN
            SET NEW.fecha_cancelacion = UTC_TIMESTAMP();
        END IF;
    END IF;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- VISTAS DE REPORTES Y DASHBOARD (3 vistas)
-- ----------------------------------------------------------------------------

-- Vista 1: Reporte detallado filtrable (RF-07)
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_reporte_reservaciones AS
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
FROM reservaciones r
JOIN usuarios u      ON u.id = r.id_usuario
JOIN asientos a      ON a.id = r.id_asiento
JOIN zonas z         ON z.id = a.id_zona
JOIN eventos e       ON e.id = z.id_evento
JOIN metodos_pago mp ON mp.id = r.id_metodo;

-- Vista 2: Ocupacion e ingresos por evento (incluye eventos sin zonas via LEFT JOIN)
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_resumen_eventos_ocupacion AS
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
        FROM reservaciones r
        JOIN asientos a2 ON a2.id = r.id_asiento
        JOIN zonas z2    ON z2.id = a2.id_zona
        WHERE z2.id_evento = e.id AND r.estado = 'PAGADA'
    ), 0.00)                                                              AS ingresos_totales
FROM eventos e
JOIN recintos rec    ON rec.id = e.id_recinto
LEFT JOIN zonas z    ON z.id_evento = e.id
LEFT JOIN asientos a ON a.id_zona = z.id
GROUP BY
    e.id, e.titulo, e.categoria, e.fecha_evento, e.hora_inicio, e.estado,
    rec.nombre, rec.ciudad, rec.capacidad_total;

-- Vista 3: Resumen financiero por metodo de pago
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_resumen_metodos_pago AS
SELECT
    mp.id                                            AS id_metodo,
    mp.nombre_metodo,
    mp.comision_porcentaje,
    COUNT(r.id)                                      AS total_reservaciones_pagadas,
    COALESCE(SUM(r.subtotal), 0.00)                  AS suma_subtotales,
    COALESCE(SUM(r.cargo_servicio), 0.00)            AS suma_cargos_servicio,
    COALESCE(SUM(r.total_pagar), 0.00)               AS suma_total_pagado,
    ROUND(COALESCE(AVG(r.total_pagar), 0.00), 2)     AS ticket_promedio
FROM metodos_pago mp
LEFT JOIN reservaciones r
       ON r.id_metodo = mp.id AND r.estado = 'PAGADA'
GROUP BY mp.id, mp.nombre_metodo, mp.comision_porcentaje;