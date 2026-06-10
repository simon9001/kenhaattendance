import { AuthService } from './auth.service.js';
import { PlatformService } from '../meetings/platform.service.js';
const authService = new AuthService();
const platformService = new PlatformService();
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
    // ─── Missing Auth Controller Methods ──────────────────────────────────────────
    async forgotPassword(c) {
        try {
            const { email } = await c.req.json();
            if (!email) {
                return c.json({ error: 'Email is required' }, 400);
            }
            await authService.forgotPassword(email);
            return c.json({ message: 'If the email exists, a password reset link has been sent.' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async verifyResetToken(c) {
        try {
            const token = c.req.query('token');
            const email = c.req.query('email');
            if (!token || !email) {
                return c.json({ error: 'Token and email are required' }, 400);
            }
            const result = await authService.verifyResetToken(token, email);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async resetPassword(c) {
        try {
            const { token, email, new_password } = await c.req.json();
            if (!token || !email || !new_password) {
                return c.json({ error: 'Token, email, and new_password are required' }, 400);
            }
            if (new_password.length < 6) {
                return c.json({ error: 'Password must be at least 6 characters' }, 400);
            }
            await authService.resetPassword(token, email, new_password);
            return c.json({ message: 'Password has been reset successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async verifyInvite(c) {
        try {
            const token = c.req.query('token');
            if (!token) {
                return c.json({ error: 'Token is required' }, 400);
            }
            const result = await authService.verifyInvite(token);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async completeInvite(c) {
        try {
            const { token, password } = await c.req.json();
            if (!token || !password) {
                return c.json({ error: 'Token and password are required' }, 400);
            }
            if (password.length < 6) {
                return c.json({ error: 'Password must be at least 6 characters' }, 400);
            }
            await authService.completeInvite(token, password);
            return c.json({ message: 'Invitation completed successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // ─── SSO Endpoints ──────────────────────────────────────────────────────────
    async googleLogin(c) {
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        const redirectUri = `${process.env.API_URL || 'http://localhost:3000'}/api/auth/google/callback`;
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            return c.json({ error: 'Google SSO not configured' }, 500);
        }
        const scope = encodeURIComponent('email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/meetings.space.readonly');
        const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&access_type=offline&prompt=consent`;
        return c.redirect(authUrl);
    }
    async googleCallback(c) {
        const code = c.req.query('code');
        const errorParam = c.req.query('error');
        const errorDesc = c.req.query('error_description');
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        if (!code) {
            if (errorParam) {
                console.error(`❌ Google OAuth callback error: ${errorParam} - ${errorDesc || ''}`);
                return c.redirect(`${frontendUrl}/sign-in?error=${encodeURIComponent(errorParam)}&error_description=${encodeURIComponent(errorDesc || '')}`);
            }
            return c.redirect(`${frontendUrl}/sign-in?error=Missing+Auth+Code`);
        }
        try {
            const redirectUri = `${process.env.API_URL || 'http://localhost:3000'}/api/auth/google/callback`;
            const res = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    code,
                    client_id: process.env.GOOGLE_CLIENT_ID || '',
                    client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
                    redirect_uri: redirectUri,
                    grant_type: 'authorization_code',
                }),
            });
            const data = await res.json();
            if (!res.ok)
                throw new Error(data.error_description || 'Google OAuth exchange failed');
            // Get user info
            const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: { Authorization: `Bearer ${data.access_token}` },
            });
            const userInfo = await userInfoRes.json();
            if (!userInfo.email)
                throw new Error('Could not get email from Google');
            // Login or register SSO user
            const ssoResult = await authService.loginOrRegisterSSO(userInfo.email, userInfo.name || '');
            // Auto-connect Google Meet platform in the background (non-blocking) so user is immediately ready
            const tokenExpiry = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
            platformService.connectPlatformDirect(ssoResult.user.id, 'GOOGLE_MEET', data.access_token, data.refresh_token || '', tokenExpiry, userInfo.email, userInfo.name || '').catch((connectErr) => {
                console.error('⚠️ Auto-connect Google Meet failed (non-blocking):', connectErr.message);
            });
            return c.redirect(`${frontendUrl}/sign-in?token=${ssoResult.access_token}&user=${encodeURIComponent(JSON.stringify(ssoResult.user))}`);
        }
        catch (error) {
            return c.redirect(`${frontendUrl}/sign-in?error=${encodeURIComponent(error.message)}`);
        }
    }
    async microsoftLogin(c) {
        const redirectUri = `${process.env.API_URL || 'http://localhost:3000'}/api/auth/microsoft/callback`;
        const clientId = process.env.TEAMS_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID;
        const authority = process.env.MICROSOFT_AUTHORITY || 'https://login.microsoftonline.com/common';
        if (!clientId) {
            return c.json({ error: 'Microsoft SSO not configured' }, 500);
        }
        const scope = encodeURIComponent('User.Read OnlineMeetings.ReadWrite offline_access');
        const loginUrl = `${authority}/oauth2/v2.0/authorize`;
        const authUrl = `${loginUrl}?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&response_mode=query&scope=${scope}`;
        return c.redirect(authUrl);
    }
    async microsoftCallback(c) {
        const code = c.req.query('code');
        const errorParam = c.req.query('error');
        const errorDesc = c.req.query('error_description');
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        if (!code) {
            if (errorParam) {
                console.error(`❌ Microsoft OAuth callback error: ${errorParam} - ${errorDesc || ''}`);
                return c.redirect(`${frontendUrl}/sign-in?error=${encodeURIComponent(errorParam)}&error_description=${encodeURIComponent(errorDesc || '')}`);
            }
            return c.redirect(`${frontendUrl}/sign-in?error=Missing+Auth+Code`);
        }
        try {
            const authority = process.env.MICROSOFT_AUTHORITY || 'https://login.microsoftonline.com/common';
            const clientId = process.env.TEAMS_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID || '';
            const clientSecret = process.env.TEAMS_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET || '';
            const redirectUri = `${process.env.API_URL || 'http://localhost:3000'}/api/auth/microsoft/callback`;
            const res = await fetch(`${authority}/oauth2/v2.0/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    client_id: clientId,
                    client_secret: clientSecret,
                    code,
                    redirect_uri: redirectUri,
                    grant_type: 'authorization_code',
                }),
            });
            const data = await res.json();
            if (!res.ok)
                throw new Error(data.error_description || 'Microsoft OAuth exchange failed');
            // Fetch user info from MS Graph
            const userRes = await fetch('https://graph.microsoft.com/v1.0/me', {
                headers: { Authorization: `Bearer ${data.access_token}` },
            });
            const userResData = await userRes.json();
            if (!userRes.ok)
                throw new Error('Failed to fetch Microsoft user info');
            const email = userResData.mail || userResData.userPrincipalName || '';
            const fullName = userResData.displayName || '';
            if (!email)
                throw new Error('Could not get email from Microsoft');
            // Login or register SSO user
            const ssoResult = await authService.loginOrRegisterSSO(email, fullName);
            // Auto-connect Microsoft Teams platform in the background (non-blocking) so user is immediately ready
            const tokenExpiry = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
            platformService.connectPlatformDirect(ssoResult.user.id, 'TEAMS', data.access_token, data.refresh_token || '', tokenExpiry, email, fullName).catch((connectErr) => {
                console.error('⚠️ Auto-connect Microsoft Teams failed (non-blocking):', connectErr.message);
            });
            return c.redirect(`${frontendUrl}/sign-in?token=${ssoResult.access_token}&user=${encodeURIComponent(JSON.stringify(ssoResult.user))}`);
        }
        catch (error) {
            return c.redirect(`${frontendUrl}/sign-in?error=${encodeURIComponent(error.message)}`);
        }
    }
}
