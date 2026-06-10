// src/services/user.service.ts
import dotenv from 'dotenv';
import { adminDb as db } from '../config/database.js';
import { hashPassword } from '../utils/password.js';
dotenv.config();
export class UserService {
    async createUser(userData) {
        // Validate required fields
        if (!userData.full_name || !userData.email || !userData.password || !userData.role) {
            throw new Error('Missing required fields: full_name, email, password, role are required');
        }
        // Validate email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(userData.email)) {
            throw new Error('Invalid email format');
        }
        // Validate password length
        if (userData.password.length < 6) {
            throw new Error('Password must be at least 6 characters');
        }
        // Validate role
        const validRoles = ['ADMIN', 'HR', 'TRAINER', 'PARTICIPANT'];
        if (!validRoles.includes(userData.role)) {
            throw new Error('Invalid role. Must be ADMIN, HR, TRAINER, or PARTICIPANT');
        }
        // Check if user already exists
        const { data: existingUser } = await db
            .from('users')
            .select('id')
            .eq('email', userData.email)
            .single();
        if (existingUser) {
            throw new Error('User with this email already exists');
        }
        // Hash password
        const passwordHash = await hashPassword(userData.password);
        // If no organization_id provided, check if we need to create one or use default
        let organizationId = userData.organization_id;
        if (!organizationId) {
            // Get or create default organization (optional)
            const { data: defaultOrg } = await db
                .from('organizations')
                .select('id')
                .limit(1)
                .single();
            if (defaultOrg) {
                organizationId = defaultOrg.id;
            }
            else {
                // Create a default organization if none exists
                const { data: newOrg, error: orgError } = await db
                    .from('organizations')
                    .insert({ name: 'Default Organization' })
                    .select()
                    .single();
                if (orgError) {
                    throw new Error('Failed to create organization');
                }
                organizationId = newOrg.id;
            }
        }
        // Create user
        const { data: user, error } = await db
            .from('users')
            .insert({
            full_name: userData.full_name,
            email: userData.email,
            password_hash: passwordHash,
            role: userData.role,
            organization_id: organizationId,
            status: userData.status || 'ACTIVE',
        })
            .select()
            .single();
        if (error) {
            throw new Error(`Failed to create user: ${error.message}`);
        }
        // Get organization name
        const { data: organization } = await db
            .from('organizations')
            .select('name')
            .eq('id', user.organization_id)
            .single();
        return this.mapToResponseDTO(user, organization?.name);
    }
    async getAllUsers(filters = {}) {
        let query = db.from('users').select('*', { count: 'exact' });
        // Apply filters
        if (filters.role) {
            query = query.eq('role', filters.role);
        }
        if (filters.status) {
            query = query.eq('status', filters.status);
        }
        if (filters.organization_id) {
            query = query.eq('organization_id', filters.organization_id);
        }
        if (filters.search && filters.search.trim()) {
            query = query.or(`full_name.ilike.%${filters.search}%,email.ilike.%${filters.search}%`);
        }
        // Pagination
        const page = Math.max(1, filters.page || 1);
        const limit = Math.min(100, Math.max(1, filters.limit || 10)); // Max 100 items per page
        const offset = (page - 1) * limit;
        query = query.range(offset, offset + limit - 1);
        query = query.order('created_at', { ascending: false });
        const { data: users, error, count } = await query;
        if (error) {
            throw new Error(`Failed to fetch users: ${error.message}`);
        }
        // Get organization names for all users
        const organizationIds = [...new Set(users?.map(u => u.organization_id) || [])];
        let orgMap = new Map();
        if (organizationIds.length > 0) {
            const { data: organizations } = await db
                .from('organizations')
                .select('id, name')
                .in('id', organizationIds);
            orgMap = new Map(organizations?.map(o => [o.id, o.name]) || []);
        }
        const userResponses = users?.map(user => this.mapToResponseDTO(user, orgMap.get(user.organization_id))) || [];
        return {
            users: userResponses,
            total: count || 0,
            page,
            totalPages: Math.ceil((count || 0) / limit),
        };
    }
    async getUserById(id) {
        if (!id) {
            throw new Error('User ID is required');
        }
        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('id', id)
            .single();
        if (error || !user) {
            throw new Error('User not found');
        }
        // Get organization name
        const { data: organization } = await db
            .from('organizations')
            .select('name')
            .eq('id', user.organization_id)
            .single();
        return this.mapToResponseDTO(user, organization?.name);
    }
    async getUserByEmail(email) {
        if (!email) {
            throw new Error('Email is required');
        }
        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('email', email)
            .single();
        if (error || !user) {
            throw new Error('User not found');
        }
        // Get organization name
        const { data: organization } = await db
            .from('organizations')
            .select('name')
            .eq('id', user.organization_id)
            .single();
        return this.mapToResponseDTO(user, organization?.name);
    }
    async updateUser(id, userData) {
        if (!id) {
            throw new Error('User ID is required');
        }
        // Check if user exists
        const { data: existingUser, error: checkError } = await db
            .from('users')
            .select('id, email, role, organization_id')
            .eq('id', id)
            .single();
        if (checkError || !existingUser) {
            throw new Error('User not found');
        }
        // If email is being updated, check if new email is already taken
        if (userData.email && userData.email !== existingUser.email) {
            const { data: emailExists } = await db
                .from('users')
                .select('id')
                .eq('email', userData.email)
                .neq('id', id)
                .single();
            if (emailExists) {
                throw new Error('Email already in use by another user');
            }
        }
        // Validate role if being updated
        if (userData.role) {
            const validRoles = ['ADMIN', 'HR', 'TRAINER', 'PARTICIPANT'];
            if (!validRoles.includes(userData.role)) {
                throw new Error('Invalid role. Must be ADMIN, HR, TRAINER, or PARTICIPANT');
            }
        }
        // Validate status if being updated
        if (userData.status) {
            const validStatuses = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
            if (!validStatuses.includes(userData.status)) {
                throw new Error('Invalid status. Must be ACTIVE, INACTIVE, or SUSPENDED');
            }
        }
        // Prepare update data
        const updateData = {};
        if (userData.full_name)
            updateData.full_name = userData.full_name;
        if (userData.email)
            updateData.email = userData.email;
        if (userData.role)
            updateData.role = userData.role;
        if (userData.status)
            updateData.status = userData.status;
        if (userData.organization_id)
            updateData.organization_id = userData.organization_id;
        // If no data to update, return existing user
        if (Object.keys(updateData).length === 0) {
            return this.getUserById(id);
        }
        // Update user
        const { data: user, error } = await db
            .from('users')
            .update(updateData)
            .eq('id', id)
            .select()
            .single();
        if (error) {
            throw new Error(`Failed to update user: ${error.message}`);
        }
        // Get organization name
        const { data: organization } = await db
            .from('organizations')
            .select('name')
            .eq('id', user.organization_id)
            .single();
        return this.mapToResponseDTO(user, organization?.name);
    }
    async deleteUser(id) {
        if (!id) {
            throw new Error('User ID is required');
        }
        // Check if user exists
        const { data: existingUser, error: checkError } = await db
            .from('users')
            .select('id, role')
            .eq('id', id)
            .single();
        if (checkError || !existingUser) {
            throw new Error('User not found');
        }
        // Prevent deletion of the last ADMIN user
        if (existingUser.role === 'ADMIN') {
            const { count, error: countError } = await db
                .from('users')
                .select('id', { count: 'exact', head: true })
                .eq('role', 'ADMIN');
            if (countError) {
                throw new Error(`Failed to check admin count: ${countError.message}`);
            }
            if (count === 1) {
                throw new Error('Cannot delete the last admin user');
            }
        }
        // First, revoke all refresh tokens for this user
        const { error: tokenError } = await db
            .from('refresh_tokens')
            .update({ revoked: true })
            .eq('user_id', id);
        if (tokenError) {
            console.error('Failed to revoke refresh tokens:', tokenError);
            // Continue with deletion even if token revocation fails
        }
        // Delete user (cascade will handle related records due to foreign keys)
        const { error } = await db
            .from('users')
            .delete()
            .eq('id', id);
        if (error) {
            throw new Error(`Failed to delete user: ${error.message}`);
        }
    }
    async resetUserPassword(id, newPassword) {
        if (!id) {
            throw new Error('User ID is required');
        }
        if (!newPassword) {
            throw new Error('New password is required');
        }
        if (newPassword.length < 6) {
            throw new Error('Password must be at least 6 characters');
        }
        // Check if user exists
        const { data: existingUser, error: checkError } = await db
            .from('users')
            .select('id')
            .eq('id', id)
            .single();
        if (checkError || !existingUser) {
            throw new Error('User not found');
        }
        // Hash new password
        const passwordHash = await hashPassword(newPassword);
        // Update password
        const { error } = await db
            .from('users')
            .update({ password_hash: passwordHash })
            .eq('id', id);
        if (error) {
            throw new Error(`Failed to reset password: ${error.message}`);
        }
        // Revoke all refresh tokens for this user
        const { error: tokenError } = await db
            .from('refresh_tokens')
            .update({ revoked: true })
            .eq('user_id', id);
        if (tokenError) {
            console.error('Failed to revoke refresh tokens:', tokenError);
            // Don't throw error here, password reset was successful
        }
    }
    async getUsersByOrganization(organizationId) {
        if (!organizationId) {
            throw new Error('Organization ID is required');
        }
        const { data: users, error } = await db
            .from('users')
            .select('*')
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch users by organization: ${error.message}`);
        }
        if (!users || users.length === 0) {
            return [];
        }
        // Get organization name
        const { data: organization } = await db
            .from('organizations')
            .select('name')
            .eq('id', organizationId)
            .single();
        return users.map(user => this.mapToResponseDTO(user, organization?.name));
    }
    async getUsersByRole(role) {
        if (!role) {
            throw new Error('Role is required');
        }
        const validRoles = ['ADMIN', 'HR', 'TRAINER', 'PARTICIPANT'];
        if (!validRoles.includes(role)) {
            throw new Error('Invalid role');
        }
        const { data: users, error } = await db
            .from('users')
            .select('*')
            .eq('role', role)
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch users by role: ${error.message}`);
        }
        if (!users || users.length === 0) {
            return [];
        }
        // Get organization names
        const organizationIds = [...new Set(users.map(u => u.organization_id))];
        let orgMap = new Map();
        if (organizationIds.length > 0) {
            const { data: organizations } = await db
                .from('organizations')
                .select('id, name')
                .in('id', organizationIds);
            orgMap = new Map(organizations?.map(o => [o.id, o.name]) || []);
        }
        return users.map(user => this.mapToResponseDTO(user, orgMap.get(user.organization_id)));
    }
    async updateUserStatus(id, status) {
        if (!id) {
            throw new Error('User ID is required');
        }
        if (!status || !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(status)) {
            throw new Error('Valid status is required (ACTIVE, INACTIVE, SUSPENDED)');
        }
        return this.updateUser(id, { status });
    }
    async getUsersCount(filters) {
        let query = db.from('users').select('*', { count: 'exact', head: true });
        if (filters?.role) {
            query = query.eq('role', filters.role);
        }
        if (filters?.status) {
            query = query.eq('status', filters.status);
        }
        if (filters?.organization_id) {
            query = query.eq('organization_id', filters.organization_id);
        }
        const { count, error } = await query;
        if (error) {
            throw new Error(`Failed to get users count: ${error.message}`);
        }
        return count || 0;
    }
    async bulkUpdateUserStatus(userIds, status) {
        if (!userIds || userIds.length === 0) {
            throw new Error('At least one user ID is required');
        }
        if (!status || !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(status)) {
            throw new Error('Valid status is required (ACTIVE, INACTIVE, SUSPENDED)');
        }
        const failed = [];
        let updated = 0;
        for (const id of userIds) {
            try {
                await this.updateUserStatus(id, status);
                updated++;
            }
            catch (error) {
                failed.push(`${id}: ${error.message}`);
            }
        }
        return { updated, failed };
    }
    async searchUsers(searchTerm, limit = 10) {
        if (!searchTerm || searchTerm.trim().length === 0) {
            throw new Error('Search term is required');
        }
        const { data: users, error } = await db
            .from('users')
            .select('*')
            .or(`full_name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%`)
            .limit(Math.min(limit, 50))
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to search users: ${error.message}`);
        }
        if (!users || users.length === 0) {
            return [];
        }
        // Get organization names
        const organizationIds = [...new Set(users.map(u => u.organization_id))];
        let orgMap = new Map();
        if (organizationIds.length > 0) {
            const { data: organizations } = await db
                .from('organizations')
                .select('id, name')
                .in('id', organizationIds);
            orgMap = new Map(organizations?.map(o => [o.id, o.name]) || []);
        }
        return users.map(user => this.mapToResponseDTO(user, orgMap.get(user.organization_id)));
    }
    mapToResponseDTO(user, organizationName) {
        return {
            id: user.id,
            full_name: user.full_name,
            email: user.email,
            role: user.role,
            organization_id: user.organization_id,
            status: user.status,
            created_at: user.created_at,
            last_login: user.last_login,
            organization_name: organizationName,
        };
    }
}
