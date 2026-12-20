export function toIsoUtc(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const str = String(value).trim();
    if (!str) return null;

    // MySQL DATETIME en UTC suele llegar como 'YYYY-MM-DD HH:MM:SS'
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)
        ? `${str.replace(' ', 'T')}Z`
        : str;
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function toMysqlDatetime(value) {
    if (value === null || value === undefined) return null;
    const iso = toIsoUtc(value);
    if (!iso) return null;
    return iso.slice(0, 19).replace('T', ' ');
}

export function toDateOnly(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        const y = value.getFullYear();
        const m = String(value.getMonth() + 1).padStart(2, '0');
        const d = String(value.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const str = String(value).trim();
    return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : str;
}

export function parseJsonField(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
        return JSON.parse(value);
    }
    return value;
}