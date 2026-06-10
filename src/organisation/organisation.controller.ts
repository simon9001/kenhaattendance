// src/organisation/organisation.controller.ts
import type { Context } from 'hono';
import { OrganisationService } from './organisation.service.js';
import { UserService } from '../Users/user.service.js';
import type { CreateOrganisationDTO, UpdateOrganisationDTO } from '../types/organisation.types.js';

const organisationService = new OrganisationService();

export class OrganisationController {
  
  async createOrganisation(c: Context) {
    try {
      const data: CreateOrganisationDTO = await c.req.json();
      
      if (!data.name) {
        return c.json({ error: 'Name is required' }, 400);
      }
      
      const organisation = await organisationService.createOrganisation(data);
      return c.json({ message: 'Organisation created successfully', organisation }, 201);
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }

  async getAllOrganisations(c: Context) {
    try {
      const organisations = await organisationService.getAllOrganisations();
      return c.json({ organisations });
    } catch (error: any) {
      return c.json({ error: error.message }, 500);
    }
  }

  async getOrganisationById(c: Context) {
    try {
      const id = c.req.param('id')!;
      const organisation = await organisationService.getOrganisationById(id);
      return c.json({ organisation });
    } catch (error: any) {
      return c.json({ error: error.message }, 404);
    }
  }

  async updateOrganisation(c: Context) {
    try {
      const id = c.req.param('id')!;
      const data: UpdateOrganisationDTO = await c.req.json();
      
      const organisation = await organisationService.updateOrganisation(id, data);
      return c.json({ message: 'Organisation updated successfully', organisation });
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }

  async deleteOrganisation(c: Context) {
    try {
      const id = c.req.param('id')!;
      await organisationService.deleteOrganisation(id);
      return c.json({ message: 'Organisation deleted successfully' });
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }

  async getOrgUsers(c: Context) {
    try {
      const orgId = c.req.param('id')!;
      const userService = new UserService();
      const rawUsers = await userService.getUsersByOrganization(orgId);
      
      const users = rawUsers.map((user) => ({
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        staffId: null,
        designation: null,
        department: null,
        role: user.role === 'PARTICIPANT' ? 'ATTENDEE' : user.role === 'TRAINER' ? 'COORDINATOR' : user.role,
        isActive: user.status === 'ACTIVE',
        status: user.status.toLowerCase(),
        createdAt: user.created_at
      }));
      
      return c.json({ users });
    } catch (error: any) {
      return c.json({ error: error.message }, 500);
    }
  }
}
