import { env } from '../config/env.js';
import { runHealthCheck } from '../config/failoverManager.js';

export async function getHealth(req, res) {
    const status = await runHealthCheck();
    const canSeeErrors =
        !env.isProd ||
        req.user?.rol === 'ADMIN' ||
        req.user?.rol === 'AUDITOR';

    const payload = {
        state: status.state,
        activeEngine: status.activeEngine,
        mysqlUp: status.mysqlUp,
        postgresUp: status.postgresUp,
        pendingPgToMysql: status.pendingPgToMysql,
        conflictsPgToMysql: status.conflictsPgToMysql,
        pendingMysqlToPg: status.pendingMysqlToPg,
        conflictsMysqlToPg: status.conflictsMysqlToPg,
        lastMysqlCheckAt: status.lastMysqlCheckAt,
        lastPostgresCheckAt: status.lastPostgresCheckAt,
        lastTransitionAt: status.lastTransitionAt,
        ...(canSeeErrors
            ? {
                  lastMysqlError: status.lastMysqlError,
                  lastPostgresError: status.lastPostgresError
              }
            : {})
    };

    const bothDown = status.mysqlUp === false && status.postgresUp === false;
    res.set('X-DB-Engine', status.activeEngine);
    res.status(bothDown ? 503 : 200).json({
        ok: !bothDown,
        data: payload
    });
}