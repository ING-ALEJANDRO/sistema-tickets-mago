import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

const booleanString = (fallback) =>
    z.preprocess(
        (value) => (value === undefined || value === '' ? String(fallback) : value),
        z.enum(['true', 'false']).transform((value) => value === 'true')
    );

const envSchema = z.object({
    DB_SSL_CA: z.string().optional().default(''),
    RUN_SYNC_WORKER: booleanString(false),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_TIMEZONE: z.string().min(1).default('America/Mexico_City'),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
    JWT_EXPIRES_IN: z.string().min(1).default('8h'),
    COOKIE_SECURE: booleanString(false),

    ADMIN_CONTACT_EMAIL: z.email().default('admin@boletaje.com'),
    ADMIN_CONTACT_PHONE: z.string().min(7).default('7891000001'),

    DB_MYSQL_HOST: z.string().min(1).default('127.0.0.1'),
    DB_MYSQL_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
    DB_MYSQL_NAME: z.string().min(1).default('db_boletaje_operativa'),
    DB_MYSQL_SSL: booleanString(false),
    DB_MYSQL_SSL_REJECT_UNAUTHORIZED: booleanString(true),
    DB_MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL: booleanString(false),
    DB_MYSQL_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).default(3000),

    DB_MYSQL_ADMIN_USER: z.string().min(1),
    DB_MYSQL_ADMIN_PASSWORD: z.string().min(1),
    DB_MYSQL_ADMIN_POOL_LIMIT: z.coerce.number().int().min(1).max(20).default(3),

    DB_MYSQL_CLIENTE_USER: z.string().min(1),
    DB_MYSQL_CLIENTE_PASSWORD: z.string().min(1),
    DB_MYSQL_CLIENTE_POOL_LIMIT: z.coerce.number().int().min(1).max(50).default(5),

    DB_MYSQL_AUDITOR_USER: z.string().min(1),
    DB_MYSQL_AUDITOR_PASSWORD: z.string().min(1),
    DB_MYSQL_AUDITOR_POOL_LIMIT: z.coerce.number().int().min(1).max(20).default(2),

    DB_PG_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PG_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_PG_NAME: z.string().min(1).default('db_boletaje_respaldo'),
    DB_PG_SSL: booleanString(false),
    DB_PG_SSL_REJECT_UNAUTHORIZED: booleanString(true),
    DB_PG_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).default(3000),
    DB_PG_QUERY_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10000),

    DB_PG_ADMIN_USER: z.string().min(1),
    DB_PG_ADMIN_PASSWORD: z.string().min(1),
    DB_PG_ADMIN_POOL_LIMIT: z.coerce.number().int().min(1).max(20).default(3),

    DB_PG_CLIENTE_USER: z.string().min(1),
    DB_PG_CLIENTE_PASSWORD: z.string().min(1),
    DB_PG_CLIENTE_POOL_LIMIT: z.coerce.number().int().min(1).max(50).default(5),

    DB_PG_AUDITOR_USER: z.string().min(1),
    DB_PG_AUDITOR_PASSWORD: z.string().min(1),
    DB_PG_AUDITOR_POOL_LIMIT: z.coerce.number().int().min(1).max(20).default(2),

    FAILOVER_HEALTH_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
    FAILOVER_PROBE_TIMEOUT_MS: z.coerce.number().int().min(500).default(2000),
    SYNC_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(3000),
    SYNC_MAX_INTENTOS: z.coerce.number().int().min(1).max(50).default(5),
    SYNC_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(20)

});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error('Error de configuracion en variables de entorno (.env):');
    for (const issue of parsed.error.issues) {
        console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
}

const raw = parsed.data;

function buildSslConfig(enabled, rejectUnauthorized, caPath) {
    if (!enabled) return undefined;
    const ssl = { rejectUnauthorized };
    if (caPath) {
        const resolvedPath = path.isAbsolute(caPath)
            ? caPath
            : path.resolve(projectRoot, caPath);
        ssl.ca = fs.readFileSync(resolvedPath, 'utf8');
    }
    return ssl;
}

