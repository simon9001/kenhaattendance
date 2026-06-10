// src/organisation/organisation.service.ts
import { db } from '../config/database.js';
import type { Organisation, CreateOrganisationDTO, UpdateOrganisationDTO } from '../types/organisation.types.js';

export class OrganisationService {
  async createOrganisation(data: CreateOrganisationDTO): Promise<Organisation> {
    const { data: organisation, error } = await db
      .from('organizations')
      .insert({
        name: data.name,
        email_domain: data.email_domain
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to create organisation: ${error.message}`);
    }

    return organisation;
  }

  async getAllOrganisations(): Promise<Organisation[]> {
    const { data: organisations, error } = await db
      .from('organizations')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch organisations: ${error.message}`);
    }

    return organisations || [];
  }

  async getOrganisationById(id: string): Promise<Organisation> {
    const { data: organisation, error } = await db
      .from('organizations')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !organisation) {
      throw new Error('Organisation not found');
    }

    return organisation;
  }

  async updateOrganisation(id: string, data: UpdateOrganisationDTO): Promise<Organisation> {
    const { data: organisation, error } = await db
      .from('organizations')
      .update(data)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to update organisation: ${error.message}`);
    }

    return organisation;
  }

  async deleteOrganisation(id: string): Promise<void> {
    const { error } = await db
      .from('organizations')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Failed to delete organisation: ${error.message}`);
    }
  }
}
