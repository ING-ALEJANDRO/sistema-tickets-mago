-- ============================================================================
-- MySQL 8+ | Script 05: Procedimientos de reconciliacion Failover (PG -> MySQL)
-- No escriben en pendientes_sync_pg para evitar ciclos infinitos de replica.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

USE db_boletaje_operativa;

DELIMITER $$

-- ----------------------------------------------------------------------------
-- 1. Reconciliar compra realizada durante failover en PostgreSQL
--    Empareja por folio (UNIQUE) y detecta conflictos de sobreventa.
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_sync_reservacion_failover$$
CREATE PROCEDURE sp_sync_reservacion_failover(
    IN  p_folio          VARCHAR(25),
    IN  p_id_usuario     INT UNSIGNED,
    IN  p_id_asiento     INT UNSIGNED,
    IN  p_id_metodo      INT UNSIGNED,
    IN  p_subtotal       DECIMAL(10,2),
    IN  p_cargo_servicio DECIMAL(10,2),
    IN  p_total_pagar    DECIMAL(10,2),
    IN  p_referencia     VARCHAR(60),
    IN  p_creado_en      DATETIME,
    OUT p_estado_sync    VARCHAR(30),
    OUT p_mensaje        VARCHAR(200)
)
proc_sync_res: BEGIN
    DECLARE v_existente       INT UNSIGNED;
    DECLARE v_id_zona         INT UNSIGNED;
    DECLARE v_estado_asiento  VARCHAR(20);
    DECLARE v_asientos_disp   INT UNSIGNED;
    DECLARE v_folio_conflicto VARCHAR(25);
    DECLARE v_errno           INT DEFAULT 0;
    DECLARE v_sqlstate        CHAR(5) DEFAULT '00000';
    DECLARE v_err_msg         TEXT DEFAULT '';

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        GET DIAGNOSTICS CONDITION 1
            v_errno    = MYSQL_ERRNO,
            v_sqlstate = RETURNED_SQLSTATE,
            v_err_msg  = MESSAGE_TEXT;
        ROLLBACK;
        SET p_estado_sync = 'ERROR';
        SET p_mensaje     = LEFT(CONCAT('Error sync MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 200);
    END;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT id INTO v_existente
      FROM reservaciones
     WHERE folio = p_folio
     LIMIT 1
       FOR UPDATE;

    IF v_existente IS NOT NULL THEN
        COMMIT;
        SET p_estado_sync = 'YA_SINCRONIZADO';
        SET p_mensaje     = CONCAT('Folio ya existente en MySQL: ', p_folio);
        LEAVE proc_sync_res;
    END IF;

    SELECT a.id_zona, a.estado, z.asientos_disponibles
      INTO v_id_zona, v_estado_asiento, v_asientos_disp
      FROM asientos a
      JOIN zonas z ON z.id = a.id_zona
     WHERE a.id = p_id_asiento
       FOR UPDATE OF a;

    IF v_id_zona IS NULL THEN
        ROLLBACK;
        SET p_estado_sync = 'ERROR';
        SET p_mensaje     = CONCAT('El asiento ', p_id_asiento, ' no existe en MySQL.');
        LEAVE proc_sync_res;
    END IF;

    SELECT folio INTO v_folio_conflicto
      FROM reservaciones
     WHERE id_asiento = p_id_asiento
       AND estado = 'PAGADA'
     LIMIT 1
       FOR UPDATE;

    IF v_folio_conflicto IS NOT NULL THEN
        ROLLBACK;
        SET p_estado_sync = 'CONFLICTO';
        SET p_mensaje     = CONCAT('Conflicto: asiento ', p_id_asiento, ' ya pagado con folio ', v_folio_conflicto);
        LEAVE proc_sync_res;
    END IF;

    IF v_estado_asiento <> 'DISPONIBLE' THEN
        ROLLBACK;
        SET p_estado_sync = 'CONFLICTO';
        SET p_mensaje     = CONCAT('Conflicto: asiento ', p_id_asiento, ' tiene estado ', v_estado_asiento, ' en MySQL.');
        LEAVE proc_sync_res;
    END IF;

    IF v_asientos_disp = 0 THEN
        ROLLBACK;
        SET p_estado_sync = 'CONFLICTO';
        SET p_mensaje     = CONCAT('Conflicto: zona sin disponibilidad registrada para asiento ', p_id_asiento);
        LEAVE proc_sync_res;
    END IF;

    -- El trigger trg_asientos_after_update_disp decrementa zonas.asientos_disponibles
    UPDATE asientos
       SET estado = 'VENDIDO'
     WHERE id = p_id_asiento;

    INSERT INTO reservaciones (
        folio, id_usuario, id_asiento, id_metodo,
        subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
    ) VALUES (
        p_folio, p_id_usuario, p_id_asiento, p_id_metodo,
        p_subtotal, p_cargo_servicio, p_total_pagar, p_referencia, 'PAGADA',
        COALESCE(p_creado_en, UTC_TIMESTAMP())
    );

    COMMIT;
    SET p_estado_sync = 'SINCRONIZADO';
    SET p_mensaje     = CONCAT('Compra sincronizada con exito. Folio: ', p_folio);
END$$

-- ----------------------------------------------------------------------------
-- 2. Reconciliar cancelacion + reembolso realizados durante failover en PG
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_sync_cancelacion_failover$$
CREATE PROCEDURE sp_sync_cancelacion_failover(
    IN  p_folio             VARCHAR(25),
    IN  p_id_asiento        INT UNSIGNED,
    IN  p_monto_reembolsado DECIMAL(10,2),
    IN  p_motivo            TEXT,
    IN  p_fecha_cancelacion DATETIME,
    OUT p_estado_sync       VARCHAR(30),
    OUT p_mensaje           VARCHAR(200)
)
proc_sync_canc: BEGIN
    DECLARE v_id_reservacion  INT UNSIGNED;
    DECLARE v_id_asiento_real INT UNSIGNED;
    DECLARE v_estado_res      VARCHAR(20);
    DECLARE v_total_pagar     DECIMAL(10,2);
    DECLARE v_reembolso_id    INT UNSIGNED;
    DECLARE v_motivo_final    TEXT;
    DECLARE v_fecha_final     DATETIME;
    DECLARE v_errno           INT DEFAULT 0;
    DECLARE v_sqlstate        CHAR(5) DEFAULT '00000';
    DECLARE v_err_msg         TEXT DEFAULT '';

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        GET DIAGNOSTICS CONDITION 1
            v_errno    = MYSQL_ERRNO,
            v_sqlstate = RETURNED_SQLSTATE,
            v_err_msg  = MESSAGE_TEXT;
        ROLLBACK;
        SET p_estado_sync = 'ERROR';
        SET p_mensaje     = LEFT(CONCAT('Error sync MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 200);
    END;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT id, id_asiento, estado, total_pagar
      INTO v_id_reservacion, v_id_asiento_real, v_estado_res, v_total_pagar
      FROM reservaciones
     WHERE folio = p_folio
     LIMIT 1
       FOR UPDATE;

    IF v_id_reservacion IS NULL THEN
        ROLLBACK;
        SET p_estado_sync = 'ERROR';
        SET p_mensaje     = CONCAT('El folio ', p_folio, ' no existe en MySQL.');
        LEAVE proc_sync_canc;
    END IF;

    IF p_id_asiento IS NOT NULL AND p_id_asiento <> v_id_asiento_real THEN
        ROLLBACK;
        SET p_estado_sync = 'CONFLICTO';
        SET p_mensaje     = CONCAT('Conflicto de asiento en folio ', p_folio, ': esperado ', v_id_asiento_real);
        LEAVE proc_sync_canc;
    END IF;

    IF v_estado_res = 'CANCELADA' THEN
        COMMIT;
        SET p_estado_sync = 'YA_SINCRONIZADO';
        SET p_mensaje     = CONCAT('La reservacion ', p_folio, ' ya estaba cancelada en MySQL.');
        LEAVE proc_sync_canc;
    END IF;

    SET v_motivo_final = COALESCE(NULLIF(TRIM(p_motivo), ''), 'Cancelacion sincronizada desde failover');
    SET v_fecha_final  = COALESCE(p_fecha_cancelacion, UTC_TIMESTAMP());

    -- Bloquea el asiento real de la reservacion; el trigger libera disponibilidad
    SELECT id INTO v_id_asiento_real
      FROM asientos
     WHERE id = v_id_asiento_real
       FOR UPDATE;

    UPDATE reservaciones
       SET estado = 'CANCELADA',
           motivo_cancelacion = v_motivo_final,
           fecha_cancelacion = v_fecha_final
     WHERE id = v_id_reservacion;

    UPDATE asientos
       SET estado = 'DISPONIBLE'
     WHERE id = v_id_asiento_real;

    SELECT id INTO v_reembolso_id
      FROM reembolsos
     WHERE id_reservacion = v_id_reservacion
     LIMIT 1;

    IF v_reembolso_id IS NULL THEN
        INSERT INTO reembolsos (
            id_reservacion, folio_reservacion, monto_reembolsado, motivo, estado, creado_en
        ) VALUES (
            v_id_reservacion,
            p_folio,
            COALESCE(p_monto_reembolsado, v_total_pagar),
            v_motivo_final,
            'PROCESADO',
            v_fecha_final
        );
    END IF;

    COMMIT;
    SET p_estado_sync = 'SINCRONIZADO';
    SET p_mensaje     = CONCAT('Cancelacion y reembolso sincronizados. Folio: ', p_folio);
END$$

DELIMITER ;