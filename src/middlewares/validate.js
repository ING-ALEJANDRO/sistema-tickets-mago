import { AppError } from '../utils/AppError.js';

export function validate(schema, source = 'body') {
    return (req, _res, next) => {
        const result = schema.safeParse(req[source]);
        if (!result.success) {
            const details = result.error.issues.map((issue) => ({
                field: issue.path.join('.'),
                message: issue.message
            }));
            next(AppError.badRequest('Datos de entrada no validos.', details));
            return;
        }

        req.validated = {
            ...(req.validated ?? {}),
            [source]: result.data
        };

        if (source === 'body') {
            req.body = result.data;
        }

        next();
    };
}