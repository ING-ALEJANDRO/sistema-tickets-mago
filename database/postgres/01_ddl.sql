-- ============================================================================
-- PostgreSQL 15+ | Script 01: DDL (db_boletaje_respaldo)
-- 11 tablas en 3FN (10 en operativa + 1 en auditoria) en paridad 1:1 con MySQL
-- ============================================================================

SET client_encoding TO 'UTF8';
SET TIME ZONE 'UTC';

DROP SCHEMA IF EXISTS auditoria CASCADE;
DROP SCHEMA IF EXISTS operativa CASCADE;

CREATE SCHEMA operativa;
CREATE SCHEMA auditoria;

-- 1. Catalogo de roles de aplicacion
CREATE TABLE operativa.roles_app (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre_rol  VARCHAR(30)  NOT NULL UNIQUE,
    descripcion VARCHAR(200) NOT NULL
);

-- 2. Usuarios del sistema
CREATE TABLE operativa.usuarios (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_rol          INT          NOT NULL,
    nombre_completo VARCHAR(120) NOT NULL,
    correo          VARCHAR(120) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    telefono        VARCHAR(20)  NULL,
    activo          BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_usuarios_rol FOREIGN KEY (id_rol) REFERENCES operativa.roles_app(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_usuarios_rol ON operativa.usuarios(id_rol);

-- 3. Recintos / sedes
CREATE TABLE operativa.recintos (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre          VARCHAR(120) NOT NULL UNIQUE,
    direccion       VARCHAR(200) NOT NULL,
    ciudad          VARCHAR(80)  NOT NULL,
    capacidad_total INT          NOT NULL,
    CONSTRAINT chk_recinto_capacidad CHECK (capacidad_total > 0)
);

-- 4. Eventos
CREATE TABLE operativa.eventos (
    id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_recinto   INT          NOT NULL,
    titulo       VARCHAR(150) NOT NULL,
    descripcion  TEXT         NULL,
    categoria    VARCHAR(50)  NOT NULL,
    fecha_evento DATE         NOT NULL,
    hora_inicio  TIME         NOT NULL,
    estado       VARCHAR(20)  NOT NULL DEFAULT 'PROGRAMADO',
    creado_en    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_eventos_estado CHECK (estado IN ('PROGRAMADO', 'ACTIVO', 'CANCELADO', 'FINALIZADO')),
    CONSTRAINT fk_eventos_recinto FOREIGN KEY (id_recinto) REFERENCES operativa.recintos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_eventos_recinto ON operativa.eventos(id_recinto);
CREATE INDEX idx_eventos_estado_fecha ON operativa.eventos(estado, fecha_evento);

-- 5. Zonas por evento
-- PostgreSQL calcula disponibilidad en tiempo real desde operativa.asientos
CREATE TABLE operativa.zonas (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_evento      INT           NOT NULL,
    nombre_zona    VARCHAR(60)   NOT NULL,
    precio_base    NUMERIC(10,2) NOT NULL,
    capacidad_zona INT           NOT NULL,
    CONSTRAINT uq_zonas_evento_nombre UNIQUE (id_evento, nombre_zona),
    CONSTRAINT chk_zonas_precio CHECK (precio_base > 0),
    CONSTRAINT chk_zonas_capacidad CHECK (capacidad_zona > 0),
    CONSTRAINT fk_zonas_evento FOREIGN KEY (id_evento) REFERENCES operativa.eventos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_zonas_evento ON operativa.zonas(id_evento);

-- 6. Asientos numerados
CREATE TABLE operativa.asientos (
    id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_zona        INT         NOT NULL,
    fila           VARCHAR(5)  NOT NULL,
    numero_asiento INT         NOT NULL,
    estado         VARCHAR(20) NOT NULL DEFAULT 'DISPONIBLE',
    CONSTRAINT uq_asiento_zona UNIQUE (id_zona, fila, numero_asiento),
    CONSTRAINT chk_asiento_numero CHECK (numero_asiento > 0),
    CONSTRAINT chk_asientos_estado CHECK (estado IN ('DISPONIBLE', 'RESERVADO', 'VENDIDO', 'BLOQUEADO')),
    CONSTRAINT fk_asientos_zona FOREIGN KEY (id_zona) REFERENCES operativa.zonas(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_asientos_zona_estado ON operativa.asientos(id_zona, estado);

-- 7. Metodos de pago y comision
CREATE TABLE operativa.metodos_pago (
    id                  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre_metodo       VARCHAR(60)  NOT NULL,
    comision_porcentaje NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT uq_metodos_nombre UNIQUE (nombre_metodo),
    CONSTRAINT chk_metodo_comision CHECK (comision_porcentaje >= 0)
);

-- 8. Reservaciones / boletos (1 asiento = 1 folio unico)
-- Campo subtotal unificado con MySQL (antes precio_unitario)
CREATE TABLE operativa.reservaciones (
    id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    folio              VARCHAR(25)   NOT NULL UNIQUE,
    id_usuario         INT           NOT NULL,
    id_asiento         INT           NOT NULL,
    id_metodo          INT           NOT NULL,
    subtotal           NUMERIC(10,2) NOT NULL,
    cargo_servicio     NUMERIC(10,2) NOT NULL,
    total_pagar        NUMERIC(10,2) NOT NULL,
    referencia         VARCHAR(60)   NULL,
    estado             VARCHAR(20)   NOT NULL DEFAULT 'PAGADA',
    motivo_cancelacion TEXT          NULL,
    fecha_cancelacion  TIMESTAMPTZ   NULL,
    creado_en          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_reservaciones_estado CHECK (estado IN ('PAGADA', 'CANCELADA')),
    CONSTRAINT chk_reservaciones_subtotal CHECK (subtotal > 0),
    CONSTRAINT chk_reservaciones_cargo CHECK (cargo_servicio >= 0),
    CONSTRAINT chk_reservaciones_total CHECK (total_pagar = subtotal + cargo_servicio),
    CONSTRAINT chk_reservaciones_cancelacion CHECK (
        estado = 'PAGADA' OR (motivo_cancelacion IS NOT NULL AND fecha_cancelacion IS NOT NULL)
    ),
    CONSTRAINT fk_reservaciones_usuario FOREIGN KEY (id_usuario) REFERENCES operativa.usuarios(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_reservaciones_asiento FOREIGN KEY (id_asiento) REFERENCES operativa.asientos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_reservaciones_metodo FOREIGN KEY (id_metodo) REFERENCES operativa.metodos_pago(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_reservaciones_usuario_fecha ON operativa.reservaciones(id_usuario, creado_en);
CREATE INDEX idx_reservaciones_asiento_estado ON operativa.reservaciones(id_asiento, estado);
CREATE INDEX idx_reservaciones_metodo ON operativa.reservaciones(id_metodo);
CREATE INDEX idx_reservaciones_estado_fecha ON operativa.reservaciones(estado, creado_en);
-- Candado nativo contra doble venta activa del mismo asiento
CREATE UNIQUE INDEX uq_reservaciones_asiento_pagada
    ON operativa.reservaciones(id_asiento)
    WHERE estado = 'PAGADA';

-- 9. Reembolsos (relacion 1:1 con reservacion cancelada)
CREATE TABLE operativa.reembolsos (
    id                INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_reservacion    INT           NOT NULL UNIQUE,
    folio_reservacion VARCHAR(25)   NOT NULL,
    monto_reembolsado NUMERIC(10,2) NOT NULL,
    motivo            TEXT          NOT NULL,
    estado            VARCHAR(20)   NOT NULL DEFAULT 'PROCESADO',
    creado_en         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_reembolso_monto CHECK (monto_reembolsado >= 0),
    CONSTRAINT chk_reembolso_estado CHECK (estado IN ('PENDIENTE', 'PROCESADO', 'RECHAZADO')),
    CONSTRAINT fk_reembolsos_reservacion FOREIGN KEY (id_reservacion) REFERENCES operativa.reservaciones(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_reembolsos_folio ON operativa.reembolsos(folio_reservacion);

-- 10. Outbox transaccional (PostgreSQL -> MySQL tras failover)
CREATE TABLE operativa.pendientes_sync (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entidad         VARCHAR(40) NOT NULL,
    id_referencia   INT         NOT NULL,
    payload         JSONB       NOT NULL,
    estado          VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    intentos        INT         NOT NULL DEFAULT 0,
    ultimo_error    TEXT        NULL,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sincronizado_en TIMESTAMPTZ NULL,
    CONSTRAINT chk_pendientes_sync_estado CHECK (estado IN ('PENDIENTE', 'SINCRONIZADO', 'ERROR', 'CONFLICTO')),
    CONSTRAINT chk_pendientes_sync_intentos CHECK (intentos >= 0)
);
CREATE INDEX idx_pendientes_sync_estado_id ON operativa.pendientes_sync(estado, id);
CREATE INDEX idx_pendientes_sync_pendientes
    ON operativa.pendientes_sync(id)
    WHERE estado = 'PENDIENTE';

-- 11. Auditoria de cambios de precio (con FK hacia operativa.zonas)
-- usuario_bd guarda la cuenta tecnica PG (SESSION_USER);
-- usuario_app guarda el correo real del admin via set_config('app.usuario_app', ..., true)
CREATE TABLE auditoria.historial_precios (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_zona         INT           NOT NULL,
    precio_anterior NUMERIC(10,2) NOT NULL,
    precio_nuevo    NUMERIC(10,2) NOT NULL,
    usuario_bd      VARCHAR(80)   NOT NULL,
    usuario_app     VARCHAR(120)  NULL,
    fecha_cambio    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_hist_precio_anterior CHECK (precio_anterior > 0),
    CONSTRAINT chk_hist_precio_nuevo CHECK (precio_nuevo > 0),
    CONSTRAINT fk_hist_precio_zona FOREIGN KEY (id_zona) REFERENCES operativa.zonas(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX idx_hist_precio_zona_fecha ON auditoria.historial_precios(id_zona, fecha_cambio);

ALTER TABLE operativa.usuarios ADD COLUMN session_id VARCHAR(64) NULL;