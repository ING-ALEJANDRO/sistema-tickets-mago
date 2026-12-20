function write(level, message, meta) {
    const timestamp = new Date().toISOString();
    const prefix = `[${timestamp}] [${level}]`;

    if (meta === undefined) {
        console[level === 'ERROR' ? 'error' : level === 'WARN' ? 'warn' : 'log'](
            `${prefix} ${message}`
        );
        return;
    }

    const serialized =
        meta instanceof Error
            ? { name: meta.name, code: meta.code, message: meta.message }
            : meta;

    console[level === 'ERROR' ? 'error' : level === 'WARN' ? 'warn' : 'log'](
        `${prefix} ${message} ${JSON.stringify(serialized)}`
    );
}

export const logger = Object.freeze({
    info: (message, meta) => write('INFO', message, meta),
    warn: (message, meta) => write('WARN', message, meta),
    error: (message, meta) => write('ERROR', message, meta)
});