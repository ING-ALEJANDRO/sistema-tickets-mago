-- ============================================================================
-- MySQL 8+ | Script 04: Procedimientos almacenados operativos y de acceso
-- Aislamiento por transaccion: READ COMMITTED + SELECT ... FOR UPDATE OF a
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

USE db_boletaje_operativa;

DELIMITER $$

-- ----------------------------------------------------------------------------
-- 1. Obtener usuario por correo para autenticacion (evita SELECT global en usuarios)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_obtener_usuario_por_correo$$
CREATE PROCEDURE sp_obtener_usuario_por_correo(
    IN p_correo VARCHAR(120)
)
BEGIN
    SELECT
        u.id,
        u.id_rol,
        r.nombre_rol,
        u.nombre_completo,
        u.correo,
        u.password_hash,
        u.telefono,
        u.activo,
        u.creado_en,
        u.session_id
    FROM usuarios u
    JOIN roles_app r ON r.id = u.id_rol
    WHERE u.correo = LOWER(TRIM(p_correo))
    LIMIT 1;
END$$

-- ----------------------------------------------------------------------------
-- 2. Auto-registro publico seguro (fija rol CLIENTE y encola en Outbox PG)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_registrar_cliente$$
CREATE PROCEDURE sp_registrar_cliente(
    IN  p_nombre_completo VARCHAR(120),
    IN  p_correo          VARCHAR(120),
    IN  p_password_hash   VARCHAR(255),
    IN  p_telefono        VARCHAR(20),
    OUT p_exito           TINYINT(1),
    OUT p_mensaje         VARCHAR(200),
    OUT p_id_usuario      INT UNSIGNED
)
proc_registro: BEGIN
    DECLARE v_correo          VARCHAR(120);
    DECLARE v_nombre          VARCHAR(120);
    DECLARE v_telefono        VARCHAR(20);
    DECLARE v_id_rol_cliente  INT UNSIGNED;
    DECLARE v_existente       INT UNSIGNED;
    DECLARE v_ahora           DATETIME;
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
        SET p_exito      = 0;
        SET p_id_usuario = NULL;
        IF v_errno = 1062 THEN
            SET p_mensaje = 'El correo electronico ya esta registrado.';
        ELSE
            SET p_mensaje = LEFT(CONCAT('Error MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 200);
        END IF;
    END;

    SET v_correo   = LOWER(TRIM(COALESCE(p_correo, '')));
    SET v_nombre   = TRIM(COALESCE(p_nombre_completo, ''));
    SET v_telefono = NULLIF(TRIM(COALESCE(p_telefono, '')), '');

    IF v_nombre = '' OR v_correo = '' THEN
        SET p_exito      = 0;
        SET p_mensaje    = 'Nombre completo y correo son obligatorios.';
        SET p_id_usuario = NULL;
        LEAVE proc_registro;
    END IF;

    IF CHAR_LENGTH(TRIM(COALESCE(p_password_hash, ''))) < 20 THEN
        SET p_exito      = 0;
        SET p_mensaje    = 'Hash de contrasena invalido.';
        SET p_id_usuario = NULL;
        LEAVE proc_registro;
    END IF;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT id INTO v_id_rol_cliente
      FROM roles_app
     WHERE nombre_rol = 'CLIENTE'
     LIMIT 1;

    IF v_id_rol_cliente IS NULL THEN
        ROLLBACK;
        SET p_exito      = 0;
        SET p_mensaje    = 'No existe el rol CLIENTE en roles_app.';
        SET p_id_usuario = NULL;
        LEAVE proc_registro;
    END IF;

    SELECT id INTO v_existente
      FROM usuarios
     WHERE correo = v_correo
     LIMIT 1;

    IF v_existente IS NOT NULL THEN
        ROLLBACK;
        SET p_exito      = 0;
        SET p_mensaje    = 'El correo electronico ya esta registrado.';
        SET p_id_usuario = NULL;
        LEAVE proc_registro;
    END IF;

    SET v_ahora = UTC_TIMESTAMP();

    INSERT INTO usuarios (
        id_rol, nombre_completo, correo, password_hash, telefono, activo, creado_en
    ) VALUES (
        v_id_rol_cliente, v_nombre, v_correo, p_password_hash, v_telefono, 1, v_ahora
    );

    SET p_id_usuario = LAST_INSERT_ID();

    INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload)
    VALUES (
        'REGISTRO_USUARIO',
        p_id_usuario,
        JSON_OBJECT(
            'id', p_id_usuario,
            'id_rol', v_id_rol_cliente,
            'nombre_completo', v_nombre,
            'correo', v_correo,
            'password_hash', p_password_hash,
            'telefono', v_telefono,
            'activo', TRUE,
            'creado_en', DATE_FORMAT(v_ahora, '%Y-%m-%dT%H:%i:%sZ')
        )
    );

    COMMIT;
    SET p_exito   = 1;
    SET p_mensaje = 'Usuario cliente registrado correctamente.';
END$$

-- ----------------------------------------------------------------------------
-- 3. Consulta segura de reservaciones propias (anti-IDOR para rol_cliente)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_mis_reservaciones$$
CREATE PROCEDURE sp_mis_reservaciones(
    IN p_id_usuario INT UNSIGNED
)
BEGIN
    SELECT
        r.id,
        r.folio,
        e.id             AS id_evento,
        e.titulo         AS evento,
        e.fecha_evento,
        e.hora_inicio,
        rec.nombre       AS recinto,
        z.nombre_zona    AS zona,
        a.fila,
        a.numero_asiento,
        mp.nombre_metodo AS metodo_pago,
        r.subtotal,
        r.cargo_servicio,
        r.total_pagar,
        r.referencia,
        r.estado,
        r.motivo_cancelacion,
        r.fecha_cancelacion,
        r.creado_en
    FROM reservaciones r
    JOIN asientos a      ON a.id = r.id_asiento
    JOIN zonas z         ON z.id = a.id_zona
    JOIN eventos e       ON e.id = z.id_evento
    JOIN recintos rec    ON rec.id = e.id_recinto
    JOIN metodos_pago mp ON mp.id = r.id_metodo
    WHERE r.id_usuario = p_id_usuario
    ORDER BY r.creado_en DESC, r.id DESC;
END$$

-- ----------------------------------------------------------------------------
-- 4. Compra atomica de 1 asiento (con Outbox hacia PostgreSQL)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_comprar_asiento$$
CREATE PROCEDURE sp_comprar_asiento(
    IN  p_id_usuario     INT UNSIGNED,
    IN  p_id_asiento     INT UNSIGNED,
    IN  p_id_metodo      INT UNSIGNED,
    OUT p_exito          TINYINT(1),
    OUT p_mensaje        VARCHAR(200),
    OUT p_folio          VARCHAR(25),
    OUT p_id_reservacion INT UNSIGNED,
    OUT p_subtotal       DECIMAL(10,2),
    OUT p_cargo_servicio DECIMAL(10,2),
    OUT p_total_pagar    DECIMAL(10,2),
    OUT p_creado_en      DATETIME
)
proc_compra: BEGIN
    DECLARE v_usuario_activo  TINYINT(1);
    DECLARE v_estado_asiento  VARCHAR(20);
    DECLARE v_estado_evento   VARCHAR(20);
    DECLARE v_id_zona         INT UNSIGNED;
    DECLARE v_precio_base     DECIMAL(10,2);
    DECLARE v_asientos_disp   INT UNSIGNED;
    DECLARE v_folio_activo    VARCHAR(25);
    DECLARE v_comision_pct    DECIMAL(5,2);
    DECLARE v_comision        DECIMAL(10,2);
    DECLARE v_iva             DECIMAL(10,2);
    DECLARE v_cargo_servicio  DECIMAL(10,2);
    DECLARE v_total_pagar     DECIMAL(10,2);
    DECLARE v_folio           VARCHAR(25);
    DECLARE v_folio_existe    INT UNSIGNED;
    DECLARE v_intentos_folio  INT DEFAULT 0;
    DECLARE v_ahora           DATETIME;
    DECLARE v_id_reservacion  INT UNSIGNED;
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
        SET p_exito          = 0;
        SET p_mensaje        = LEFT(CONCAT('Error MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 200);
        SET p_folio          = NULL;
        SET p_id_reservacion = NULL;
        SET p_subtotal       = NULL;
        SET p_cargo_servicio = NULL;
        SET p_total_pagar    = NULL;
        SET p_creado_en      = NULL;
    END;

    SET p_exito          = 0;
    SET p_folio          = NULL;
    SET p_id_reservacion = NULL;
    SET p_subtotal       = NULL;
    SET p_cargo_servicio = NULL;
    SET p_total_pagar    = NULL;
    SET p_creado_en      = NULL;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT activo INTO v_usuario_activo
      FROM usuarios
     WHERE id = p_id_usuario
     LIMIT 1;

    IF v_usuario_activo IS NULL OR v_usuario_activo <> 1 THEN
        ROLLBACK;
        SET p_mensaje = 'Usuario no valido o inactivo.';
        LEAVE proc_compra;
    END IF;

    -- Bloqueo pesimista exclusivamente sobre la fila del asiento (OF a)
    SELECT a.estado, a.id_zona, z.precio_base, z.asientos_disponibles, e.estado
      INTO v_estado_asiento, v_id_zona, v_precio_base, v_asientos_disp, v_estado_evento
      FROM asientos a
      JOIN zonas z   ON z.id = a.id_zona
      JOIN eventos e ON e.id = z.id_evento
     WHERE a.id = p_id_asiento
       FOR UPDATE OF a;

    IF v_id_zona IS NULL THEN
        ROLLBACK;
        SET p_mensaje = 'El asiento solicitado no existe.';
        LEAVE proc_compra;
    END IF;

    IF v_estado_evento <> 'ACTIVO' THEN
        ROLLBACK;
        SET p_mensaje = CONCAT('El evento no esta activo para venta (estado actual: ', v_estado_evento, ').');
        LEAVE proc_compra;
    END IF;

    IF v_estado_asiento <> 'DISPONIBLE' THEN
        ROLLBACK;
        SET p_mensaje = CONCAT('El asiento no esta disponible (estado actual: ', v_estado_asiento, ').');
        LEAVE proc_compra;
    END IF;

    IF v_asientos_disp = 0 THEN
        ROLLBACK;
        SET p_mensaje = 'La zona no cuenta con disponibilidad registrada.';
        LEAVE proc_compra;
    END IF;

    SELECT folio INTO v_folio_activo
      FROM reservaciones
     WHERE id_asiento = p_id_asiento AND estado = 'PAGADA'
     LIMIT 1
       FOR UPDATE;

    IF v_folio_activo IS NOT NULL THEN
        ROLLBACK;
        SET p_mensaje = CONCAT('El asiento ya cuenta con una reservacion pagada (', v_folio_activo, ').');
        LEAVE proc_compra;
    END IF;

    SELECT comision_porcentaje
      INTO v_comision_pct
      FROM metodos_pago
     WHERE id = p_id_metodo
     LIMIT 1;

    IF v_comision_pct IS NULL THEN
        ROLLBACK;
        SET p_mensaje = 'Metodo de pago no valido.';
        LEAVE proc_compra;
    END IF;

    SET v_comision       = fn_calcular_comision(v_precio_base, v_comision_pct);
    SET v_iva            = fn_calcular_iva(v_precio_base, v_comision);
    SET v_cargo_servicio = v_comision + v_iva;
    SET v_total_pagar    = v_precio_base + v_cargo_servicio;
    SET v_ahora          = UTC_TIMESTAMP();

    -- Fecha del folio en UTC-6 (America/Mexico_City) sin requerir tablas tz
    REPEAT
        SET v_intentos_folio = v_intentos_folio + 1;
        SET v_folio = CONCAT(
            'BOL-',
            DATE_FORMAT(CONVERT_TZ(v_ahora, '+00:00', '-06:00'), '%Y%m%d'),
            '-',
            UPPER(HEX(RANDOM_BYTES(4)))
        );
        SET v_folio_existe = NULL;
        SELECT id INTO v_folio_existe
          FROM reservaciones
         WHERE folio = v_folio
         LIMIT 1;
    UNTIL v_folio_existe IS NULL OR v_intentos_folio >= 5 END REPEAT;

    IF v_folio_existe IS NOT NULL THEN
        ROLLBACK;
        SET p_mensaje = 'No fue posible generar un folio unico. Intente nuevamente.';
        LEAVE proc_compra;
    END IF;

    -- El trigger trg_asientos_after_update_disp decrementa zonas.asientos_disponibles
    UPDATE asientos
       SET estado = 'VENDIDO'
     WHERE id = p_id_asiento;

    INSERT INTO reservaciones (
        folio, id_usuario, id_asiento, id_metodo,
        subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
    ) VALUES (
        v_folio, p_id_usuario, p_id_asiento, p_id_metodo,
        v_precio_base, v_cargo_servicio, v_total_pagar, NULL, 'PAGADA', v_ahora
    );

    SET v_id_reservacion = LAST_INSERT_ID();

    INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload)
    VALUES (
        'COMPRA_ASIENTO',
        v_id_reservacion,
        JSON_OBJECT(
            'folio', v_folio,
            'id_usuario', p_id_usuario,
            'id_asiento', p_id_asiento,
            'id_metodo', p_id_metodo,
            'subtotal', v_precio_base,
            'cargo_servicio', v_cargo_servicio,
            'total_pagar', v_total_pagar,
            'referencia', NULL,
            'creado_en', DATE_FORMAT(v_ahora, '%Y-%m-%dT%H:%i:%sZ')
        )
    );

    COMMIT;

    SET p_exito          = 1;
    SET p_mensaje        = CONCAT('Compra confirmada. Folio: ', v_folio);
    SET p_folio          = v_folio;
    SET p_id_reservacion = v_id_reservacion;
    SET p_subtotal       = v_precio_base;
    SET p_cargo_servicio = v_cargo_servicio;
    SET p_total_pagar    = v_total_pagar;
    SET p_creado_en      = v_ahora;
END$$

-- ----------------------------------------------------------------------------
-- 5. Compra atomica por lote (varios asientos distintos del MISMO evento)
--    1 asiento = 1 reservacion = 1 folio. Ordena IDs ASC para evitar deadlocks.
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_comprar_asientos_lote$$
CREATE PROCEDURE sp_comprar_asientos_lote(
    IN  p_id_usuario   INT UNSIGNED,
    IN  p_ids_asientos JSON,
    IN  p_id_metodo    INT UNSIGNED,
    OUT p_exito        TINYINT(1),
    OUT p_mensaje      VARCHAR(255),
    OUT p_resultados   JSON
)
proc_lote: BEGIN
    DECLARE v_usuario_activo  TINYINT(1);
    DECLARE v_comision_pct    DECIMAL(5,2);
    DECLARE v_len_json        INT DEFAULT 0;
    DECLARE v_len_tabla       INT DEFAULT 0;
    DECLARE v_len_unicos      INT DEFAULT 0;
    DECLARE v_invalidos       INT DEFAULT 0;
    DECLARE v_idx             INT DEFAULT 0;
    DECLARE v_id_asiento      INT UNSIGNED;
    DECLARE v_id_evento_ref   INT UNSIGNED DEFAULT NULL;
    DECLARE v_id_evento       INT UNSIGNED;
    DECLARE v_estado_evento   VARCHAR(20);
    DECLARE v_estado_asiento  VARCHAR(20);
    DECLARE v_id_zona         INT UNSIGNED;
    DECLARE v_precio_base     DECIMAL(10,2);
    DECLARE v_asientos_disp   INT UNSIGNED;
    DECLARE v_folio_activo    VARCHAR(25);
    DECLARE v_comision        DECIMAL(10,2);
    DECLARE v_iva             DECIMAL(10,2);
    DECLARE v_cargo_servicio  DECIMAL(10,2);
    DECLARE v_total_pagar     DECIMAL(10,2);
    DECLARE v_folio           VARCHAR(25);
    DECLARE v_folio_existe    INT UNSIGNED;
    DECLARE v_intentos_folio  INT DEFAULT 0;
    DECLARE v_ahora           DATETIME;
    DECLARE v_id_reservacion  INT UNSIGNED;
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
        SET p_exito      = 0;
        SET p_mensaje    = LEFT(CONCAT('Error MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 255);
        SET p_resultados = NULL;
    END;

    SET p_exito      = 0;
    SET p_resultados = NULL;

    IF p_ids_asientos IS NULL OR JSON_TYPE(p_ids_asientos) <> 'ARRAY' THEN
        SET p_mensaje = 'La lista de asientos debe ser un arreglo JSON valido.';
        LEAVE proc_lote;
    END IF;

    SET v_len_json = JSON_LENGTH(p_ids_asientos);
    IF v_len_json < 1 OR v_len_json > 10 THEN
        SET p_mensaje = 'Debe seleccionar entre 1 y 10 asientos por compra.';
        LEAVE proc_lote;
    END IF;

    SELECT
        COUNT(*),
        COUNT(DISTINCT jt.id_asiento),
        SUM(CASE WHEN JSON_TYPE(jt.raw_val) <> 'INTEGER' OR jt.id_asiento IS NULL OR jt.id_asiento = 0 THEN 1 ELSE 0 END)
      INTO v_len_tabla, v_len_unicos, v_invalidos
      FROM JSON_TABLE(
          p_ids_asientos,
          '$[*]' COLUMNS (
              raw_val    JSON         PATH '$',
              id_asiento INT UNSIGNED PATH '$' NULL ON ERROR
          )
      ) AS jt;

    IF v_invalidos > 0 OR v_len_tabla <> v_len_unicos THEN
        SET p_mensaje = 'El arreglo de asientos contiene IDs invalidos o duplicados.';
        LEAVE proc_lote;
    END IF;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT activo INTO v_usuario_activo
      FROM usuarios
     WHERE id = p_id_usuario
     LIMIT 1;

    IF v_usuario_activo IS NULL OR v_usuario_activo <> 1 THEN
        ROLLBACK;
        SET p_mensaje = 'Usuario no valido o inactivo.';
        LEAVE proc_lote;
    END IF;

    SELECT comision_porcentaje
      INTO v_comision_pct
      FROM metodos_pago
     WHERE id = p_id_metodo
     LIMIT 1;

    IF v_comision_pct IS NULL THEN
        ROLLBACK;
        SET p_mensaje = 'Metodo de pago no valido.';
        LEAVE proc_lote;
    END IF;

    SET v_ahora      = UTC_TIMESTAMP();
    SET p_resultados = JSON_ARRAY();

    WHILE v_idx < v_len_json DO
        SELECT jt.id_asiento
          INTO v_id_asiento
          FROM JSON_TABLE(
              p_ids_asientos,
              '$[*]' COLUMNS (id_asiento INT UNSIGNED PATH '$')
          ) AS jt
         ORDER BY jt.id_asiento ASC
         LIMIT 1 OFFSET v_idx;

        SET v_id_zona        = NULL;
        SET v_estado_asiento = NULL;
        SET v_estado_evento  = NULL;
        SET v_id_evento      = NULL;
        SET v_precio_base    = NULL;
        SET v_asientos_disp  = NULL;

        SELECT a.estado, a.id_zona, z.precio_base, z.asientos_disponibles, z.id_evento, e.estado
          INTO v_estado_asiento, v_id_zona, v_precio_base, v_asientos_disp, v_id_evento, v_estado_evento
          FROM asientos a
          JOIN zonas z   ON z.id = a.id_zona
          JOIN eventos e ON e.id = z.id_evento
         WHERE a.id = v_id_asiento
           FOR UPDATE OF a;

        IF v_id_zona IS NULL THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = CONCAT('El asiento con ID ', v_id_asiento, ' no existe.');
            LEAVE proc_lote;
        END IF;

        IF v_id_evento_ref IS NULL THEN
            SET v_id_evento_ref = v_id_evento;
        ELSEIF v_id_evento <> v_id_evento_ref THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = 'Todos los asientos deben pertenecer al mismo evento.';
            LEAVE proc_lote;
        END IF;

        IF v_estado_evento <> 'ACTIVO' THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = CONCAT('El evento no esta activo para venta (estado actual: ', v_estado_evento, ').');
            LEAVE proc_lote;
        END IF;

        IF v_estado_asiento <> 'DISPONIBLE' THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = CONCAT('El asiento ', v_id_asiento, ' no esta disponible (estado actual: ', v_estado_asiento, ').');
            LEAVE proc_lote;
        END IF;

        IF v_asientos_disp = 0 THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = CONCAT('Sin disponibilidad en la zona del asiento ', v_id_asiento, '.');
            LEAVE proc_lote;
        END IF;

        SET v_folio_activo = NULL;
        SELECT folio INTO v_folio_activo
          FROM reservaciones
         WHERE id_asiento = v_id_asiento AND estado = 'PAGADA'
         LIMIT 1
           FOR UPDATE;

        IF v_folio_activo IS NOT NULL THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = CONCAT('El asiento ', v_id_asiento, ' ya tiene una reservacion pagada (', v_folio_activo, ').');
            LEAVE proc_lote;
        END IF;

        SET v_comision       = fn_calcular_comision(v_precio_base, v_comision_pct);
        SET v_iva            = fn_calcular_iva(v_precio_base, v_comision);
        SET v_cargo_servicio = v_comision + v_iva;
        SET v_total_pagar    = v_precio_base + v_cargo_servicio;
        SET v_intentos_folio = 0;

        REPEAT
            SET v_intentos_folio = v_intentos_folio + 1;
            SET v_folio = CONCAT(
                'BOL-',
                DATE_FORMAT(CONVERT_TZ(v_ahora, '+00:00', '-06:00'), '%Y%m%d'),
                '-',
                UPPER(HEX(RANDOM_BYTES(4)))
            );
            SET v_folio_existe = NULL;
            SELECT id INTO v_folio_existe
              FROM reservaciones
             WHERE folio = v_folio
             LIMIT 1;
        UNTIL v_folio_existe IS NULL OR v_intentos_folio >= 5 END REPEAT;

        IF v_folio_existe IS NOT NULL THEN
            ROLLBACK;
            SET p_resultados = NULL;
            SET p_mensaje    = 'No fue posible generar un folio unico. Intente nuevamente.';
            LEAVE proc_lote;
        END IF;

        UPDATE asientos
           SET estado = 'VENDIDO'
         WHERE id = v_id_asiento;

        INSERT INTO reservaciones (
            folio, id_usuario, id_asiento, id_metodo,
            subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
        ) VALUES (
            v_folio, p_id_usuario, v_id_asiento, p_id_metodo,
            v_precio_base, v_cargo_servicio, v_total_pagar, NULL, 'PAGADA', v_ahora
        );

        SET v_id_reservacion = LAST_INSERT_ID();

        INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload)
        VALUES (
            'COMPRA_ASIENTO',
            v_id_reservacion,
            JSON_OBJECT(
                'folio', v_folio,
                'id_usuario', p_id_usuario,
                'id_asiento', v_id_asiento,
                'id_metodo', p_id_metodo,
                'subtotal', v_precio_base,
                'cargo_servicio', v_cargo_servicio,
                'total_pagar', v_total_pagar,
                'referencia', NULL,
                'creado_en', DATE_FORMAT(v_ahora, '%Y-%m-%dT%H:%i:%sZ')
            )
        );

        SET p_resultados = JSON_ARRAY_APPEND(
            p_resultados,
            '$',
            JSON_OBJECT(
                'id_reservacion', v_id_reservacion,
                'folio', v_folio,
                'id_asiento', v_id_asiento,
                'subtotal', v_precio_base,
                'cargo_servicio', v_cargo_servicio,
                'total_pagar', v_total_pagar,
                'creado_en', DATE_FORMAT(v_ahora, '%Y-%m-%dT%H:%i:%sZ')
            )
        );

        SET v_idx = v_idx + 1;
    END WHILE;

    COMMIT;

    SET p_exito   = 1;
    SET p_mensaje = CONCAT('Compra confirmada por ', v_len_json, ' asiento(s).');
END$$

-- ----------------------------------------------------------------------------
-- 6. Cancelacion y reembolso atomico idempotente (solo rol_admin)
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS sp_cancelar_reservacion$$
CREATE PROCEDURE sp_cancelar_reservacion(
    IN  p_folio             VARCHAR(25),
    IN  p_motivo            TEXT,
    OUT p_exito             TINYINT(1),
    OUT p_mensaje           VARCHAR(200),
    OUT p_monto_reembolsado DECIMAL(10,2),
    OUT p_fecha_cancelacion DATETIME
)
proc_cancelar: BEGIN
    DECLARE v_id_reservacion INT UNSIGNED;
    DECLARE v_id_asiento     INT UNSIGNED;
    DECLARE v_estado         VARCHAR(20);
    DECLARE v_total_pagar    DECIMAL(10,2);
    DECLARE v_fecha_canc_ant DATETIME;
    DECLARE v_motivo_limpio  TEXT;
    DECLARE v_ahora          DATETIME;
    DECLARE v_errno          INT DEFAULT 0;
    DECLARE v_sqlstate       CHAR(5) DEFAULT '00000';
    DECLARE v_err_msg        TEXT DEFAULT '';

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        GET DIAGNOSTICS CONDITION 1
            v_errno    = MYSQL_ERRNO,
            v_sqlstate = RETURNED_SQLSTATE,
            v_err_msg  = MESSAGE_TEXT;
        ROLLBACK;
        SET p_exito             = 0;
        SET p_mensaje           = LEFT(CONCAT('Error MySQL [', v_errno, '/', v_sqlstate, ']: ', v_err_msg), 200);
        SET p_monto_reembolsado = NULL;
        SET p_fecha_cancelacion = NULL;
    END;

    SET p_exito             = 0;
    SET p_monto_reembolsado = NULL;
    SET p_fecha_cancelacion = NULL;
    SET v_motivo_limpio     = TRIM(COALESCE(p_motivo, ''));

    IF v_motivo_limpio = '' THEN
        SET p_mensaje = 'El motivo de cancelacion es obligatorio.';
        LEAVE proc_cancelar;
    END IF;

    SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
    START TRANSACTION;

    SELECT id, id_asiento, estado, total_pagar, fecha_cancelacion
      INTO v_id_reservacion, v_id_asiento, v_estado, v_total_pagar, v_fecha_canc_ant
      FROM reservaciones
     WHERE folio = p_folio
       FOR UPDATE;

    IF v_id_reservacion IS NULL THEN
        ROLLBACK;
        SET p_mensaje = CONCAT('No existe una reservacion con el folio ', p_folio);
        LEAVE proc_cancelar;
    END IF;

    IF v_estado = 'CANCELADA' THEN
        SELECT monto_reembolsado
          INTO p_monto_reembolsado
          FROM reembolsos
         WHERE id_reservacion = v_id_reservacion
         LIMIT 1;
        COMMIT;
        SET p_exito             = 1;
        SET p_mensaje           = CONCAT('La reservacion ', p_folio, ' ya estaba cancelada previamente.');
        SET p_fecha_cancelacion = v_fecha_canc_ant;
        LEAVE proc_cancelar;
    END IF;

    -- Bloquea asiento; el trigger trg_asientos_after_update_disp libera disponibilidad
    SELECT id INTO v_id_asiento
      FROM asientos
     WHERE id = v_id_asiento
       FOR UPDATE;

    SET v_ahora = UTC_TIMESTAMP();

    UPDATE reservaciones
       SET estado = 'CANCELADA',
           motivo_cancelacion = v_motivo_limpio,
           fecha_cancelacion = v_ahora
     WHERE id = v_id_reservacion;

    UPDATE asientos
       SET estado = 'DISPONIBLE'
     WHERE id = v_id_asiento;

    INSERT INTO reembolsos (
        id_reservacion, folio_reservacion, monto_reembolsado, motivo, estado, creado_en
    ) VALUES (
        v_id_reservacion, p_folio, v_total_pagar, v_motivo_limpio, 'PROCESADO', v_ahora
    );

    INSERT INTO pendientes_sync_pg (entidad, id_referencia, payload)
    VALUES (
        'CANCELACION_RESERVACION',
        v_id_reservacion,
        JSON_OBJECT(
            'folio', p_folio,
            'id_asiento', v_id_asiento,
            'monto_reembolsado', v_total_pagar,
            'motivo', v_motivo_limpio,
            'fecha_cancelacion', DATE_FORMAT(v_ahora, '%Y-%m-%dT%H:%i:%sZ')
        )
    );

    COMMIT;

    SET p_exito             = 1;
    SET p_mensaje           = CONCAT('Reservacion cancelada y reembolso procesado por $', v_total_pagar);
    SET p_monto_reembolsado = v_total_pagar;
    SET p_fecha_cancelacion = v_ahora;
END$$

DELIMITER ;
