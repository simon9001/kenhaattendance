import * as jwt from 'jsonwebtoken';
export async function authMiddleware(c, next) {
    const authHeader = c.req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return c.json({ error: 'No token provided' }, 401);
    }
    const token = authHeader.substring(7);
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        c.set('user', decoded);
        await next();
    }
    catch (error) {
        return c.json({ error: 'Invalid or expired token' }, 401);
    }
}
export function requireRole(...roles) {
    return async (c, next) => {
        const user = c.get('user');
        if (!user) {
            return c.json({ error: 'Unauthorized' }, 401);
        }
        if (!roles.includes(user.role)) {
            return c.json({ error: 'Insufficient permissions' }, 403);
        }
        await next();
    };
}
