import { AuthService } from './auth.service.js';
const authService = new AuthService();
export class AuthController {
    async login(c) {
        try {
            const { email, password } = await c.req.json();
            if (!email || !password) {
                return c.json({ error: 'Email and password are required' }, 400);
            }
            const result = await authService.login({ email, password });
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 401);
        }
    }
    async register(c) {
        try {
            const { full_name, email, password, role, organization_id } = await c.req.json();
            if (!full_name || !email || !password) {
                return c.json({ error: 'Full name, email, and password are required' }, 400);
            }
            if (password.length < 6) {
                return c.json({ error: 'Password must be at least 6 characters' }, 400);
            }
            const result = await authService.register({
                full_name,
                email,
                password,
                role,
                organization_id,
            });
            return c.json(result, 201);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async refresh(c) {
        try {
            const { refresh_token } = await c.req.json();
            if (!refresh_token) {
                return c.json({ error: 'Refresh token is required' }, 400);
            }
            const result = await authService.refreshToken(refresh_token);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 401);
        }
    }
    async logout(c) {
        try {
            const { refresh_token } = await c.req.json();
            if (refresh_token) {
                await authService.logout(refresh_token);
            }
            return c.json({ message: 'Logged out successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async getProfile(c) {
        try {
            const user = c.get('user');
            const userData = await authService.getUserById(user.id);
            return c.json(userData);
        }
        catch (error) {
            return c.json({ error: error.message }, 404);
        }
    }
    async changePassword(c) {
        try {
            const { old_password, new_password } = await c.req.json();
            const user = c.get('user');
            if (!old_password || !new_password) {
                return c.json({ error: 'Old password and new password are required' }, 400);
            }
            if (new_password.length < 6) {
                return c.json({ error: 'New password must be at least 6 characters' }, 400);
            }
            await authService.changePassword(user.id, old_password, new_password);
            return c.json({ message: 'Password changed successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
}
