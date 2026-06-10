// src/middleware/auth.ts
import type { Context, Next } from 'hono';
import jwt from 'jsonwebtoken';
import type { JWTPayload } from '../types/index.js';

export interface AuthContext {
  user: JWTPayload;
}

export async function authMiddleware(c: Context, next: Next) {
  let token: string | undefined;

  // 1. Prefer Authorization header (API clients, RTK Query)
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  }

  // 2. Fallback: query param ?token=xxx (browser file-download links)
  if (!token) {
    token = c.req.query('token') || undefined;
  }

  if (!token) return c.json({ error: 'No token provided' }, 401);

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JWTPayload;
    c.set('user', decoded);
    await next();
  } catch {
    return c.json({ error: 'Invalid or expired token' }, 401);
  }
}

export function requireRole(...roles: string[]) {
  return async (c: Context, next: Next) => {
    const user = c.get('user') as JWTPayload;
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    if (!roles.includes(user.role)) return c.json({ error: 'Insufficient permissions' }, 403);
    await next();
  };
}