export const env = Object.freeze({
    nodeEnv: raw.NODE_ENV,
    isProd: raw.NODE_ENV === 'production',
    host: raw.HOST,
    port: raw.PORT,
    appTimezone: raw.APP_TIMEZONE,
    jwt: Object.freeze({
        secret: raw.JWT_SECRET,
        expiresIn: raw.JWT_EXPIRES_IN,
        cookieSecure: raw.COOKIE_SECURE
    }),
    adminContact: Object.freeze({
        email: raw.ADMIN_CONTACT_EMAIL,
        phone: raw.ADMIN_CONTACT_PHONE
    }),
    mysql: Object.freeze({
        host: raw.DB_MYSQL_HOST,
        port: raw.DB_MYSQL_PORT,
        database: raw.DB_MYSQL_NAME,
        ssl: buildSslConfig(
            raw.DB_MYSQL_SSL,
            raw.DB_MYSQL_SSL_REJECT_UNAUTHORIZED,
            raw.DB_SSL_CA
        ),
        allowPublicKeyRetrieval: raw.DB_MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL,
        connectTimeout: raw.DB_MYSQL_CONNECT_TIMEOUT_MS,
        roles: Object.freeze({
            ADMIN: Object.freeze({
                user: raw.DB_MYSQL_ADMIN_USER,
                password: raw.DB_MYSQL_ADMIN_PASSWORD,
                connectionLimit: raw.DB_MYSQL_ADMIN_POOL_LIMIT
            }),
            CLIENTE: Object.freeze({
                user: raw.DB_MYSQL_CLIENTE_USER,
                password: raw.DB_MYSQL_CLIENTE_PASSWORD,
                connectionLimit: raw.DB_MYSQL_CLIENTE_POOL_LIMIT
            }),
            AUDITOR: Object.freeze({
                user: raw.DB_MYSQL_AUDITOR_USER,
                password: raw.DB_MYSQL_AUDITOR_PASSWORD,
                connectionLimit: raw.DB_MYSQL_AUDITOR_POOL_LIMIT
            })
        })
    }),
    postgres: Object.freeze({
        host: raw.DB_PG_HOST,
        port: raw.DB_PG_PORT,
        database: raw.DB_PG_NAME,
        ssl: buildSslConfig(
            raw.DB_PG_SSL,
            raw.DB_PG_SSL_REJECT_UNAUTHORIZED,
            raw.DB_SSL_CA
        ),
        connectionTimeoutMillis: raw.DB_PG_CONNECT_TIMEOUT_MS,
        queryTimeout: raw.DB_PG_QUERY_TIMEOUT_MS,
        roles: Object.freeze({
            ADMIN: Object.freeze({
                user: raw.DB_PG_ADMIN_USER,
                password: raw.DB_PG_ADMIN_PASSWORD,
                max: raw.DB_PG_ADMIN_POOL_LIMIT
            }),
            CLIENTE: Object.freeze({
                user: raw.DB_PG_CLIENTE_USER,
                password: raw.DB_PG_CLIENTE_PASSWORD,
                max: raw.DB_PG_CLIENTE_POOL_LIMIT
            }),
            AUDITOR: Object.freeze({
                user: raw.DB_PG_AUDITOR_USER,
                password: raw.DB_PG_AUDITOR_PASSWORD,
                max: raw.DB_PG_AUDITOR_POOL_LIMIT
            })
        })
    }),
    failover: Object.freeze({
        healthIntervalMs: raw.FAILOVER_HEALTH_INTERVAL_MS,
        probeTimeoutMs: raw.FAILOVER_PROBE_TIMEOUT_MS
    }),
   sync: Object.freeze({
        runInServer: raw.RUN_SYNC_WORKER,
        workerIntervalMs: raw.SYNC_WORKER_INTERVAL_MS,
        maxIntentos: raw.SYNC_MAX_INTENTOS,
        batchSize: raw.SYNC_BATCH_SIZE
    })
});