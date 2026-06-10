// src/types/user.types.ts
export interface UserCreateDTO {
  full_name: string;
  email: string;
  password: string;
  role: 'ADMIN' | 'HR' | 'TRAINER' | 'PARTICIPANT';
  organization_id?: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

export interface UserUpdateDTO {
  full_name?: string;
  email?: string;
  role?: 'ADMIN' | 'HR' | 'TRAINER' | 'PARTICIPANT';
  status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  organization_id?: string;
}

export interface UserResponseDTO {
  id: string;
  full_name: string;
  email: string;
  role: string;
  organization_id: string;
  status: string;
  created_at: Date;
  last_login?: Date;
  organization_name?: string;
}

export interface UserFilterDTO {
  role?: string;
  status?: string;
  organization_id?: string;
  search?: string;
  page?: number;
  limit?: number;
}