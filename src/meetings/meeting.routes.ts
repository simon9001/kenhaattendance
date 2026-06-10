// src/meetings/meeting.routes.ts
import { Hono } from 'hono';
import { MeetingController } from './meeting.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const meetingRouter = new Hono();
const meetingController = new MeetingController();

// ─── PUBLIC routes (no auth) ────────────────────────────────────────────────
// These MUST be declared before the `use('*', authMiddleware)` call
meetingRouter.get('/signature/:token', meetingController.getSignatureForm.bind(meetingController));
meetingRouter.post('/signature/submit', meetingController.submitSignature.bind(meetingController));

// ─── Protected routes ────────────────────────────────────────────────────────
meetingRouter.use('*', authMiddleware);

// Platform connection routes
meetingRouter.post('/connect', meetingController.connectPlatform.bind(meetingController));
meetingRouter.post('/disconnect', meetingController.disconnectPlatform.bind(meetingController));
meetingRouter.get('/connections', meetingController.getConnections.bind(meetingController));

// Meeting management routes
meetingRouter.post('/', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.createMeeting.bind(meetingController));
meetingRouter.get('/', meetingController.getAllMeetings.bind(meetingController));
meetingRouter.get('/my', meetingController.getAllMeetings.bind(meetingController));
meetingRouter.get('/:id', meetingController.getMeetingById.bind(meetingController));
meetingRouter.put('/:id', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.updateMeeting.bind(meetingController));
meetingRouter.delete('/:id', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.deleteMeeting.bind(meetingController));

// Meeting state transitions
meetingRouter.put('/:id/status', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.setMeetingStatus.bind(meetingController));
meetingRouter.post('/:id/end', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.endMeeting.bind(meetingController));

// Participant management
meetingRouter.get('/:id/participants', meetingController.getMeetingParticipants.bind(meetingController));
meetingRouter.post('/:id/participants/add', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.addParticipant.bind(meetingController));
meetingRouter.post('/:id/invite', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.inviteParticipants.bind(meetingController));
meetingRouter.post('/:id/resend-links', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.resendSignatureLinks.bind(meetingController));
meetingRouter.post('/:id/resend-individual', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.resendIndividualLink.bind(meetingController));

// Attendance sync
meetingRouter.post('/:id/sync', requireRole('ADMIN', 'HR', 'TRAINER'), meetingController.syncAttendance.bind(meetingController));

export default meetingRouter;