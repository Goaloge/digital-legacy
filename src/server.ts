import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import view from '@fastify/view';
import fstatic from '@fastify/static';
import ejs from 'ejs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config, isProd } from './config.js';
import './db.js'; // initialisiert die Datenbank
import { startScheduler } from './deadman.js';
import { getSetting } from './settings.js';
import { currentLang, t } from './i18n.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAppRoutes } from './routes/app.js';
import { registerReleaseRoutes } from './routes/release.js';

declare module 'fastify' {
  interface FastifyReply {
    locals?: Record<string, unknown>;
  }
}

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = Fastify({
  logger: isProd ? true : { transport: undefined },
  bodyLimit: 25 * 1024 * 1024, // 25 MB
});

await app.register(cookie, { secret: config.SESSION_SECRET });
await app.register(formbody);
await app.register(multipart, { limits: { fileSize: 20 * 1024 * 1024 } });
await app.register(view, {
  engine: { ejs },
  root: join(__dirname, 'views'),
  layout: 'layout.ejs',
});
await app.register(fstatic, {
  root: join(__dirname, 'public'),
  prefix: '/public/',
});

// Bezeichnung (brand), Sprache und Übersetzungsfunktion in jede Ansicht geben.
app.addHook('preHandler', async (_req, reply) => {
  const lang = currentLang();
  reply.locals = {
    ...(reply.locals ?? {}),
    brand: getSetting('brand_name'),
    lang,
    t: (s: string, vars?: Record<string, string | number>) => t(lang, s, vars),
  };
});

await app.register(registerAuthRoutes);
await app.register(registerAppRoutes);
await app.register(registerReleaseRoutes);

startScheduler();

try {
  await app.listen({ port: config.PORT, host: config.HOST });
  console.log(`✅ Digitale Nachlassverwaltung läuft auf ${config.BASE_URL}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
