import { MeetingService } from './meeting.service.js';
import { PlatformService } from './platform.service.js';
const meetingService = new MeetingService();
const platformService = new PlatformService();
export class MeetingController {
    // ─── Platform Connections ────────────────────────────────────────────────────
    async connectPlatform(c) {
        try {
            const currentUser = c.get('user');
            const { platform, auth_code, redirect_uri } = await c.req.json();
            if (!platform || !auth_code) {
                return c.json({ error: 'Platform and auth_code are required' }, 400);
            }
            const connection = await platformService.connectPlatform(currentUser.id, platform, auth_code, redirect_uri);
            return c.json({
                message: `${platform} connected successfully`,
                connection: {
                    platform: connection.platform,
                    email: connection.platform_user_email,
                    name: connection.platform_user_name,
                },
            });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async disconnectPlatform(c) {
        try {
            const currentUser = c.get('user');
            const { platform } = await c.req.json();
            if (!platform)
                return c.json({ error: 'Platform is required' }, 400);
            await platformService.disconnectPlatform(currentUser.id, platform);
            return c.json({ message: `${platform} disconnected successfully` });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getConnections(c) {
        try {
            const currentUser = c.get('user');
            const platforms = ['GOOGLE_MEET', 'ZOOM', 'TEAMS'];
            const connections = await Promise.all(platforms.map(async (platform) => {
                const conn = await platformService.getPlatformConnection(currentUser.id, platform);
                return conn ? { platform: conn.platform, email: conn.platform_user_email, name: conn.platform_user_name, is_active: conn.is_active } : null;
            }));
            return c.json({ connections: connections.filter(Boolean) });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    // ─── Meeting Management ──────────────────────────────────────────────────────
    async createMeeting(c) {
        try {
            const currentUser = c.get('user');
            const body = await c.req.json();
            let platform = body.platform || 'GOOGLE_MEET';
            if (platform === 'MEET' || platform === 'NONE' || platform === 'CUSTOM')
                platform = 'GOOGLE_MEET';
            const meeting = await meetingService.createMeeting(currentUser.id, currentUser.organization_id, {
                title: body.title,
                description: body.description,
                meeting_link: body.meeting_link || body.originalLink || body.meetingLink || '',
                platform,
                start_time: body.start_time ? new Date(body.start_time) : new Date(),
                end_time: body.end_time ? new Date(body.end_time) : new Date(Date.now() + 3_600_000),
                duration_minutes: body.duration_minutes || 60,
                min_attendance_minutes: body.min_attendance_minutes ?? 15,
                requires_signature: body.requires_signature !== false,
                signature_expiry_minutes: body.signature_expiry_minutes || 1440,
                join_instructions: body.join_instructions,
                meeting_metadata: {},
            });
            return c.json({ meeting }, 201);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getMeetingById(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const meeting = await meetingService.getMeetingById(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ meeting });
        }
        catch (error) {
            return c.json({ error: error.message }, 404);
        }
    }
    async getAllMeetings(c) {
        try {
            const currentUser = c.get('user');
            const result = await meetingService.getAllMeetings(currentUser.id, currentUser.organization_id, {
                status: c.req.query('status'),
                platform: c.req.query('platform'),
                start_date: c.req.query('start_date'),
                end_date: c.req.query('end_date'),
            });
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async updateMeeting(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const body = await c.req.json();
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const meeting = await meetingService.updateMeeting(meetingId, currentUser.id, currentUser.organization_id, body);
            return c.json({ meeting });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async deleteMeeting(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            await meetingService.deleteMeeting(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ message: 'Meeting deleted successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // ─── Meeting State Transitions ────────────────────────────────────────────────
    async setMeetingStatus(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const { status } = await c.req.json();
            if (!meetingId || !status)
                return c.json({ error: 'Meeting ID and status are required' }, 400);
            await meetingService.setMeetingStatus(meetingId, status, currentUser.organization_id);
            return c.json({ message: 'Meeting status updated successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async endMeeting(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const result = await meetingService.endMeeting(meetingId, currentUser.organization_id);
            return c.json({
                message: 'Meeting ended. Signature emails are being sent in the background.',
                notificationsSent: result.count,
            });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // ─── Participants ─────────────────────────────────────────────────────────────
    async getMeetingParticipants(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const participants = await meetingService.getMeetingParticipants(meetingId, currentUser.organization_id);
            return c.json({ participants });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async addParticipant(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const { email, name } = await c.req.json();
            if (!meetingId || !email || !name)
                return c.json({ error: 'Meeting ID, email, and name are required' }, 400);
            const participant = await meetingService.addParticipant(meetingId, email, name, currentUser.organization_id);
            return c.json({ message: 'Participant added successfully', participant });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async inviteParticipants(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const { emails } = await c.req.json();
            if (!meetingId || !Array.isArray(emails))
                return c.json({ error: 'Meeting ID and array of emails are required' }, 400);
            await meetingService.inviteParticipants(meetingId, emails, currentUser.organization_id);
            return c.json({ message: 'Invitations sent successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async resendSignatureLinks(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const result = await meetingService.resendSignatureLinks(meetingId, currentUser.organization_id);
            return c.json({ message: 'Signature links queued for sending', count: result.count });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async resendIndividualLink(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const { email } = await c.req.json();
            if (!meetingId || !email)
                return c.json({ error: 'Meeting ID and email are required' }, 400);
            await meetingService.resendSignatureLinkForParticipant(meetingId, email, currentUser.organization_id);
            return c.json({ message: `Signature link sent to ${email}` });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // ─── Attendance Sync ─────────────────────────────────────────────────────────
    async syncAttendance(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId)
                return c.json({ error: 'Meeting ID is required' }, 400);
            const result = await meetingService.syncAttendance(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ message: 'Attendance synced successfully', result });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // ─── Signature (public — redirect to frontend) ───────────────────────────────
    async getSignatureForm(c) {
        const token = c.req.param('token');
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        // Redirect to the React sign-in portal that handles the full signature flow.
        return c.redirect(`${frontendUrl}/sign-in/${token}`, 302);
    }
    async submitSignature(c) {
        try {
            const { token, signature_data, signature_type } = await c.req.json();
            const ipAddress = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
            if (!token || !signature_data)
                return c.json({ error: 'Token and signature_data are required' }, 400);
            const result = await meetingService.submitSignature(token, signature_data, signature_type || 'DRAWN', ipAddress);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
}
