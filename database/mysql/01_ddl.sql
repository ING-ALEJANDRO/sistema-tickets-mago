-- ============================================================================
-- MySQL 8+ | Script 01: DDL (Estructura de db_boletaje_operativa)
-- 11 tablas en 3FN (paridad 1:1 con PostgreSQL incluyendo Outbox simetrica)
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

DROP DATABASE IF EXISTS db_boletaje_operativa;
CREATE DATABASE db_boletaje_operativa
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE db_boletaje_operativa;

-- 1. Catalogo de roles de aplicacion
CREATE TABLE roles_app (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre_rol  VARCHAR(30)  NOT NULL UNIQUE,
    descripcion VARCHAR(200) NOT NULL
) ENGINE=InnoDB;

-- 2. Usuarios del sistema
CREATE TABLE usuarios (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_rol          INT UNSIGNED NOT NULL,
    nombre_completo VARCHAR(120) NOT NULL,
    correo          VARCHAR(120) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    telefono        VARCHAR(20)  NULL,
    activo          TINYINT(1)   NOT NULL DEFAULT 1,
    creado_en       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_usuarios_rol (id_rol),
    CONSTRAINT fk_usuarios_rol FOREIGN KEY (id_rol) REFERENCES roles_app(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 3. Recintos / sedes
CREATE TABLE recintos (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nombre          VARCHAR(120) NOT NULL UNIQUE,
    direccion       VARCHAR(200) NOT NULL,
    ciudad          VARCHAR(80)  NOT NULL,
    capacidad_total INT UNSIGNED NOT NULL,
    CONSTRAINT chk_recinto_capacidad CHECK (capacidad_total > 0)
) ENGINE=InnoDB;

-- 4. Eventos
CREATE TABLE eventos (
    id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_recinto   INT UNSIGNED NOT NULL,
    titulo       VARCHAR(150) NOT NULL,
    descripcion  TEXT         NULL,
    categoria    VARCHAR(50)  NOT NULL,
    fecha_evento DATE         NOT NULL,
    hora_inicio  TIME         NOT NULL,
    estado       ENUM('PROGRAMADO', 'ACTIVO', 'CANCELADO', 'FINALIZADO') NOT NULL DEFAULT 'PROGRAMADO',
    creado_en    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_eventos_recinto (id_recinto),
    INDEX idx_eventos_estado_fecha (estado, fecha_evento),
    CONSTRAINT fk_eventos_recinto FOREIGN KEY (id_recinto) REFERENCES recintos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 5. Zonas por evento
-- asientos_disponibles inicia en 0 en altas nuevas y se mantiene via triggers
-- sobre la tabla asientos para evitar desfases.
CREATE TABLE zonas (
    id                   INT UNSIGNED  AUTO_INCREMENT PRIMARY KEY,
    id_evento            INT UNSIGNED  NOT NULL,
    nombre_zona          VARCHAR(60)   NOT NULL,
    precio_base          DECIMAL(10,2) NOT NULL,
    capacidad_zona       INT UNSIGNED  NOT NULL,
    asientos_disponibles INT UNSIGNED  NOT NULL DEFAULT 0,
    UNIQUE KEY uq_zonas_evento_nombre (id_evento, nombre_zona),
    INDEX idx_zonas_evento (id_evento),
    CONSTRAINT chk_zonas_precio CHECK (precio_base > 0),
    CONSTRAINT chk_zonas_capacidad CHECK (capacidad_zona > 0),
    CONSTRAINT chk_zonas_disponibles CHECK (asientos_disponibles <= capacidad_zona),
    CONSTRAINT fk_zonas_evento FOREIGN KEY (id_evento) REFERENCES eventos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 6. Asientos numerados
CREATE TABLE asientos (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    id_zona        INT UNSIGNED NOT NULL,
    fila           VARCHAR(5)   NOT NULL,
    numero_asiento INT UNSIGNED NOT NULL,
    estado         ENUM('DISPONIBLE', 'RESERVADO', 'VENDIDO', 'BLOQUEADO') NOT NULL DEFAULT 'DISPONIBLE',
    UNIQUE KEY uq_asiento_zona (id_zona, fila, numero_asiento),
    INDEX idx_asientos_zona_estado (id_zona, estado),
    CONSTRAINT fk_asientos_zona FOREIGN KEY (id_zona) REFERENCES zonas(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 7. Metodos de pago y comision
CREATE TABLE metodos_pago (
    id                  INT UNSIGNED  AUTO_INCREMENT PRIMARY KEY,
    nombre_metodo       VARCHAR(60)   NOT NULL UNIQUE,
    comision_porcentaje DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
    CONSTRAINT chk_metodo_comision CHECK (comision_porcentaje >= 0)
) ENGINE=InnoDB;

-- 8. Reservaciones / boletos (1 asiento = 1 folio unico)
CREATE TABLE reservaciones (
    id                 INT UNSIGNED  AUTO_INCREMENT PRIMARY KEY,
    folio              VARCHAR(25)   NOT NULL UNIQUE,
    id_usuario         INT UNSIGNED  NOT NULL,
    id_asiento         INT UNSIGNED  NOT NULL,
    id_metodo          INT UNSIGNED  NOT NULL,
    subtotal           DECIMAL(10,2) NOT NULL,
    cargo_servicio     DECIMAL(10,2) NOT NULL,
    total_pagar        DECIMAL(10,2) NOT NULL,
    referencia         VARCHAR(60)   NULL,
    estado             ENUM('PAGADA', 'CANCELADA') NOT NULL DEFAULT 'PAGADA',
    motivo_cancelacion TEXT          NULL,
    fecha_cancelacion  DATETIME      NULL,
    creado_en          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_reservaciones_usuario_fecha (id_usuario, creado_en),
    INDEX idx_reservaciones_asiento_estado (id_asiento, estado),
    INDEX idx_reservaciones_metodo (id_metodo),
    INDEX idx_reservaciones_estado_fecha (estado, creado_en),
    CONSTRAINT chk_reservaciones_subtotal CHECK (subtotal > 0),
    CONSTRAINT chk_reservaciones_cargo CHECK (cargo_servicio >= 0),
    CONSTRAINT chk_reservaciones_total CHECK (total_pagar = subtotal + cargo_servicio),
    CONSTRAINT chk_reservaciones_cancelacion CHECK (
        estado = 'PAGADA' OR (motivo_cancelacion IS NOT NULL AND fecha_cancelacion IS NOT NULL)
    ),
    CONSTRAINT fk_reservaciones_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_reservaciones_asiento FOREIGN KEY (id_asiento) REFERENCES asientos(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_reservaciones_metodo FOREIGN KEY (id_metodo) REFERENCES metodos_pago(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 9. Reembolsos (relacion 1:1 con reservacion cancelada)
CREATE TABLE reembolsos (
    id                INT UNSIGNED  AUTO_INCREMENT PRIMARY KEY,
    id_reservacion    INT UNSIGNED  NOT NULL UNIQUE,
    folio_reservacion VARCHAR(25)   NOT NULL,
    monto_reembolsado DECIMAL(10,2) NOT NULL,
    motivo            TEXT          NOT NULL,
    estado            ENUM('PENDIENTE', 'PROCESADO', 'RECHAZADO') NOT NULL DEFAULT 'PROCESADO',
    creado_en         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_reembolsos_folio (folio_reservacion),
    CONSTRAINT chk_reembolso_monto CHECK (monto_reembolsado >= 0),
    CONSTRAINT fk_reembolsos_reservacion FOREIGN KEY (id_reservacion) REFERENCES reservaciones(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 10. Auditoria de cambios de precio
-- usuario_bd guarda la cuenta tecnica MySQL (USER());
-- usuario_app guarda el correo o identificador real del admin (@usuario_app).
CREATE TABLE historial_precios (
    id              INT UNSIGNED  AUTO_INCREMENT PRIMARY KEY,
    id_zona         INT UNSIGNED  NOT NULL,
    precio_anterior DECIMAL(10,2) NOT NULL,
    precio_nuevo    DECIMAL(10,2) NOT NULL,
    usuario_bd      VARCHAR(80)   NOT NULL,
    usuario_app     VARCHAR(120)  NULL,
    fecha_cambio    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_hist_precio_zona_fecha (id_zona, fecha_cambio),
    CONSTRAINT chk_hist_precio_anterior CHECK (precio_anterior > 0),
    CONSTRAINT chk_hist_precio_nuevo CHECK (precio_nuevo > 0),
    CONSTRAINT fk_hist_precio_zona FOREIGN KEY (id_zona) REFERENCES zonas(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11. Outbox transaccional simetrica (MySQL -> PostgreSQL en operacion normal)
-- Nota seguridad: payload puede contener password_hash en REGISTRO_USUARIO;
-- rol_cliente no tiene acceso y rol_auditor no debe leer la columna payload.
CREATE TABLE pendientes_sync_pg (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    entidad         VARCHAR(40)  NOT NULL,
    id_referencia   INT UNSIGNED NOT NULL,
    payload         JSON         NOT NULL,
    estado          ENUM('PENDIENTE', 'SINCRONIZADO', 'ERROR', 'CONFLICTO') NOT NULL DEFAULT 'PENDIENTE',
    intentos        INT UNSIGNED NOT NULL DEFAULT 0,
    ultimo_error    TEXT         NULL,
    creado_en       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sincronizado_en DATETIME     NULL,
    INDEX idx_sync_pg_estado_id (estado, id)
) ENGINE=InnoDB;

ALTER TABLE usuarios ADD COLUMN session_id VARCHAR(64) NULL AFTER activo;