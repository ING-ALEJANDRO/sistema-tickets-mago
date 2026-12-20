import os from 'node:os';
import app from './app.js';
import { env } from './config/env.js';
import {
    runHealthCheck,
    startFailoverMonitor,
    stopFailoverMonitor
} from './config/failoverManager.js';
import { logger } from './config/logger.js';
import { closeAllPools } from './config/pools.js';
import { ejecutarCicloSincronizacion } from './services/syncService.js';

function getLanUrls(port) {
    const urls = [];
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
        for (const net of entries ?? []) {
            if (net.family === 'IPv4' && !net.internal) {
                urls.push(`http://${net.address}:${port}`);
            }
        }
    }
    return urls;
}

function hasSyncActivity(stats) {
    return (
        stats.processed > 0 ||
        stats.synced > 0 ||
        stats.conflicts > 0 ||
        stats.errors > 0 ||
        stats.aborted
    );
}

let shuttingDown = false;
let syncRunning = false;
let syncTimer = null;
let syncInFlightPromise = null;

async function runSyncTick() {
    if (syncRunning || shuttingDown) return;
    syncRunning = true;

    syncInFlightPromise = (async () => {
        try {
            const { status, pgToMysql, mysqlToPg } = await ejecutarCicloSincronizacion();
            if (hasSyncActivity(pgToMysql)) {
                logger.info('Ciclo sync PG -> MySQL', pgToMysql);
            }
            if (hasSyncActivity(mysqlToPg)) {
                logger.info('Ciclo sync MySQL -> PG', mysqlToPg);
            }
            if (!status.mysqlUp || !status.postgresUp) {
                logger.warn('SyncWorker embebido operando con motor degradado', {
                    state: status.state,
                    activeEngine: status.activeEngine,
                    mysqlUp: status.mysqlUp,
                    postgresUp: status.postgresUp
                });
            }
        } catch (err) {
            logger.error('Error inesperado en ciclo de syncWorker embebido', err);
        } finally {
            syncRunning = false;
            syncInFlightPromise = null;
        }
    })();

    await syncInFlightPromise;
}

function startEmbeddedSyncWorker() {
    if (!env.sync.runInServer) return;

    logger.info('Iniciando syncWorker embebido en server.js...', {
        intervalMs: env.sync.workerIntervalMs,
        maxIntentos: env.sync.maxIntentos,
        batchSize: env.sync.batchSize
    });

    runSyncTick().catch((err) => {
        logger.error('Error inicial en syncWorker embebido', err);
    });

    syncTimer = setInterval(() => {
        runSyncTick().catch((err) => {
            logger.error('Error no capturado en intervalo de syncWorker embebido', err);
        });
    }, env.sync.workerIntervalMs);
}

function stopEmbeddedSyncWorker() {
    if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
    }
}

const initialStatus = await runHealthCheck();
logger.info('Estado inicial de bases de datos', {
    state: initialStatus.state,
    activeEngine: initialStatus.activeEngine,
    mysqlUp: initialStatus.mysqlUp,
    postgresUp: initialStatus.postgresUp
});

startFailoverMonitor();
startEmbeddedSyncWorker();

const server = app.listen(env.port, env.host, () => {
    logger.info(`Servidor escuchando en http://localhost:${env.port}`);
    if (env.host === '0.0.0.0') {
        const lanUrls = getLanUrls(env.port);
        if (lanUrls.length > 0) {
            logger.info('Accesible en red local (LAN)', { urls: lanUrls });
        }
    }
});

async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Cerrando servidor (${signal})...`);

    const forceTimer = setTimeout(() => {
        logger.warn('Tiempo de espera agotado; forzando salida.');
        process.exit(1);
    }, 10000);
    forceTimer.unref?.();

    stopFailoverMonitor();
    stopEmbeddedSyncWorker();
    server.closeAllConnections?.();

    await new Promise((resolve) => {
        server.close(() => resolve());
    });

    if (syncInFlightPromise) {
        await syncInFlightPromise;
    }

    await closeAllPools();
    logger.info('Servidor detenido limpiamente.');
    process.exit(0);
}

process.on('SIGINT', () => {
    shutdown('SIGINT').catch(() => process.exit(1));
});
process.on('SIGTERM', () => {
    shutdown('SIGTERM').catch(() => process.exit(1));
});
process.on('unhandledRejection', (reason) => {
    logger.error('Promesa rechazada no controlada', reason);
});