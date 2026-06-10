// src/routes/meeting.routes.ts
import { Hono } from 'hono';
import { MeetingController } from './meeting.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
const meetingRouter = new Hono();
const meetingController = new MeetingController();
// All routes require authentication
meetingRouter.use('*', authMiddleware);
// Platform connection routes
meetingRouter.post('/connect', meetingController.connectPlatform.bind(meetingController));
meetingRouter.get('/connections', meetingController.getConnections.bind(meetingController));
// Meeting management routes
meetingRouter.post('/', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.createMeeting.bind(meetingController));
meetingRouter.get('/', meetingController.getAllMeetings.bind(meetingController));
meetingRouter.get('/:id', meetingController.getMeetingById.bind(meetingController));
meetingRouter.put('/:id', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.updateMeeting.bind(meetingController));
meetingRouter.delete('/:id', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.deleteMeeting.bind(meetingController));
// Attendance routes
meetingRouter.post('/:id/sync', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.syncAttendance.bind(meetingController));
meetingRouter.get('/:id/participants', meetingController.getMeetingParticipants.bind(meetingController));
// Signature routes (public - accessed via unique token)
meetingRouter.get('/signature/:token', meetingController.getSignatureForm.bind(meetingController));
meetingRouter.post('/signature/submit', meetingController.submitSignature.bind(meetingController));
export default meetingRouter;
