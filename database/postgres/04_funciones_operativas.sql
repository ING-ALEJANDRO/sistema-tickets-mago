-- ============================================================================
-- PostgreSQL 15+ | Script 04: Funciones operativas y de sync (MySQL -> PG)
-- Nota pg: estas rutinas son FUNCTION con parametros OUT -> usar SELECT * FROM
-- ============================================================================

SET client_encoding TO 'UTF8';
SET TIME ZONE 'UTC';

-- ============================================================================
-- A. ACCESO SEGURO PARA AUTENTICACION Y CONSULTA PROPIA (rol_cliente)
-- ============================================================================

-- 1. Obtener usuario por correo para login
DROP FUNCTION IF EXISTS operativa.sp_obtener_usuario_por_correo(VARCHAR);
CREATE OR REPLACE FUNCTION operativa.sp_obtener_usuario_por_correo(
    p_correo VARCHAR
)
RETURNS TABLE (
    id              INT,
    id_rol          INT,
    nombre_rol      VARCHAR,
    nombre_completo VARCHAR,
    correo          VARCHAR,
    password_hash   VARCHAR,
    telefono        VARCHAR,
    activo          BOOLEAN,
    creado_en       TIMESTAMPTZ,
    session_id      VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
BEGIN
    RETURN QUERY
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
    FROM operativa.usuarios u
    JOIN operativa.roles_app r ON r.id = u.id_rol
    WHERE u.correo = LOWER(BTRIM(COALESCE(p_correo, '')))
    LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION operativa.sp_obtener_usuario_por_correo(VARCHAR)
    TO rol_admin, rol_cliente;

-- 2. Consulta segura de reservaciones propias (anti-IDOR)
CREATE OR REPLACE FUNCTION operativa.sp_mis_reservaciones(
    p_id_usuario INT
)
RETURNS TABLE (
    id                 INT,
    folio              VARCHAR,
    id_evento          INT,
    evento             VARCHAR,
    fecha_evento       DATE,
    hora_inicio        TIME,
    recinto            VARCHAR,
    zona               VARCHAR,
    fila               VARCHAR,
    numero_asiento     INT,
    metodo_pago        VARCHAR,
    subtotal           NUMERIC,
    cargo_servicio     NUMERIC,
    total_pagar        NUMERIC,
    referencia         VARCHAR,
    estado             VARCHAR,
    motivo_cancelacion TEXT,
    fecha_cancelacion  TIMESTAMPTZ,
    creado_en          TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
BEGIN
    RETURN QUERY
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
    FROM operativa.reservaciones r
    JOIN operativa.asientos a      ON a.id = r.id_asiento
    JOIN operativa.zonas z         ON z.id = a.id_zona
    JOIN operativa.eventos e       ON e.id = z.id_evento
    JOIN operativa.recintos rec    ON rec.id = e.id_recinto
    JOIN operativa.metodos_pago mp ON mp.id = r.id_metodo
    WHERE r.id_usuario = p_id_usuario
    ORDER BY r.creado_en DESC, r.id DESC;
END;
$$;

-- ============================================================================
-- B. OPERACIONES TRANSACCIONALES (con soporte Outbox en modo failover)
-- ============================================================================

-- 3. Compra atomica de 1 asiento
CREATE OR REPLACE FUNCTION operativa.sp_comprar_asiento(
    p_id_usuario         INT,
    p_id_asiento         INT,
    p_id_metodo          INT,
    p_es_failover        BOOLEAN DEFAULT FALSE,
    OUT p_exito          BOOLEAN,
    OUT p_mensaje        TEXT,
    OUT p_folio          VARCHAR,
    OUT p_id_reservacion INT,
    OUT p_subtotal       NUMERIC,
    OUT p_cargo_servicio NUMERIC,
    OUT p_total_pagar    NUMERIC,
    OUT p_creado_en      TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_usuario_activo BOOLEAN;
    v_estado_asiento VARCHAR(20);
    v_estado_evento  VARCHAR(20);
    v_precio_base    NUMERIC(10,2);
    v_folio_activo   VARCHAR(25);
    v_comision_pct   NUMERIC(5,2);
    v_comision       NUMERIC(10,2);
    v_iva            NUMERIC(10,2);
    v_cargo_servicio NUMERIC(10,2);
    v_total_pagar    NUMERIC(10,2);
    v_folio          VARCHAR(25);
    v_intentos_folio INT := 0;
    v_ahora          TIMESTAMPTZ;
    v_id_reservacion INT;
BEGIN
    p_exito          := FALSE;
    p_folio          := NULL;
    p_id_reservacion := NULL;
    p_subtotal       := NULL;
    p_cargo_servicio := NULL;
    p_total_pagar    := NULL;
    p_creado_en      := NULL;

    BEGIN
        SELECT u.activo
          INTO v_usuario_activo
          FROM operativa.usuarios u
         WHERE u.id = p_id_usuario;

        IF NOT FOUND OR v_usuario_activo IS NOT TRUE THEN
            p_mensaje := 'Usuario no valido o inactivo.';
            RETURN;
        END IF;

        -- Bloqueo pesimista solo sobre la fila del asiento (OF a)
        SELECT a.estado, z.precio_base, e.estado
          INTO v_estado_asiento, v_precio_base, v_estado_evento
          FROM operativa.asientos a
          JOIN operativa.zonas z   ON z.id = a.id_zona
          JOIN operativa.eventos e ON e.id = z.id_evento
         WHERE a.id = p_id_asiento
           FOR UPDATE OF a;

        IF NOT FOUND THEN
            p_mensaje := 'El asiento solicitado no existe.';
            RETURN;
        END IF;

        IF v_estado_evento <> 'ACTIVO' THEN
            p_mensaje := 'El evento no esta activo para venta (estado actual: ' || v_estado_evento || ').';
            RETURN;
        END IF;

        IF v_estado_asiento <> 'DISPONIBLE' THEN
            p_mensaje := 'El asiento no esta disponible (estado actual: ' || v_estado_asiento || ').';
            RETURN;
        END IF;

        SELECT r.folio
          INTO v_folio_activo
          FROM operativa.reservaciones r
         WHERE r.id_asiento = p_id_asiento
           AND r.estado = 'PAGADA'
         LIMIT 1
           FOR UPDATE;

        IF FOUND THEN
            p_mensaje := 'El asiento ya cuenta con una reservacion pagada (' || v_folio_activo || ').';
            RETURN;
        END IF;

        SELECT mp.comision_porcentaje
          INTO v_comision_pct
          FROM operativa.metodos_pago mp
         WHERE mp.id = p_id_metodo;

        IF NOT FOUND THEN
            p_mensaje := 'Metodo de pago no valido.';
            RETURN;
        END IF;

        v_comision       := operativa.fn_calcular_comision(v_precio_base, v_comision_pct);
        v_iva            := operativa.fn_calcular_iva(v_precio_base, v_comision);
        v_cargo_servicio := v_comision + v_iva;
        v_total_pagar    := v_precio_base + v_cargo_servicio;
        v_ahora          := NOW();

        -- Fecha de folio en America/Mexico_City (UTC-6)
        LOOP
            v_intentos_folio := v_intentos_folio + 1;
            v_folio := 'BOL-'
                || TO_CHAR(v_ahora AT TIME ZONE 'America/Mexico_City', 'YYYYMMDD')
                || '-'
                || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));

            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM operativa.reservaciones r WHERE r.folio = v_folio
            );

            IF v_intentos_folio >= 5 THEN
                p_mensaje := 'No fue posible generar un folio unico. Intente nuevamente.';
                RETURN;
            END IF;
        END LOOP;

        UPDATE operativa.asientos
           SET estado = 'VENDIDO'
         WHERE id = p_id_asiento;

        INSERT INTO operativa.reservaciones (
            folio, id_usuario, id_asiento, id_metodo,
            subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
        ) VALUES (
            v_folio, p_id_usuario, p_id_asiento, p_id_metodo,
            v_precio_base, v_cargo_servicio, v_total_pagar, NULL, 'PAGADA', v_ahora
        )
        RETURNING id INTO v_id_reservacion;

        IF p_es_failover THEN
            INSERT INTO operativa.pendientes_sync (entidad, id_referencia, payload)
            VALUES (
                'COMPRA_ASIENTO',
                v_id_reservacion,
                jsonb_build_object(
                    'folio', v_folio,
                    'id_usuario', p_id_usuario,
                    'id_asiento', p_id_asiento,
                    'id_metodo', p_id_metodo,
                    'subtotal', v_precio_base,
                    'cargo_servicio', v_cargo_servicio,
                    'total_pagar', v_total_pagar,
                    'referencia', NULL,
                    'creado_en', TO_CHAR(v_ahora AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                )
            );
        END IF;

        p_exito          := TRUE;
        p_mensaje        := 'Compra confirmada. Folio: ' || v_folio;
        p_folio          := v_folio;
        p_id_reservacion := v_id_reservacion;
        p_subtotal       := v_precio_base;
        p_cargo_servicio := v_cargo_servicio;
        p_total_pagar    := v_total_pagar;
        p_creado_en      := v_ahora;
    EXCEPTION
        WHEN unique_violation THEN
            p_exito          := FALSE;
            p_mensaje        := 'El asiento o folio entro en conflicto concurrente. Intente nuevamente.';
            p_folio          := NULL;
            p_id_reservacion := NULL;
            p_subtotal       := NULL;
            p_cargo_servicio := NULL;
            p_total_pagar    := NULL;
            p_creado_en      := NULL;
        WHEN OTHERS THEN
            p_exito          := FALSE;
            p_mensaje        := LEFT('Error PG [' || SQLSTATE || ']: ' || SQLERRM, 200);
            p_folio          := NULL;
            p_id_reservacion := NULL;
            p_subtotal       := NULL;
            p_cargo_servicio := NULL;
            p_total_pagar    := NULL;
            p_creado_en      := NULL;
    END;
END;
$$;

-- 4. Compra atomica por lote (1..10 asientos distintos del MISMO evento)
--    Si cualquier asiento falla, RAISE EXCEPTION revierte toda la subtransaccion
CREATE OR REPLACE FUNCTION operativa.sp_comprar_asientos_lote(
    p_id_usuario     INT,
    p_ids_asientos   INT[],
    p_id_metodo      INT,
    p_es_failover    BOOLEAN DEFAULT FALSE,
    OUT p_exito      BOOLEAN,
    OUT p_mensaje    TEXT,
    OUT p_resultados JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_len_total      INT;
    v_len_unicos     INT;
    v_invalidos      INT;
    v_usuario_activo BOOLEAN;
    v_comision_pct   NUMERIC(5,2);
    v_id_asiento     INT;
    v_id_evento_ref  INT := NULL;
    v_id_evento      INT;
    v_estado_evento  VARCHAR(20);
    v_estado_asiento VARCHAR(20);
    v_precio_base    NUMERIC(10,2);
    v_folio_activo   VARCHAR(25);
    v_comision       NUMERIC(10,2);
    v_iva            NUMERIC(10,2);
    v_cargo_servicio NUMERIC(10,2);
    v_total_pagar    NUMERIC(10,2);
    v_folio          VARCHAR(25);
    v_intentos_folio INT;
    v_ahora          TIMESTAMPTZ;
    v_id_reservacion INT;
    v_resultados     JSONB := '[]'::JSONB;
BEGIN
    p_exito      := FALSE;
    p_resultados := NULL;

    IF p_ids_asientos IS NULL OR array_ndims(p_ids_asientos) IS DISTINCT FROM 1 THEN
        p_mensaje := 'La lista de asientos debe ser un arreglo valido.';
        RETURN;
    END IF;

    v_len_total := cardinality(p_ids_asientos);
    IF v_len_total < 1 OR v_len_total > 10 THEN
        p_mensaje := 'Debe seleccionar entre 1 y 10 asientos por compra.';
        RETURN;
    END IF;

    SELECT
        COUNT(*),
        COUNT(DISTINCT x.id_asiento),
        COALESCE(SUM(CASE WHEN x.id_asiento IS NULL OR x.id_asiento <= 0 THEN 1 ELSE 0 END), 0)
      INTO v_len_total, v_len_unicos, v_invalidos
      FROM unnest(p_ids_asientos) AS x(id_asiento);

    IF v_invalidos > 0 OR v_len_total <> v_len_unicos THEN
        p_mensaje := 'El arreglo de asientos contiene IDs invalidos o duplicados.';
        RETURN;
    END IF;

    BEGIN
        SELECT u.activo
          INTO v_usuario_activo
          FROM operativa.usuarios u
         WHERE u.id = p_id_usuario;

        IF NOT FOUND OR v_usuario_activo IS NOT TRUE THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Usuario no valido o inactivo.';
        END IF;

        SELECT mp.comision_porcentaje
          INTO v_comision_pct
          FROM operativa.metodos_pago mp
         WHERE mp.id = p_id_metodo;

        IF NOT FOUND THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Metodo de pago no valido.';
        END IF;

        v_ahora := NOW();

        -- Orden ASC evita deadlocks ante peticiones concurrentes cruzadas
        FOR v_id_asiento IN
            SELECT x.id_asiento
              FROM unnest(p_ids_asientos) AS x(id_asiento)
             ORDER BY x.id_asiento ASC
        LOOP
            SELECT a.estado, z.precio_base, z.id_evento, e.estado
              INTO v_estado_asiento, v_precio_base, v_id_evento, v_estado_evento
              FROM operativa.asientos a
              JOIN operativa.zonas z   ON z.id = a.id_zona
              JOIN operativa.eventos e ON e.id = z.id_evento
             WHERE a.id = v_id_asiento
               FOR UPDATE OF a;

            IF NOT FOUND THEN
                RAISE EXCEPTION USING ERRCODE = 'P0001',
                    MESSAGE = 'El asiento con ID ' || v_id_asiento || ' no existe.';
            END IF;

            IF v_id_evento_ref IS NULL THEN
                v_id_evento_ref := v_id_evento;
            ELSIF v_id_evento <> v_id_evento_ref THEN
                RAISE EXCEPTION USING ERRCODE = 'P0001',
                    MESSAGE = 'Todos los asientos deben pertenecer al mismo evento.';
            END IF;

            IF v_estado_evento <> 'ACTIVO' THEN
                RAISE EXCEPTION USING ERRCODE = 'P0001',
                    MESSAGE = 'El evento no esta activo para venta (estado actual: ' || v_estado_evento || ').';
            END IF;

            IF v_estado_asiento <> 'DISPONIBLE' THEN
                RAISE EXCEPTION USING ERRCODE = 'P0001',
                    MESSAGE = 'El asiento ' || v_id_asiento || ' no esta disponible (estado actual: ' || v_estado_asiento || ').';
            END IF;

            SELECT r.folio
              INTO v_folio_activo
              FROM operativa.reservaciones r
             WHERE r.id_asiento = v_id_asiento
               AND r.estado = 'PAGADA'
             LIMIT 1
               FOR UPDATE;

            IF FOUND THEN
                RAISE EXCEPTION USING ERRCODE = 'P0001',
                    MESSAGE = 'El asiento ' || v_id_asiento || ' ya tiene una reservacion pagada (' || v_folio_activo || ').';
            END IF;

            v_comision       := operativa.fn_calcular_comision(v_precio_base, v_comision_pct);
            v_iva            := operativa.fn_calcular_iva(v_precio_base, v_comision);
            v_cargo_servicio := v_comision + v_iva;
            v_total_pagar    := v_precio_base + v_cargo_servicio;
            v_intentos_folio := 0;

            LOOP
                v_intentos_folio := v_intentos_folio + 1;
                v_folio := 'BOL-'
                    || TO_CHAR(v_ahora AT TIME ZONE 'America/Mexico_City', 'YYYYMMDD')
                    || '-'
                    || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));

                EXIT WHEN NOT EXISTS (
                    SELECT 1 FROM operativa.reservaciones r WHERE r.folio = v_folio
                );

                IF v_intentos_folio >= 5 THEN
                    RAISE EXCEPTION USING ERRCODE = 'P0001',
                        MESSAGE = 'No fue posible generar un folio unico. Intente nuevamente.';
                END IF;
            END LOOP;

            UPDATE operativa.asientos
               SET estado = 'VENDIDO'
             WHERE id = v_id_asiento;

            INSERT INTO operativa.reservaciones (
                folio, id_usuario, id_asiento, id_metodo,
                subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
            ) VALUES (
                v_folio, p_id_usuario, v_id_asiento, p_id_metodo,
                v_precio_base, v_cargo_servicio, v_total_pagar, NULL, 'PAGADA', v_ahora
            )
            RETURNING id INTO v_id_reservacion;

            IF p_es_failover THEN
                INSERT INTO operativa.pendientes_sync (entidad, id_referencia, payload)
                VALUES (
                    'COMPRA_ASIENTO',
                    v_id_reservacion,
                    jsonb_build_object(
                        'folio', v_folio,
                        'id_usuario', p_id_usuario,
                        'id_asiento', v_id_asiento,
                        'id_metodo', p_id_metodo,
                        'subtotal', v_precio_base,
                        'cargo_servicio', v_cargo_servicio,
                        'total_pagar', v_total_pagar,
                        'referencia', NULL,
                        'creado_en', TO_CHAR(v_ahora AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    )
                );
            END IF;

            v_resultados := v_resultados || jsonb_build_array(
                jsonb_build_object(
                    'id_reservacion', v_id_reservacion,
                    'folio', v_folio,
                    'id_asiento', v_id_asiento,
                    'subtotal', v_precio_base,
                    'cargo_servicio', v_cargo_servicio,
                    'total_pagar', v_total_pagar,
                    'creado_en', TO_CHAR(v_ahora AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                )
            );
        END LOOP;

        p_exito      := TRUE;
        p_mensaje    := 'Compra confirmada por ' || v_len_total || ' asiento(s).';
        p_resultados := v_resultados;
    EXCEPTION
        WHEN SQLSTATE 'P0001' THEN
            p_exito      := FALSE;
            p_mensaje    := LEFT(SQLERRM, 255);
            p_resultados := NULL;
        WHEN unique_violation THEN
            p_exito      := FALSE;
            p_mensaje    := 'Uno de los asientos o folios entro en conflicto concurrente. Intente nuevamente.';
            p_resultados := NULL;
        WHEN OTHERS THEN
            p_exito      := FALSE;
            p_mensaje    := LEFT('Error PG [' || SQLSTATE || ']: ' || SQLERRM, 255);
            p_resultados := NULL;
    END;
END;
$$;

-- 5. Cancelacion y reembolso atomico idempotente (solo rol_admin)
CREATE OR REPLACE FUNCTION operativa.sp_cancelar_reservacion(
    p_folio                 VARCHAR,
    p_motivo                TEXT,
    p_es_failover           BOOLEAN DEFAULT FALSE,
    OUT p_exito             BOOLEAN,
    OUT p_mensaje           TEXT,
    OUT p_monto_reembolsado NUMERIC,
    OUT p_fecha_cancelacion TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_id_reservacion INT;
    v_id_asiento     INT;
    v_estado         VARCHAR(20);
    v_total_pagar    NUMERIC(10,2);
    v_fecha_canc_ant TIMESTAMPTZ;
    v_motivo_limpio  TEXT;
    v_ahora          TIMESTAMPTZ;
BEGIN
    p_exito             := FALSE;
    p_monto_reembolsado := NULL;
    p_fecha_cancelacion := NULL;
    v_motivo_limpio     := BTRIM(COALESCE(p_motivo, ''));

    IF v_motivo_limpio = '' THEN
        p_mensaje := 'El motivo de cancelacion es obligatorio.';
        RETURN;
    END IF;

    BEGIN
        SELECT r.id, r.id_asiento, r.estado, r.total_pagar, r.fecha_cancelacion
          INTO v_id_reservacion, v_id_asiento, v_estado, v_total_pagar, v_fecha_canc_ant
          FROM operativa.reservaciones r
         WHERE r.folio = p_folio
           FOR UPDATE;

        IF NOT FOUND THEN
            p_mensaje := 'No existe una reservacion con el folio ' || p_folio;
            RETURN;
        END IF;

        IF v_estado = 'CANCELADA' THEN
            SELECT rm.monto_reembolsado
              INTO p_monto_reembolsado
              FROM operativa.reembolsos rm
             WHERE rm.id_reservacion = v_id_reservacion
             LIMIT 1;
            p_exito             := TRUE;
            p_mensaje           := 'La reservacion ' || p_folio || ' ya estaba cancelada previamente.';
            p_fecha_cancelacion := v_fecha_canc_ant;
            RETURN;
        END IF;

        PERFORM 1
           FROM operativa.asientos a
          WHERE a.id = v_id_asiento
            FOR UPDATE;

        v_ahora := NOW();

        UPDATE operativa.reservaciones
           SET estado = 'CANCELADA',
               motivo_cancelacion = v_motivo_limpio,
               fecha_cancelacion = v_ahora
         WHERE id = v_id_reservacion;

        UPDATE operativa.asientos
           SET estado = 'DISPONIBLE'
         WHERE id = v_id_asiento;

        INSERT INTO operativa.reembolsos (
            id_reservacion, folio_reservacion, monto_reembolsado, motivo, estado, creado_en
        ) VALUES (
            v_id_reservacion, p_folio, v_total_pagar, v_motivo_limpio, 'PROCESADO', v_ahora
        );

        IF p_es_failover THEN
            INSERT INTO operativa.pendientes_sync (entidad, id_referencia, payload)
            VALUES (
                'CANCELACION_RESERVACION',
                v_id_reservacion,
                jsonb_build_object(
                    'folio', p_folio,
                    'id_asiento', v_id_asiento,
                    'monto_reembolsado', v_total_pagar,
                    'motivo', v_motivo_limpio,
                    'fecha_cancelacion', TO_CHAR(v_ahora AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                )
            );
        END IF;

        p_exito             := TRUE;
        p_mensaje           := 'Reservacion cancelada y reembolso procesado por $' || v_total_pagar;
        p_monto_reembolsado := v_total_pagar;
        p_fecha_cancelacion := v_ahora;
    EXCEPTION
        WHEN OTHERS THEN
            p_exito             := FALSE;
            p_mensaje           := LEFT('Error PG [' || SQLSTATE || ']: ' || SQLERRM, 200);
            p_monto_reembolsado := NULL;
            p_fecha_cancelacion := NULL;
    END;
END;
$$;

-- ============================================================================
-- C. REPLICACION IDEMPOTENTE (MySQL -> PostgreSQL desde pendientes_sync_pg)
--    No escriben en operativa.pendientes_sync para evitar ciclos infinitos.
-- ============================================================================

-- 6. Sincronizar alta de usuario manteniendo el mismo ID de MySQL
CREATE OR REPLACE FUNCTION operativa.sp_sync_usuario_desde_mysql(
    p_id              INT,
    p_id_rol          INT,
    p_nombre_completo VARCHAR,
    p_correo          VARCHAR,
    p_password_hash   VARCHAR,
    p_telefono        VARCHAR,
    p_activo          BOOLEAN,
    p_creado_en       TIMESTAMPTZ,
    OUT p_estado_sync VARCHAR,
    OUT p_mensaje     TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_correo_norm      VARCHAR(120);
    v_correo_existente VARCHAR(120);
    v_id_existente     INT;
BEGIN
    v_correo_norm := LOWER(BTRIM(COALESCE(p_correo, '')));

    BEGIN
        SELECT u.correo
          INTO v_correo_existente
          FROM operativa.usuarios u
         WHERE u.id = p_id
           FOR UPDATE;

        IF FOUND THEN
            IF LOWER(v_correo_existente) = v_correo_norm THEN
                p_estado_sync := 'YA_SINCRONIZADO';
                p_mensaje     := 'Usuario ya existente en PostgreSQL con ID ' || p_id;
            ELSE
                p_estado_sync := 'CONFLICTO';
                p_mensaje     := 'Conflicto: ID ' || p_id || ' ocupado por otro correo en PostgreSQL.';
            END IF;
            RETURN;
        END IF;

        SELECT u.id
          INTO v_id_existente
          FROM operativa.usuarios u
         WHERE u.correo = v_correo_norm
           FOR UPDATE;

        IF FOUND THEN
            p_estado_sync := 'CONFLICTO';
            p_mensaje     := 'Conflicto: correo ya existe con otro ID (' || v_id_existente || ').';
            RETURN;
        END IF;

        INSERT INTO operativa.usuarios (
            id, id_rol, nombre_completo, correo, password_hash, telefono, activo, creado_en
        ) OVERRIDING SYSTEM VALUE VALUES (
            p_id, p_id_rol, BTRIM(p_nombre_completo), v_correo_norm, p_password_hash,
            NULLIF(BTRIM(COALESCE(p_telefono, '')), ''), COALESCE(p_activo, TRUE), COALESCE(p_creado_en, NOW())
        );

        PERFORM setval(
            pg_get_serial_sequence('operativa.usuarios', 'id'),
            COALESCE((SELECT MAX(id) FROM operativa.usuarios), 1),
            TRUE
        );

        p_estado_sync := 'SINCRONIZADO';
        p_mensaje     := 'Usuario sincronizado en PostgreSQL con ID ' || p_id;
    EXCEPTION
        WHEN OTHERS THEN
            p_estado_sync := 'ERROR';
            p_mensaje     := LEFT('Error sync PG [' || SQLSTATE || ']: ' || SQLERRM, 200);
    END;
END;
$$;

-- 7. Sincronizar compra normal de MySQL hacia PostgreSQL (empareja por folio)
CREATE OR REPLACE FUNCTION operativa.sp_sync_reservacion_desde_mysql(
    p_folio           VARCHAR,
    p_id_usuario      INT,
    p_id_asiento      INT,
    p_id_metodo       INT,
    p_subtotal        NUMERIC,
    p_cargo_servicio  NUMERIC,
    p_total_pagar     NUMERIC,
    p_referencia      VARCHAR,
    p_creado_en       TIMESTAMPTZ,
    OUT p_estado_sync VARCHAR,
    OUT p_mensaje     TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_existente       INT;
    v_estado_asiento  VARCHAR(20);
    v_folio_conflicto VARCHAR(25);
BEGIN
    BEGIN
        SELECT r.id
          INTO v_existente
          FROM operativa.reservaciones r
         WHERE r.folio = p_folio
           FOR UPDATE;

        IF FOUND THEN
            p_estado_sync := 'YA_SINCRONIZADO';
            p_mensaje     := 'Folio ya existente en PostgreSQL: ' || p_folio;
            RETURN;
        END IF;

        SELECT a.estado
          INTO v_estado_asiento
          FROM operativa.asientos a
         WHERE a.id = p_id_asiento
           FOR UPDATE;

        IF NOT FOUND THEN
            p_estado_sync := 'ERROR';
            p_mensaje     := 'El asiento ' || p_id_asiento || ' no existe en PostgreSQL.';
            RETURN;
        END IF;

        SELECT r.folio
          INTO v_folio_conflicto
          FROM operativa.reservaciones r
         WHERE r.id_asiento = p_id_asiento
           AND r.estado = 'PAGADA'
         LIMIT 1
           FOR UPDATE;

        IF FOUND THEN
            p_estado_sync := 'CONFLICTO';
            p_mensaje     := 'Conflicto: asiento ' || p_id_asiento || ' ya pagado con folio ' || v_folio_conflicto;
            RETURN;
        END IF;

        IF v_estado_asiento <> 'DISPONIBLE' THEN
            p_estado_sync := 'CONFLICTO';
            p_mensaje     := 'Conflicto: asiento ' || p_id_asiento || ' tiene estado ' || v_estado_asiento || ' en PostgreSQL.';
            RETURN;
        END IF;

        UPDATE operativa.asientos
           SET estado = 'VENDIDO'
         WHERE id = p_id_asiento;

        INSERT INTO operativa.reservaciones (
            folio, id_usuario, id_asiento, id_metodo,
            subtotal, cargo_servicio, total_pagar, referencia, estado, creado_en
        ) VALUES (
            p_folio, p_id_usuario, p_id_asiento, p_id_metodo,
            p_subtotal, p_cargo_servicio, p_total_pagar, p_referencia, 'PAGADA',
            COALESCE(p_creado_en, NOW())
        );

        p_estado_sync := 'SINCRONIZADO';
        p_mensaje     := 'Compra sincronizada en PostgreSQL. Folio: ' || p_folio;
    EXCEPTION
        WHEN OTHERS THEN
            p_estado_sync := 'ERROR';
            p_mensaje     := LEFT('Error sync PG [' || SQLSTATE || ']: ' || SQLERRM, 200);
    END;
END;
$$;

-- 8. Sincronizar cancelacion + reembolso desde MySQL hacia PostgreSQL
CREATE OR REPLACE FUNCTION operativa.sp_sync_cancelacion_desde_mysql(
    p_folio             VARCHAR,
    p_id_asiento        INT,
    p_monto_reembolsado NUMERIC,
    p_motivo            TEXT,
    p_fecha_cancelacion TIMESTAMPTZ,
    OUT p_estado_sync   VARCHAR,
    OUT p_mensaje       TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = operativa, pg_temp
AS $$
DECLARE
    v_id_reservacion  INT;
    v_id_asiento_real INT;
    v_estado_res      VARCHAR(20);
    v_total_pagar     NUMERIC(10,2);
    v_motivo_final    TEXT;
    v_fecha_final     TIMESTAMPTZ;
BEGIN
    BEGIN
        SELECT r.id, r.id_asiento, r.estado, r.total_pagar
          INTO v_id_reservacion, v_id_asiento_real, v_estado_res, v_total_pagar
          FROM operativa.reservaciones r
         WHERE r.folio = p_folio
           FOR UPDATE;

        IF NOT FOUND THEN
            p_estado_sync := 'ERROR';
            p_mensaje     := 'El folio ' || p_folio || ' no existe en PostgreSQL.';
            RETURN;
        END IF;

        IF p_id_asiento IS NOT NULL AND p_id_asiento <> v_id_asiento_real THEN
            p_estado_sync := 'CONFLICTO';
            p_mensaje     := 'Conflicto de asiento en folio ' || p_folio || ': esperado ' || v_id_asiento_real;
            RETURN;
        END IF;

        IF v_estado_res = 'CANCELADA' THEN
            p_estado_sync := 'YA_SINCRONIZADO';
            p_mensaje     := 'La reservacion ' || p_folio || ' ya estaba cancelada en PostgreSQL.';
            RETURN;
        END IF;

        v_motivo_final := COALESCE(NULLIF(BTRIM(p_motivo), ''), 'Cancelacion sincronizada desde MySQL');
        v_fecha_final  := COALESCE(p_fecha_cancelacion, NOW());

        PERFORM 1
           FROM operativa.asientos a
          WHERE a.id = v_id_asiento_real
            FOR UPDATE;

        UPDATE operativa.reservaciones
           SET estado = 'CANCELADA',
               motivo_cancelacion = v_motivo_final,
               fecha_cancelacion = v_fecha_final
         WHERE id = v_id_reservacion;

        UPDATE operativa.asientos
           SET estado = 'DISPONIBLE'
         WHERE id = v_id_asiento_real;

        IF NOT EXISTS (
            SELECT 1 FROM operativa.reembolsos rm WHERE rm.id_reservacion = v_id_reservacion
        ) THEN
            INSERT INTO operativa.reembolsos (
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

        p_estado_sync := 'SINCRONIZADO';
        p_mensaje     := 'Cancelacion y reembolso sincronizados en PostgreSQL. Folio: ' || p_folio;
    EXCEPTION
        WHEN OTHERS THEN
            p_estado_sync := 'ERROR';
            p_mensaje     := LEFT('Error sync PG [' || SQLSTATE || ']: ' || SQLERRM, 200);
    END;
END;
$$;
