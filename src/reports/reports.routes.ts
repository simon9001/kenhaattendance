// src/reports/reports.routes.ts
import { Hono } from 'hono';
import { ReportsController } from './reports.controller.js';
import { authMiddleware } from '../middleware/auth.js';

const reportsRouter = new Hono();
const reportsController = new ReportsController();

// Use authentication middleware for reports
reportsRouter.use('*', authMiddleware);

reportsRouter.get('/:meetingId/csv', reportsController.generateCSVReport.bind(reportsController));
reportsRouter.get('/:meetingId/pdf', reportsController.generatePDFReport.bind(reportsController));

export default reportsRouter;
