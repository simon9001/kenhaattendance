// src/Users/staff.routes.ts
import { Hono } from 'hono';
import { UserService } from './user.service.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { adminDb as db } from '../config/database.js';
import crypto from 'crypto';
const staffRouter = new Hono();
const userService = new UserService();
// Require authentication for all routes
staffRouter.use('*', authMiddleware);
// POST /api/staff -> Create a new user (admin only)
staffRouter.post('/', requireRole('ADMIN'), async (c) => {
    try {
        const currentUser = c.get('user');
        const body = await c.req.json();
        const fullName = body.fullName || body.full_name;
        const email = body.email;
        let role = body.role || 'ATTENDEE';
        // Map frontend roles to backend roles
        // ATTENDEE/COORDINATOR -> PARTICIPANT/TRAINER
        if (role === 'ATTENDEE') {
            role = 'PARTICIPANT';
        }
        else if (role === 'COORDINATOR') {
            role = 'TRAINER';
        }
        if (!fullName || !email) {
            return c.json({ error: 'Full name and email are required' }, 400);
        }
        // Generate a secure random password since the frontend does not send one
        const randomPassword = crypto.randomBytes(12).toString('hex') + 'Pass1!';
        const user = await userService.createUser({
            full_name: fullName,
            email: email,
            password: randomPassword,
            role: role,
            organization_id: currentUser.organization_id,
            status: 'ACTIVE'
        });
        return c.json({
            message: 'User created successfully',
            user: {
                id: user.id,
                email: user.email,
                fullName: user.full_name,
                role: body.role,
                isActive: user.status === 'ACTIVE',
                status: 'active',
                createdAt: user.created_at
            }
        }, 201);
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// PUT /api/staff/:id -> Update user (admin only)
staffRouter.put('/:id', requireRole('ADMIN'), async (c) => {
    try {
        const id = c.req.param('id');
        if (!id) {
            return c.json({ error: 'User ID is required' }, 400);
        }
        const body = await c.req.json();
        const updateData = {};
        if (body.fullName !== undefined)
            updateData.full_name = body.fullName;
        if (body.role !== undefined) {
            let role = body.role;
            if (role === 'ATTENDEE')
                role = 'PARTICIPANT';
            else if (role === 'COORDINATOR')
                role = 'TRAINER';
            updateData.role = role;
        }
        const user = await userService.updateUser(id, updateData);
        return c.json({
            message: 'User updated successfully',
            user: {
                id: user.id,
                email: user.email,
                fullName: user.full_name,
                role: body.role || (user.role === 'PARTICIPANT' ? 'ATTENDEE' : user.role === 'TRAINER' ? 'COORDINATOR' : user.role),
                isActive: user.status === 'ACTIVE',
                status: user.status.toLowerCase(),
                createdAt: user.created_at
            }
        });
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// DELETE /api/staff/:id -> Delete user (admin only)
staffRouter.delete('/:id', requireRole('ADMIN'), async (c) => {
    try {
        const id = c.req.param('id');
        if (!id) {
            return c.json({ error: 'User ID is required' }, 400);
        }
        await userService.deleteUser(id);
        return c.json({ message: 'User deleted successfully' });
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// PATCH /api/staff/:id/suspend -> Suspend/Re-activate user (admin only)
staffRouter.patch('/:id/suspend', requireRole('ADMIN'), async (c) => {
    try {
        const id = c.req.param('id');
        if (!id) {
            return c.json({ error: 'User ID is required' }, 400);
        }
        // Fetch the current user to see their status
        const existingUser = await userService.getUserById(id);
        const newStatus = existingUser.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
        await userService.updateUserStatus(id, newStatus);
        return c.json({
            status: newStatus.toLowerCase()
        });
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// POST /api/staff/:id/resend-invite -> Resend invite (admin only - mock/success)
staffRouter.post('/:id/resend-invite', requireRole('ADMIN'), async (c) => {
    return c.json({ message: 'Invitation resent successfully' });
});
// GET /api/staff/me -> Get current user profile
staffRouter.get('/me', async (c) => {
    try {
        const userId = c.req.query('userId');
        if (!userId) {
            return c.json({ error: 'User ID is required' }, 400);
        }
        const user = await userService.getUserById(userId);
        // Query participants by email to get employee details
        const { data: participant } = await db
            .from('participants')
            .select('*')
            .eq('email', user.email)
            .single();
        let signatureLibrary = [];
        if (participant) {
            const { data: sigs } = await db
                .from('attendance_signatures')
                .select('signature_data')
                .eq('participant_id', participant.id);
            if (sigs) {
                signatureLibrary = sigs.map(s => s.signature_data);
            }
        }
        return c.json({
            profile: {
                fullName: user.full_name,
                email: user.email,
                designation: participant?.department || 'Operations',
                staffId: participant?.employee_number || '',
                signatureLibrary
            }
        });
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// PUT /api/staff/me -> Update current user profile
staffRouter.put('/me', async (c) => {
    try {
        const userId = c.req.query('userId');
        if (!userId) {
            return c.json({ error: 'User ID is required' }, 400);
        }
        const body = await c.req.json();
        const user = await userService.getUserById(userId);
        // Update users table name
        if (body.fullName && body.fullName !== user.full_name) {
            await userService.updateUser(userId, { full_name: body.fullName });
        }
        // Fetch or create participant for email
        let { data: participant } = await db
            .from('participants')
            .select('*')
            .eq('email', user.email)
            .single();
        if (!participant) {
            const { data: created, error: createErr } = await db
                .from('participants')
                .insert({
                organization_id: user.organization_id,
                full_name: body.fullName || user.full_name,
                email: user.email,
                employee_number: body.staffId || '',
                department: body.designation || 'Operations'
            })
                .select()
                .single();
            if (createErr)
                throw new Error(createErr.message);
            participant = created;
        }
        else {
            const { data: updated, error: updateErr } = await db
                .from('participants')
                .update({
                full_name: body.fullName || participant.full_name,
                employee_number: body.staffId || participant.employee_number,
                department: body.designation || participant.department
            })
                .eq('id', participant.id)
                .select()
                .single();
            if (updateErr)
                throw new Error(updateErr.message);
            participant = updated;
        }
        // Update signature library in attendance_signatures table
        if (participant && body.signatureLibrary && Array.isArray(body.signatureLibrary)) {
            // Clear existing signatures
            await db
                .from('attendance_signatures')
                .delete()
                .eq('participant_id', participant.id);
            // Insert new ones
            for (const sigData of body.signatureLibrary) {
                if (sigData) {
                    await db
                        .from('attendance_signatures')
                        .insert({
                        participant_id: participant.id,
                        signature_data: sigData
                    });
                }
            }
        }
        return c.json({
            profile: {
                fullName: body.fullName || user.full_name,
                email: user.email,
                designation: body.designation || 'Operations',
                staffId: body.staffId || '',
                signatureLibrary: body.signatureLibrary || []
            }
        });
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
export default staffRouter;
