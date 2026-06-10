// src/types/meeting.types.ts
export interface PlatformConnection {
  id: string;
  user_id: string;
  platform: 'GOOGLE_MEET' | 'ZOOM' | 'TEAMS';
  access_token: string;
  refresh_token: string;
  token_expiry: Date;
  platform_user_email: string;
  platform_user_name: string;
  is_active: boolean;
}

export interface CreateMeetingDTO {
  title: string;
  description?: string;
  meeting_link?: string;
  platform: 'GOOGLE_MEET' | 'ZOOM' | 'TEAMS';
  start_time?: Date;
  end_time?: Date;
  duration_minutes?: number;
  min_attendance_minutes?: number;
  requires_signature?: boolean;
  signature_expiry_minutes?: number;
  join_instructions?: string;
  meeting_metadata?: any;
}

export interface UpdateMeetingDTO {
  title?: string;
  description?: string;
  meeting_link?: string;
  start_time?: Date;
  end_time?: Date;
  duration_minutes?: number;
  min_attendance_minutes?: number;
  requires_signature?: boolean;
  status?: 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  join_instructions?: string;
}

export interface MeetingResponse {
  id: string;
  organization_id: string;
  created_by: string;
  created_by_name?: string;
  title: string;
  description?: string;
  meeting_link: string;
  platform: string;
  start_time?: Date;
  end_time?: Date;
  duration_minutes?: number;
  min_attendance_minutes: number;
  requires_signature: boolean;
  signature_expiry_minutes: number;
  status: string;
  join_instructions?: string;
  meeting_metadata?: any;
  created_at: Date;
  updated_at: Date;
  organisation?: { id: string; name: string };
  participants?: any[];
  tracking_join_url?: string;
  meeting_code?: string;
  stats?: {
    total_participants: number;
    present_count: number;
    qualified_count: number;
    signed_count: number;
  };
}

export interface ConnectPlatformDTO {
  platform: 'GOOGLE_MEET' | 'ZOOM' | 'TEAMS';
  auth_code: string;
  redirect_uri: string;
}

export interface SyncAttendanceDTO {
  meeting_id: string;
}

export interface SignatureRequestDTO {
  meeting_participant_id: string;
  signature_data: string;
  signature_type: 'DRAWN' | 'TYPED';
}

export interface MeetingParticipantResponse {
  id: string;
  meeting_id: string;
  participant_email: string;
  participant_name: string;
  join_time?: Date;
  leave_time?: Date;
  duration_minutes: number;
  attendance_status: string;
  is_qualified: boolean;
  signature_required: boolean;
  signature_signed_at?: Date;
  signature_token?: string;
}