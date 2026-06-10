// src/attendance/attendance.routes.ts
import { Hono } from 'hono';
import { AttendanceController } from './attendance.controller.js';
import { authMiddleware } from '../middleware/auth.js';

const attendanceRouter = new Hono();
const attendanceController = new AttendanceController();

// Public routes (used by sign-in form page)
attendanceRouter.get('/sign-in/:token', attendanceController.getSignInParticipant.bind(attendanceController));
attendanceRouter.post('/sign-in/:token/verify-staff', attendanceController.verifyStaff.bind(attendanceController));
attendanceRouter.post('/sign-in/:token/submit', attendanceController.submitSignIn.bind(attendanceController));

// Protected routes (used by admin dashboard)
attendanceRouter.get('/pending', authMiddleware, attendanceController.getPendingAttendance.bind(attendanceController));

export default attendanceRouter;
