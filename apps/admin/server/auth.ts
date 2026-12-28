import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Сравнение строк без утечки времени: сравниваем хеши одинаковой длины,
 * чтобы timingSafeEqual не падал на разной длине входа.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** HTTP Basic на весь дашборд: без пароля страница не грузится вовсе. */
export function basicAuth(user: string, password: string): RequestHandler {
  return (req, res, next) => {
    // Незаданный пароль — это не «пустой пароль», а отсутствие доступа.
    if (!password) {
      res.status(503).json({ error: 'admin password not configured' });
      return;
    }
    const header = req.header('authorization') ?? '';
    if (!header.startsWith('Basic ')) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Novus Admin"');
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    const name = separator >= 0 ? decoded.slice(0, separator) : '';
    const pass = separator >= 0 ? decoded.slice(separator + 1) : '';
    // Оба сравнения выполняем всегда: короткое замыкание раскрывало бы правильность логина по времени.
    const userMatches = safeEqual(name, user);
    const passwordMatches = safeEqual(pass, password);
    if (!userMatches || !passwordMatches) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Novus Admin"');
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}
