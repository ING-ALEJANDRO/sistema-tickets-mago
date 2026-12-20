-- ============================================================================
-- PostgreSQL 15+ | Script 02: Datos semilla iniciales
-- Mantiene paridad exacta de IDs y hashes bcrypt con MySQL
-- ============================================================================

SET client_encoding TO 'UTF8';
SET TIME ZONE 'UTC';

INSERT INTO operativa.roles_app (id, nombre_rol, descripcion)
OVERRIDING SYSTEM VALUE VALUES
(1, 'ADMIN', 'Administrador general del recinto, eventos, zonas y reportes'),
(2, 'CLIENTE', 'Usuario comprador que consulta cartelera y reserva asientos'),
(3, 'AUDITOR', 'Supervisor de solo lectura para bitacoras e historial de precios');

-- Contrasena de ejemplo para todos los usuarios semilla: 123456
INSERT INTO operativa.usuarios (id, id_rol, nombre_completo, correo, password_hash, telefono)
OVERRIDING SYSTEM VALUE VALUES
(1, 1, 'Alejandro Admin', 'admin@boletaje.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000001'),
(2, 2, 'Carlos Comprador 1', 'cliente1@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000002'),
(3, 2, 'Mariana Compradora 2', 'cliente2@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000003'),
(4, 2, 'Luis Comprador 3', 'cliente3@correo.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000004'),
(5, 3, 'Sofia Auditora', 'auditor@boletaje.com', '$2b$10$bDCEiI3MNDGquQ1/Y9sLCeWI2VYiErimKxqM1VOB01ducDoIQRg6u', '7891000005');

INSERT INTO operativa.recintos (id, nombre, direccion, ciudad, capacidad_total)
OVERRIDING SYSTEM VALUE VALUES
(1, 'Auditorio Metropolitano', 'Av. Tecnologico #450, Col. Centro', 'Tantoyuca', 500),
(2, 'Teatro de la Ciudad', 'Calle Hidalgo #120', 'Tampico', 300);

INSERT INTO operativa.eventos (id, id_recinto, titulo, descripcion, categoria, fecha_evento, hora_inicio, estado)
OVERRIDING SYSTEM VALUE VALUES
(1, 1, 'Concierto Sinfonico de Rock', 'Orquesta filarmonica interpretando clasicos del rock en vivo.', 'Concierto', '2026-12-28', '20:00:00', 'ACTIVO'),
(2, 1, 'Conferencia Nacional de Ciberseguridad', 'Ponencias magistrales sobre AppSec, redes y cloud.', 'Conferencia', '2027-01-15', '10:00:00', 'ACTIVO'),
(3, 2, 'Obra Teatral: El Fantasma del Codigo', 'Comedia dramatica sobre desarrolladores en semana de entregas.', 'Teatro', '2027-01-22', '19:30:00', 'PROGRAMADO');

INSERT INTO operativa.zonas (id, id_evento, nombre_zona, precio_base, capacidad_zona)
OVERRIDING SYSTEM VALUE VALUES
(1, 1, 'VIP', 1200.00, 5),
(2, 1, 'Preferente', 750.00, 5),
(3, 1, 'General', 400.00, 5),
(4, 2, 'Acceso Completo', 500.00, 5);

INSERT INTO operativa.asientos (id_zona, fila, numero_asiento, estado)
SELECT 1, 'A', n, 'DISPONIBLE' FROM generate_series(1, 5) AS n ORDER BY n;
INSERT INTO operativa.asientos (id_zona, fila, numero_asiento, estado)
SELECT 2, 'B', n, 'DISPONIBLE' FROM generate_series(1, 5) AS n ORDER BY n;
INSERT INTO operativa.asientos (id_zona, fila, numero_asiento, estado)
SELECT 3, 'C', n, 'DISPONIBLE' FROM generate_series(1, 5) AS n ORDER BY n;
INSERT INTO operativa.asientos (id_zona, fila, numero_asiento, estado)
SELECT 4, 'A', n, 'DISPONIBLE' FROM generate_series(1, 5) AS n ORDER BY n;

INSERT INTO operativa.metodos_pago (id, nombre_metodo, comision_porcentaje)
OVERRIDING SYSTEM VALUE VALUES
(1, 'Tarjeta de Credito / Debito', 3.50),
(2, 'Transferencia SPEI', 0.00),
(3, 'Pago en Efectivo OXXO', 2.00);

-- Resincronizacion segura de secuencias IDENTITY
SELECT setval(pg_get_serial_sequence('operativa.roles_app', 'id'), COALESCE((SELECT MAX(id) FROM operativa.roles_app), 1), (SELECT COUNT(*) > 0 FROM operativa.roles_app));
SELECT setval(pg_get_serial_sequence('operativa.usuarios', 'id'), COALESCE((SELECT MAX(id) FROM operativa.usuarios), 1), (SELECT COUNT(*) > 0 FROM operativa.usuarios));
SELECT setval(pg_get_serial_sequence('operativa.recintos', 'id'), COALESCE((SELECT MAX(id) FROM operativa.recintos), 1), (SELECT COUNT(*) > 0 FROM operativa.recintos));
SELECT setval(pg_get_serial_sequence('operativa.eventos', 'id'), COALESCE((SELECT MAX(id) FROM operativa.eventos), 1), (SELECT COUNT(*) > 0 FROM operativa.eventos));
SELECT setval(pg_get_serial_sequence('operativa.zonas', 'id'), COALESCE((SELECT MAX(id) FROM operativa.zonas), 1), (SELECT COUNT(*) > 0 FROM operativa.zonas));
SELECT setval(pg_get_serial_sequence('operativa.asientos', 'id'), COALESCE((SELECT MAX(id) FROM operativa.asientos), 1), (SELECT COUNT(*) > 0 FROM operativa.asientos));
SELECT setval(pg_get_serial_sequence('operativa.metodos_pago', 'id'), COALESCE((SELECT MAX(id) FROM operativa.metodos_pago), 1), (SELECT COUNT(*) > 0 FROM operativa.metodos_pago));