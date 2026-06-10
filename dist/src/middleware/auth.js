import jwt from 'jsonwebtoken';
export async function authMiddleware(c, next) {
    let token;
    // 1. Prefer Authorization header (API clients, RTK Query)
    const authHeader = c.req.header('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.substring(7);
    }
    // 2. Fallback: query param ?token=xxx (browser file-download links)
    if (!token) {
        token = c.req.query('token') || undefined;
    }
    if (!token)
        return c.json({ error: 'No token provided' }, 401);
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        c.set('user', decoded);
        await next();
    }
    catch {
        return c.json({ error: 'Invalid or expired token' }, 401);
    }
}
export function requireRole(...roles) {
    return async (c, next) => {
        const user = c.get('user');
        if (!user)
            return c.json({ error: 'Unauthorized' }, 401);
        if (!roles.includes(user.role))
            return c.json({ error: 'Insufficient permissions' }, 403);
        await next();
    };
}
