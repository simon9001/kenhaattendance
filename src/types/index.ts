// src/types/index.ts
export interface User {
  id: string;
  organization_id: string;
  full_name: string;
  email: string;
  role: 'ADMIN' | 'HR' | 'TRAINER' | 'PARTICIPANT';
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  password_hash: string;
  created_at: Date;
  last_login?: Date;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  full_name: string;
  email: string;
  password: string;
  role?: 'ADMIN' | 'HR' | 'TRAINER' | 'PARTICIPANT';
  organization_id?: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: {
    id: string;
    email: string;
    full_name: string;
    role: string;
    organization_id: string;
  };
}

export interface JWTPayload {
  id: string;
  email: string;
  role: string;
  organization_id: string;
  exp?: number;
}