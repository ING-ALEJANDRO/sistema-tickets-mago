import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getFailoverStatus } from './config/failoverManager.js';
import { attachUserIfPresent } from './middlewares/auth.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import routes from './routes/index.js';
import { UPLOADS_DIR, ensureUploadsDir } from './utils/uploads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

app.disable('x-powered-by');
if (env.isProd) {
    app.set('trust proxy', 1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(
    helmet({
        hsts: env.isProd ? undefined : false,
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:"],
                scriptSrc: ["'self'"],
                connectSrc: ["'self'"],
                upgradeInsecureRequests: env.isProd ? [] : null
            }
        }
    })
);

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
ensureUploadsDir();
app.use('/uploads', express.static(UPLOADS_DIR));

app.use(attachUserIfPresent);
app.use((req, res, next) => {
    res.locals.failoverStatus = getFailoverStatus();
    res.locals.adminContact = env.adminContact;
    res.locals.currentPath = req.path;
    next();
});

app.use(routes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;