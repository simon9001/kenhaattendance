import { AttendanceService } from './attendance.service.js';
const attendanceService = new AttendanceService();
export class AttendanceController {
    async getPendingAttendance(c) {
        try {
            const userId = c.req.query('userId');
            if (!userId) {
                return c.json({ error: 'User ID is required' }, 400);
            }
            const pending = await attendanceService.getPendingAttendance(userId);
            return c.json({ pending });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getSignInParticipant(c) {
        try {
            const token = c.req.param('token');
            if (!token) {
                return c.json({ error: 'Token is required' }, 400);
            }
            const participant = await attendanceService.getSignInParticipant(token);
            return c.json({ participant });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async verifyStaff(c) {
        try {
            const token = c.req.param('token');
            const { staffId } = await c.req.json();
            if (!token || !staffId) {
                return c.json({ error: 'Token and staff ID are required' }, 400);
            }
            const result = await attendanceService.verifyStaff(token, staffId);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async submitSignIn(c) {
        try {
            const token = c.req.param('token');
            const body = await c.req.json();
            if (!token || !body.signatureDataUrl) {
                return c.json({ error: 'Token and signatureDataUrl are required' }, 400);
            }
            const result = await attendanceService.submitSignIn(token, body.signatureDataUrl, body.saveToLibrary, body.deviceFingerprint, body.fullName, body.designation, body.department);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
}
