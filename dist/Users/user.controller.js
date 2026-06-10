import { UserService } from './user.service.js';
const userService = new UserService();
export class UserController {
    async createUser(c) {
        try {
            const currentUser = c.get('user');
            const userData = await c.req.json();
            // Validate required fields
            if (!userData.full_name || !userData.email || !userData.password || !userData.role) {
                return c.json({
                    error: 'Missing required fields: full_name, email, password, role are required'
                }, 400);
            }
            // Validate email format
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(userData.email)) {
                return c.json({ error: 'Invalid email format' }, 400);
            }
            // Validate password length
            if (userData.password.length < 6) {
                return c.json({ error: 'Password must be at least 6 characters' }, 400);
            }
            // Validate role
            const validRoles = ['ADMIN', 'HR', 'TRAINER', 'PARTICIPANT'];
            if (!validRoles.includes(userData.role)) {
                return c.json({ error: 'Invalid role. Must be ADMIN, HR, TRAINER, or PARTICIPANT' }, 400);
            }
            // Role-based access control
            if (currentUser.role !== 'ADMIN') {
                // Non-admins can only create PARTICIPANT and TRAINER users
                if (userData.role !== 'PARTICIPANT' && userData.role !== 'TRAINER') {
                    return c.json({ error: 'You can only create PARTICIPANT or TRAINER users' }, 403);
                }
                // Set organization_id to current user's organization
                userData.organization_id = currentUser.organization_id;
            }
            const user = await userService.createUser(userData);
            return c.json({
                message: 'User created successfully',
                user
            }, 201);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getAllUsers(c) {
        try {
            const currentUser = c.get('user');
            const queryParams = c.req.query();
            const filters = {
                role: queryParams.role,
                status: queryParams.status,
                search: queryParams.search,
                page: queryParams.page ? parseInt(queryParams.page) : 1,
                limit: queryParams.limit ? parseInt(queryParams.limit) : 10,
            };
            // Non-admin users can only see users from their organization
            if (currentUser.role !== 'ADMIN') {
                filters.organization_id = currentUser.organization_id;
            }
            else if (queryParams.organization_id) {
                filters.organization_id = queryParams.organization_id;
            }
            const result = await userService.getAllUsers(filters);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async getUserById(c) {
        try {
            const id = c.req.param('id');
            const currentUser = c.get('user');
            // Validate ID parameter
            if (!id) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            const user = await userService.getUserById(id);
            // Check if user belongs to same organization (for non-admins)
            if (currentUser.role !== 'ADMIN' && user.organization_id !== currentUser.organization_id) {
                return c.json({ error: 'You can only view users from your organization' }, 403);
            }
            return c.json({ user });
        }
        catch (error) {
            return c.json({ error: error.message }, 404);
        }
    }
    async getCurrentUser(c) {
        try {
            const currentUser = c.get('user');
            if (!currentUser.id) {
                return c.json({ error: 'User not found' }, 404);
            }
            const user = await userService.getUserById(currentUser.id);
            return c.json({ user });
        }
        catch (error) {
            return c.json({ error: error.message }, 404);
        }
    }
    async updateUser(c) {
        try {
            const id = c.req.param('id');
            const currentUser = c.get('user');
            const updateData = await c.req.json();
            // Validate ID parameter
            if (!id) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            // Get existing user
            const existingUser = await userService.getUserById(id);
            // Check permissions
            if (currentUser.role !== 'ADMIN') {
                // Users can only update themselves
                if (currentUser.id !== id) {
                    return c.json({ error: 'You can only update your own profile' }, 403);
                }
                // Non-admins cannot change their role
                if (updateData.role && updateData.role !== existingUser.role) {
                    return c.json({ error: 'You cannot change your role' }, 403);
                }
                // Non-admins cannot change their organization
                if (updateData.organization_id && updateData.organization_id !== existingUser.organization_id) {
                    return c.json({ error: 'You cannot change your organization' }, 403);
                }
                // Non-admins cannot suspend their own account
                if (updateData.status === 'SUSPENDED') {
                    return c.json({ error: 'You cannot suspend your own account' }, 403);
                }
            }
            const user = await userService.updateUser(id, updateData);
            return c.json({
                message: 'User updated successfully',
                user
            });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async deleteUser(c) {
        try {
            const id = c.req.param('id');
            const currentUser = c.get('user');
            // Validate ID parameter
            if (!id) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            // Prevent self-deletion
            if (currentUser.id === id) {
                return c.json({ error: 'You cannot delete your own account' }, 403);
            }
            // Get existing user
            const existingUser = await userService.getUserById(id);
            // Check if user belongs to same organization (for non-admins)
            if (currentUser.role !== 'ADMIN' && existingUser.organization_id !== currentUser.organization_id) {
                return c.json({ error: 'You can only delete users from your organization' }, 403);
            }
            // Non-admins can only delete PARTICIPANT users
            if (currentUser.role !== 'ADMIN' && existingUser.role !== 'PARTICIPANT') {
                return c.json({ error: 'You can only delete PARTICIPANT users' }, 403);
            }
            await userService.deleteUser(id);
            return c.json({ message: 'User deleted successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async resetUserPassword(c) {
        try {
            const id = c.req.param('id');
            const currentUser = c.get('user');
            const { new_password } = await c.req.json();
            // Validate ID parameter
            if (!id) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            if (!new_password) {
                return c.json({ error: 'New password is required' }, 400);
            }
            if (new_password.length < 6) {
                return c.json({ error: 'Password must be at least 6 characters' }, 400);
            }
            // Check permissions
            if (currentUser.role !== 'ADMIN' && currentUser.id !== id) {
                return c.json({ error: 'You can only reset your own password' }, 403);
            }
            // Get existing user
            const existingUser = await userService.getUserById(id);
            // Check if user belongs to same organization (for non-admins)
            if (currentUser.role !== 'ADMIN' && existingUser.organization_id !== currentUser.organization_id) {
                return c.json({ error: 'You can only reset passwords for users in your organization' }, 403);
            }
            await userService.resetUserPassword(id, new_password);
            return c.json({ message: 'Password reset successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getUsersByOrganization(c) {
        try {
            const organizationId = c.req.param('organizationId');
            const currentUser = c.get('user');
            // Validate organizationId parameter
            if (!organizationId) {
                return c.json({ error: 'Organization ID is required' }, 400);
            }
            // Check permissions
            if (currentUser.role !== 'ADMIN' && currentUser.organization_id !== organizationId) {
                return c.json({ error: 'You can only view users from your organization' }, 403);
            }
            const users = await userService.getUsersByOrganization(organizationId);
            return c.json({ users });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async getUsersByRole(c) {
        try {
            const role = c.req.param('role');
            const currentUser = c.get('user');
            // Validate role parameter
            if (!role) {
                return c.json({ error: 'Role is required' }, 400);
            }
            const validRoles = ['ADMIN', 'HR', 'TRAINER', 'PARTICIPANT'];
            if (!validRoles.includes(role)) {
                return c.json({ error: 'Invalid role' }, 400);
            }
            let users;
            if (currentUser.role === 'ADMIN') {
                // Admin can get all users by role across all organizations
                users = await userService.getUsersByRole(role);
            }
            else {
                // Non-admin can only get users from their organization
                const allUsers = await userService.getUsersByOrganization(currentUser.organization_id);
                users = allUsers.filter(user => user.role === role);
            }
            return c.json({ users });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async updateUserStatus(c) {
        try {
            const id = c.req.param('id');
            const currentUser = c.get('user');
            const { status } = await c.req.json();
            // Validate ID parameter
            if (!id) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            if (!status || !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(status)) {
                return c.json({ error: 'Valid status is required (ACTIVE, INACTIVE, SUSPENDED)' }, 400);
            }
            // Prevent self-suspension
            if (currentUser.id === id && status === 'SUSPENDED') {
                return c.json({ error: 'You cannot suspend your own account' }, 403);
            }
            // Only admin can change status
            if (currentUser.role !== 'ADMIN') {
                return c.json({ error: 'Only admin can change user status' }, 403);
            }
            const user = await userService.updateUserStatus(id, status);
            return c.json({
                message: `User status updated to ${status}`,
                user
            });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
}
