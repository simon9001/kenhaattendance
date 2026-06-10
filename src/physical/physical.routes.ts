// src/physical/physical.routes.ts
import { Hono } from 'hono';
import { PhysicalController } from './physical.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const physicalRouter = new Hono();
const physicalController = new PhysicalController();

// Public routes (used by physical QR attendees in front-end geofencing/signing screens)
physicalRouter.get('/:meetingId/:qrToken', physicalController.validateQR.bind(physicalController));
physicalRouter.post('/:meetingId/:qrToken/submit', physicalController.submitPhysicalSignature.bind(physicalController));

// Protected routes (used by trainer dashboard to generate QR codes)
physicalRouter.post('/meetings/:id/qr', authMiddleware, requireRole('ADMIN', 'HR', 'TRAINER'), physicalController.generateQRToken.bind(physicalController));

export default physicalRouter;
