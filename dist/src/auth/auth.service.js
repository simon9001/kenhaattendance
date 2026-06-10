// src/auth/auth.service.ts
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { db, adminDb } from '../config/database.js';
import { comparePassword, hashPassword } from '../utils/password.js';
import { EmailService } from '../utils/email.service.js';
export class AuthService {
    emailService;
    constructor() {
        this.emailService = new EmailService();
    }
    generateAccessToken(user) {
        const payload = {
            id: user.id,
            email: user.email,
            role: user.role,
            organization_id: user.organization_id,
        };
        return jwt.sign(payload, process.env.JWT_SECRET, {
            expiresIn: (process.env.JWT_EXPIRES_IN || '15m'),
        });
    }
    generateRefreshToken(userId) {
        return jwt.sign({ userId }, process.env.JWT_REFRESH_SECRET, {
            expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '7d'),
        });
    }
    async login(credentials) {
        // Get user from database
        const { data: user, error } = await adminDb
            .from('users')
            .select('*')
            .eq('email', credentials.email)
            .single();
        if (error || !user) {
            throw new Error('Invalid credentials');
        }
        // Check if user is active
        if (user.status !== 'ACTIVE') {
            throw new Error('Account is not active');
        }
        // Verify password
        const isValidPassword = await comparePassword(credentials.password, user.password_hash);
        if (!isValidPassword) {
            throw new Error('Invalid credentials');
        }
        // Update last login
        await adminDb
            .from('users')
            .update({ last_login: new Date() })
            .eq('id', user.id);
        // Generate tokens
        const accessToken = this.generateAccessToken(user);
        const refreshToken = this.generateRefreshToken(user.id);
        // Store refresh token in database
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7); // 7 days
        await adminDb
            .from('refresh_tokens')
            .insert({
            user_id: user.id,
            token: refreshToken,
            expires_at: expiresAt,
        });
        return {
            access_token: accessToken,
            refresh_token: refreshToken,
            user: {
                id: user.id,
                email: user.email,
                full_name: user.full_name,
                role: user.role,
                organization_id: user.organization_id,
            },
        };
    }
    async register(userData) {
        // Check if user already exists
        const { data: existingUser } = await adminDb
            .from('users')
            .select('id')
            .eq('email', userData.email)
            .single();
        if (existingUser) {
            throw new Error('User already exists with this email');
        }
        // Hash password
        const passwordHash = await hashPassword(userData.password);
        // Create organization if not provided (for new organizations)
        let organizationId = userData.organization_id;
        if (!organizationId) {
            // Create new organization
            const { data: org, error: orgError } = await adminDb
                .from('organizations')
                .insert({
                name: `${userData.email.split('@')[1]?.split('.')[0] || 'Default'} Organization`,
            })
                .select()
                .single();
            if (orgError) {
                console.error('Org Creation Error:', orgError);
                throw new Error(`Failed to create organization: ${orgError.message}`);
            }
            organizationId = org.id;
        }
        // Create user
        const { data: user, error } = await adminDb
            .from('users')
            .insert({
            full_name: userData.full_name,
            email: userData.email,
            password_hash: passwordHash,
            role: userData.role || 'PARTICIPANT',
            organization_id: organizationId,
            status: 'ACTIVE',
        })
            .select()
            .single();
        if (error) {
            throw new Error('Failed to create user');
        }
        // Generate tokens
        const accessToken = this.generateAccessToken(user);
        const refreshToken = this.generateRefreshToken(user.id);
        // Store refresh token
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        await adminDb
            .from('refresh_tokens')
            .insert({
            user_id: user.id,
            token: refreshToken,
            expires_at: expiresAt,
        });
        return {
            access_token: accessToken,
            refresh_token: refreshToken,
            user: {
                id: user.id,
                email: user.email,
                full_name: user.full_name,
                role: user.role,
                organization_id: user.organization_id,
            },
        };
    }
    async refreshToken(refreshToken) {
        // Verify refresh token
        try {
            const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
            // Check if token exists in database and is not revoked
            const { data: tokenData, error } = await db
                .from('refresh_tokens')
                .select('*')
                .eq('token', refreshToken)
                .eq('revoked', false)
                .single();
            if (error || !tokenData || new Date(tokenData.expires_at) < new Date()) {
                throw new Error('Invalid refresh token');
            }
            // Get user
            const { data: user, error: userError } = await db
                .from('users')
                .select('*')
                .eq('id', decoded.userId)
                .single();
            if (userError || !user) {
                throw new Error('User not found');
            }
            // Generate new access token
            const accessToken = this.generateAccessToken(user);
            return { access_token: accessToken };
        }
        catch (error) {
            throw new Error('Invalid refresh token');
        }
    }
    async logout(refreshToken) {
        // Revoke the refresh token
        await adminDb
            .from('refresh_tokens')
            .update({ revoked: true })
            .eq('token', refreshToken);
    }
    async changePassword(userId, oldPassword, newPassword) {
        // Get user
        const { data: user, error } = await db
            .from('users')
            .select('password_hash')
            .eq('id', userId)
            .single();
        if (error || !user) {
            throw new Error('User not found');
        }
        // Verify old password
        const isValid = await comparePassword(oldPassword, user.password_hash);
        if (!isValid) {
            throw new Error('Current password is incorrect');
        }
        // Hash new password
        const newPasswordHash = await hashPassword(newPassword);
        // Update password
        await db
            .from('users')
            .update({ password_hash: newPasswordHash })
            .eq('id', userId);
        // Revoke all refresh tokens for this user
        await db
            .from('refresh_tokens')
            .update({ revoked: true })
            .eq('user_id', userId);
    }
    async getUserById(userId) {
        const { data: user, error } = await adminDb
            .from('users')
            .select('id, email, full_name, role, organization_id, status, created_at, last_login')
            .eq('id', userId)
            .single();
        if (error) {
            throw new Error('User not found');
        }
        return user;
    }
    // ─── Missing Auth Endpoints Implementation ─────────────────────────────────
    async forgotPassword(email) {
        const { data: user, error } = await adminDb
            .from('users')
            .select('*')
            .eq('email', email)
            .single();
        if (error || !user) {
            // Return success silently for security
            return;
        }
        // Generate short-lived password reset token linked to user's password hash
        const resetSecret = process.env.JWT_SECRET + user.password_hash;
        const token = jwt.sign({ userId: user.id }, resetSecret, { expiresIn: '1h' });
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        const resetUrl = `${frontendUrl}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
        await this.emailService.sendPasswordResetEmail(email, resetUrl);
    }
    async verifyResetToken(token, email) {
        try {
            const { data: user, error } = await adminDb
                .from('users')
                .select('*')
                .eq('email', email)
                .single();
            if (error || !user) {
                return { valid: false };
            }
            const resetSecret = process.env.JWT_SECRET + user.password_hash;
            jwt.verify(token, resetSecret);
            return { valid: true };
        }
        catch {
            return { valid: false };
        }
    }
    async resetPassword(token, email, newPassword) {
        const { data: user, error } = await adminDb
            .from('users')
            .select('*')
            .eq('email', email)
            .single();
        if (error || !user) {
            throw new Error('User not found');
        }
        const resetSecret = process.env.JWT_SECRET + user.password_hash;
        try {
            jwt.verify(token, resetSecret);
        }
        catch {
            throw new Error('Password reset token is invalid or has expired');
        }
        const passwordHash = await hashPassword(newPassword);
        await adminDb
            .from('users')
            .update({ password_hash: passwordHash })
            .eq('id', user.id);
        // Revoke all refresh tokens for this user
        await adminDb
            .from('refresh_tokens')
            .update({ revoked: true })
            .eq('user_id', user.id);
    }
    async verifyInvite(token) {
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            return {
                email: decoded.email,
                name: decoded.name || decoded.email.split('@')[0] || 'User',
            };
        }
        catch {
            throw new Error('Invitation link is invalid or has expired');
        }
    }
    async completeInvite(token, password) {
        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        }
        catch {
            throw new Error('Invitation link is invalid or has expired');
        }
        const passwordHash = await hashPassword(password);
        // Find if user already exists (e.g. pre-created in INACTIVE state)
        const { data: existingUser } = await adminDb
            .from('users')
            .select('*')
            .eq('email', decoded.email)
            .single();
        if (existingUser) {
            await adminDb
                .from('users')
                .update({
                password_hash: passwordHash,
                status: 'ACTIVE',
                full_name: decoded.name || existingUser.full_name,
            })
                .eq('id', existingUser.id);
        }
        else {
            // Create user if not exists
            let organizationId = decoded.organization_id;
            if (!organizationId) {
                // Fallback or default
                const { data: org } = await adminDb
                    .from('organizations')
                    .insert({ name: 'Default Organization' })
                    .select()
                    .single();
                organizationId = org?.id;
            }
            await adminDb
                .from('users')
                .insert({
                email: decoded.email,
                full_name: decoded.name || decoded.email.split('@')[0],
                password_hash: passwordHash,
                role: decoded.role || 'PARTICIPANT',
                organization_id: organizationId,
                status: 'ACTIVE',
            });
        }
    }
    async loginOrRegisterSSO(email, fullName) {
        // 1. Try to get user
        const { data: user, error } = await adminDb
            .from('users')
            .select('*')
            .eq('email', email)
            .single();
        let dbUser = user;
        if (error || !user) {
            // 2. If user does not exist, register them
            // Generate a random secure password hash
            const randomPassword = crypto.randomUUID();
            const passwordHash = await hashPassword(randomPassword);
            // Get or create organization
            let organizationId;
            const domain = email.split('@')[1]?.split('.')[0] || 'Default';
            const orgName = `${domain.charAt(0).toUpperCase() + domain.slice(1)} Organization`;
            const { data: org, error: orgError } = await adminDb
                .from('organizations')
                .insert({ name: orgName })
                .select()
                .single();
            if (orgError) {
                // Try to find any existing organization to assign to
                const { data: fallbackOrg } = await adminDb
                    .from('organizations')
                    .select('id')
                    .limit(1)
                    .single();
                organizationId = fallbackOrg?.id;
            }
            else {
                organizationId = org.id;
            }
            // Create user
            const { data: newUser, error: createError } = await adminDb
                .from('users')
                .insert({
                full_name: fullName || email.split('@')[0] || 'SSO User',
                email: email,
                password_hash: passwordHash,
                role: 'PARTICIPANT',
                organization_id: organizationId,
                status: 'ACTIVE',
            })
                .select()
                .single();
            if (createError) {
                throw new Error(`Failed to create SSO user: ${createError.message}`);
            }
            dbUser = newUser;
        }
        else {
            // Check status
            if (dbUser.status !== 'ACTIVE') {
                throw new Error('Account is not active');
            }
        }
        // 3. Generate tokens
        const accessToken = this.generateAccessToken(dbUser);
        const refreshToken = this.generateRefreshToken(dbUser.id);
        // 4. Update last login and store refresh token in parallel
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7); // 7 days
        await Promise.all([
            adminDb
                .from('users')
                .update({ last_login: new Date() })
                .eq('id', dbUser.id),
            adminDb
                .from('refresh_tokens')
                .insert({
                user_id: dbUser.id,
                token: refreshToken,
                expires_at: expiresAt,
            })
        ]);
        return {
            access_token: accessToken,
            refresh_token: refreshToken,
            user: {
                id: dbUser.id,
                email: dbUser.email,
                full_name: dbUser.full_name,
                role: dbUser.role,
                organization_id: dbUser.organization_id,
            },
        };
    }
}
