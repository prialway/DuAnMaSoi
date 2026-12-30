import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Server } from 'socket.io';
import { AuthStore } from './server/authStore.ts';
import { GameManager } from './server/gameManager.ts';
import { synthesizeNarrationSpeech } from './server/narrator.ts';

const configuredPort = process.env.PORT;
const PORT = configuredPort === undefined ? 3000 : Number(configuredPort);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`Invalid PORT value: ${configuredPort}`);
}
const isProd = process.env.NODE_ENV === 'production';

function extractBearer(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

function firstForwardedValue(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(',')[0].trim();
}

const ttsRateBuckets = new Map<string, number[]>();
const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_LIMIT = 12;

function allowAuthAttempt(ip: string): boolean {
  const now = Date.now();
  if (authRateBuckets.size >= 5000) {
    for (const [key, bucket] of authRateBuckets) {
      if (bucket.resetAt <= now) authRateBuckets.delete(key);
    }
  }
  let bucket = authRateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    if (!bucket && authRateBuckets.size >= 5000) return false;
    bucket = { count: 0, resetAt: now + AUTH_RATE_WINDOW_MS };
    authRateBuckets.set(ip, bucket);
  }
  if (bucket.count >= AUTH_RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

const authRateLimit: express.RequestHandler = (req, res, next) => {
  if (!allowAuthAttempt(req.ip || 'unknown')) {
    res.setHeader('Retry-After', String(Math.ceil(AUTH_RATE_WINDOW_MS / 1000)));
    res.status(429).json({ error: 'Quá nhiều lần thử. Vui lòng thử lại sau.' });
    return;
  }
  next();
};

function allowTtsRequest(key: string, maxPer30s = 18): boolean {
  const now = Date.now();
  const list = (ttsRateBuckets.get(key) ?? []).filter((ts) => now - ts < 30_000);
  if (list.length >= maxPer30s) {
    ttsRateBuckets.set(key, list);
    return false;
  }
  list.push(now);
  ttsRateBuckets.set(key, list);
  return true;
}

async function bootstrap() {
  const app = express();
  app.set('trust proxy', isProd ? 1 : false);
  app.use(express.json({ limit: '256kb' }));

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: false,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin) {
        callback(null, true);
        return;
      }

      const forwardedHost = firstForwardedValue(req.headers['x-forwarded-host']);
      const host = forwardedHost || req.headers.host;
      const forwardedProtocol = firstForwardedValue(req.headers['x-forwarded-proto']);
      const protocol = forwardedProtocol || (isProd ? 'https' : 'http');
      callback(null, Boolean(host && origin === `${protocol}://${host}`));
    },
  });

  const authStore = new AuthStore();
  const gameManager = new GameManager(io, authStore);

  io.on('connection', (socket) => {
    gameManager.registerSocket(socket);
  });

  // Health & Room Discovery APIs
  const healthCheck: express.RequestHandler = (_req, res) => {
    res.json({ ok: true });
  };
  app.get('/health', healthCheck);
  app.get('/api/health', healthCheck);

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: gameManager.getPublicRooms() });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
    const summary = gameManager.getRoomSummary(code);
    if (!summary) {
      res.status(404).json({ error: 'Không tìm thấy phòng.' });
      return;
    }
    res.json(summary);
  });

  app.get('/api/history', (_req, res) => {
    res.json({ matches: gameManager.getHistory() });
  });

  app.post('/api/narrator/tts', async (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'anon')
      .split(',')[0]
      .trim()
      .slice(0, 64);
    if (!allowTtsRequest(ip)) {
      res.status(429).json({ error: 'Quá nhiều yêu cầu giọng đọc.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 260) : '';
    if (text.length < 3) {
      res.status(400).json({ error: 'Nội dung đọc không hợp lệ.' });
      return;
    }
    try {
      const audio = await synthesizeNarrationSpeech(text);
      if (!audio) {
        res.status(503).json({ error: 'Giọng đọc AI tạm thời không khả dụng.' });
        return;
      }
      res.json(audio);
    } catch (error) {
      console.error('Narrator TTS request failed:', error);
      res.status(500).json({ error: 'Không thể tạo giọng đọc lúc này.' });
    }
  });

  // Auth APIs (scrypt hashed passwords + in-memory bearer tokens)
  app.post('/api/auth/register', authRateLimit, (req, res) => {
    const { username, password, nickname, avatarId } = req.body ?? {};
    const out = authStore.register({ username, password, nickname, avatarId });
    if (!out.ok) {
      res.status(400).json({ error: out.error });
      return;
    }
    res.status(201).json({ token: out.token, user: out.user });
  });

  app.post('/api/auth/login', authRateLimit, (req, res) => {
    const { username, password } = req.body ?? {};
    const out = authStore.login({ username, password });
    if (!out.ok) {
      res.status(401).json({ error: out.error });
      return;
    }
    res.json({ token: out.token, user: out.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    authStore.logout(extractBearer(req));
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = authStore.getByToken(extractBearer(req));
    if (!user) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    res.json({ user });
  });

  app.patch('/api/auth/profile', (req, res) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    const { nickname, avatarId } = req.body ?? {};
    const user = authStore.updateProfile(token, { nickname, avatarId });
    if (!user) {
      res.status(401).json({ error: 'Phiên đăng nhập hết hạn.' });
      return;
    }
    res.json({ user });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy API.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      throw new Error(`Production frontend build not found: ${indexFile}`);
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(indexFile);
    });
  }

  app.use(
    (
      error: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('HTTP request failed:', error);
      const status =
        typeof error.status === 'number' && error.status >= 400 && error.status < 500
          ? error.status
          : 500;
      res.status(status).json({
        error: status === 400 ? 'Nội dung yêu cầu không hợp lệ.' : 'Lỗi máy chủ.',
      });
    }
  );

  server.once('error', (error) => {
    console.error('HTTP server failed:', error);
    process.exitCode = 1;
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`THE LAST NIGHT server listening on 0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
