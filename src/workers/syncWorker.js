import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { closeAllPools } from '../config/pools.js';
import { ejecutarCicloSincronizacion } from '../services/syncService.js';

let running = false;
let shuttingDown = false;
let timer = null;
let inFlightPromise = null;

function hasActivity(stats) {
    return (
        stats.processed > 0 ||
        stats.synced > 0 ||
        stats.conflicts > 0 ||
        stats.errors > 0 ||
        stats.aborted
    );
}

async function runTick() {
    if (running || shuttingDown) return;
    running = true;

    inFlightPromise = (async () => {
        try {
            const { status, pgToMysql, mysqlToPg } = await ejecutarCicloSincronizacion();
            if (hasActivity(pgToMysql)) {
                logger.info('Ciclo sync PG -> MySQL', pgToMysql);
            }
            if (hasActivity(mysqlToPg)) {
                logger.info('Ciclo sync MySQL -> PG', mysqlToPg);
            }
            if (!status.mysqlUp || !status.postgresUp) {
                logger.warn('Worker operando con motor degradado', {
                    state: status.state,
                    activeEngine: status.activeEngine,
                    mysqlUp: status.mysqlUp,
                    postgresUp: status.postgresUp
                });
            }
        } catch (err) {
            logger.error('Error inesperado en ciclo de syncWorker', err);
        } finally {
            running = false;
            inFlightPromise = null;
        }
    })();

    await inFlightPromise;
}

async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Deteniendo syncWorker (${signal})...`);

    if (timer) {
        clearInterval(timer);
        timer = null;
    }

    if (inFlightPromise) {
        await inFlightPromise;
    }

    await closeAllPools();
    logger.info('syncWorker detenido limpiamente.');
    process.exit(0);
}

process.on('SIGINT', () => {
    shutdown('SIGINT').catch(() => process.exit(1));
});
process.on('SIGTERM', () => {
    shutdown('SIGTERM').catch(() => process.exit(1));
});

logger.info('Iniciando syncWorker...', {
    intervalMs: env.sync.workerIntervalMs,
    maxIntentos: env.sync.maxIntentos,
    batchSize: env.sync.batchSize
});

await runTick();

if (!shuttingDown) {
    timer = setInterval(() => {
        runTick().catch((err) => {
            logger.error('Error no capturado en intervalo de syncWorker', err);
        });
    }, env.sync.workerIntervalMs);
}