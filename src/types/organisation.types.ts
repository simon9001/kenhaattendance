// src/types/organisation.types.ts
export interface Organisation {
  id: string;
  name: string;
  email_domain?: string;
  created_at: Date;
}

export interface CreateOrganisationDTO {
  name: string;
  email_domain?: string;
}

export interface UpdateOrganisationDTO {
  name?: string;
  email_domain?: string;
}
