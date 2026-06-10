// src/services/auth.service.ts
import * as jwt from 'jsonwebtoken';
import { db } from '../config/database.js';
import { comparePassword, hashPassword } from '../utils/password.js';
export class AuthService {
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
        const { data: user, error } = await db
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
        await db
            .from('users')
            .update({ last_login: new Date() })
            .eq('id', user.id);
        // Generate tokens
        const accessToken = this.generateAccessToken(user);
        const refreshToken = this.generateRefreshToken(user.id);
        // Store refresh token in database
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7); // 7 days
        await db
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
        const { data: existingUser } = await db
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
            const { data: org, error: orgError } = await db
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
        const { data: user, error } = await db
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
        await db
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
        await db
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
        const { data: user, error } = await db
            .from('users')
            .select('id, email, full_name, role, organization_id, status, created_at, last_login')
            .eq('id', userId)
            .single();
        if (error) {
            throw new Error('User not found');
        }
        return user;
    }
}
