// src/organisation/organisation.routes.ts
import { Hono } from 'hono';
import { OrganisationController } from './organisation.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const organisationRouter = new Hono();
const organisationController = new OrganisationController();

// Require authentication for all routes
organisationRouter.use('*', authMiddleware);

organisationRouter.post('/', requireRole('ADMIN'), organisationController.createOrganisation.bind(organisationController));
organisationRouter.get('/', requireRole('ADMIN', 'HR'), organisationController.getAllOrganisations.bind(organisationController));
organisationRouter.get('/:id', requireRole('ADMIN', 'HR'), organisationController.getOrganisationById.bind(organisationController));
organisationRouter.get('/:id/users', requireRole('ADMIN', 'HR'), organisationController.getOrgUsers.bind(organisationController));
organisationRouter.put('/:id', requireRole('ADMIN'), organisationController.updateOrganisation.bind(organisationController));
organisationRouter.delete('/:id', requireRole('ADMIN'), organisationController.deleteOrganisation.bind(organisationController));

export default organisationRouter;
