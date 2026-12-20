-- ============================================================================
-- MySQL 8+ | Script 02: Datos semilla iniciales
-- Mantiene paridad exacta de IDs y hashes bcrypt con PostgreSQL
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

USE db_boletaje_operativa;

INSERT INTO roles_app (nombre_rol, descripcion) VALUES
('ADMIN', 'Administrador general del recinto, eventos, zonas y reportes'),
('CLIENTE', 'Usuario comprador que consulta cartelera y reserva asientos'),
('AUDITOR', 'Supervisor de solo lectura para bitacoras e historial de precios');

-- Contrasena de ejemplo para todos los usuarios semilla: 123456
INSERT INTO usuarios (id_rol, nombre_completo, correo, password_hash, telefono) VALUES
(1, 'Alejandro Admin', 'admin@boletaje.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000001'),
(2, 'Carlos Comprador 1', 'cliente1@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000002'),
(2, 'Mariana Compradora 2', 'cliente2@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000003'),
(2, 'Luis Comprador 3', 'cliente3@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000004'),
(3, 'Sofia Auditora', 'auditor@boletaje.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000005');

INSERT INTO recintos (nombre, direccion, ciudad, capacidad_total) VALUES
('Auditorio Metropolitano', 'Av. Tecnologico #450, Col. Centro', 'Tantoyuca', 500),
('Teatro de la Ciudad', 'Calle Hidalgo #120', 'Tampico', 300);

INSERT INTO eventos (id_recinto, titulo, descripcion, categoria, fecha_evento, hora_inicio, estado) VALUES
(1, 'Concierto Sinfonico de Rock', 'Orquesta filarmonica interpretando clasicos del rock en vivo.', 'Concierto', '2026-12-28', '20:00:00', 'ACTIVO'),
(1, 'Conferencia Nacional de Ciberseguridad', 'Ponencias magistrales sobre AppSec, redes y cloud.', 'Conferencia', '2027-01-15', '10:00:00', 'ACTIVO'),
(2, 'Obra Teatral: El Fantasma del Codigo', 'Comedia dramatica sobre desarrolladores en semana de entregas.', 'Teatro', '2027-01-22', '19:30:00', 'PROGRAMADO');

INSERT INTO zonas (id_evento, nombre_zona, precio_base, capacidad_zona, asientos_disponibles) VALUES
(1, 'VIP', 1200.00, 5, 5),
(1, 'Preferente', 750.00, 5, 5),
(1, 'General', 400.00, 5, 5),
(2, 'Acceso Completo', 500.00, 5, 5);

INSERT INTO asientos (id_zona, fila, numero_asiento, estado) VALUES
(1, 'A', 1, 'DISPONIBLE'), (1, 'A', 2, 'DISPONIBLE'), (1, 'A', 3, 'DISPONIBLE'), (1, 'A', 4, 'DISPONIBLE'), (1, 'A', 5, 'DISPONIBLE'),
(2, 'B', 1, 'DISPONIBLE'), (2, 'B', 2, 'DISPONIBLE'), (2, 'B', 3, 'DISPONIBLE'), (2, 'B', 4, 'DISPONIBLE'), (2, 'B', 5, 'DISPONIBLE'),
(3, 'C', 1, 'DISPONIBLE'), (3, 'C', 2, 'DISPONIBLE'), (3, 'C', 3, 'DISPONIBLE'), (3, 'C', 4, 'DISPONIBLE'), (3, 'C', 5, 'DISPONIBLE'),
(4, 'A', 1, 'DISPONIBLE'), (4, 'A', 2, 'DISPONIBLE'), (4, 'A', 3, 'DISPONIBLE'), (4, 'A', 4, 'DISPONIBLE'), (4, 'A', 5, 'DISPONIBLE');

INSERT INTO metodos_pago (nombre_metodo, comision_porcentaje) VALUES
('Tarjeta de Credito / Debito', 3.50),
('Transferencia SPEI', 0.00),
('Pago en Efectivo OXXO', 2.00);