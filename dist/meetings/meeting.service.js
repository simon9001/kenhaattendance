// src/services/meeting.service.ts
import { db } from '../config/database.js';
import { PlatformService } from './platform.service.js';
import { EmailService } from '../utils/email.service.js';
import crypto from 'crypto';
export class MeetingService {
    platformService;
    emailService;
    constructor() {
        this.platformService = new PlatformService();
        this.emailService = new EmailService();
    }
    async createMeeting(userId, organizationId, meetingData) {
        // Check if user has connected their platform account
        const connection = await this.platformService.getPlatformConnection(userId, meetingData.platform);
        if (!connection) {
            throw new Error(`Please connect your ${meetingData.platform} account first`);
        }
        // Auto-generate Google Meet link if not provided
        if (meetingData.platform === 'GOOGLE_MEET' && !meetingData.meeting_link) {
            meetingData.meeting_link = await this.platformService.createGoogleMeet(connection, meetingData);
        }
        // Validate meeting link
        if (!meetingData.meeting_link || !this.isValidMeetingLink(meetingData.meeting_link, meetingData.platform)) {
            throw new Error(`Invalid ${meetingData.platform} meeting link`);
        }
        // Create meeting
        const { data: meeting, error } = await db
            .from('meetings')
            .insert({
            organization_id: organizationId,
            created_by: userId,
            title: meetingData.title,
            description: meetingData.description,
            meeting_link: meetingData.meeting_link,
            platform: meetingData.platform,
            start_time: meetingData.start_time,
            end_time: meetingData.end_time,
            duration_minutes: meetingData.duration_minutes,
            min_attendance_minutes: meetingData.min_attendance_minutes || 0,
            requires_signature: meetingData.requires_signature !== false,
            signature_expiry_minutes: meetingData.signature_expiry_minutes || 5,
            join_instructions: meetingData.join_instructions,
            meeting_metadata: meetingData.meeting_metadata,
            status: 'SCHEDULED'
        })
            .select()
            .single();
        if (error)
            throw new Error(`Failed to create meeting: ${error.message}`);
        return this.mapToResponseDTO(meeting);
    }
    async getMeetingById(meetingId, userId, organizationId) {
        const { data: meeting, error } = await db
            .from('meetings')
            .select(`
        *,
        created_by_user:created_by(full_name, email)
      `)
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (error || !meeting)
            throw new Error('Meeting not found');
        // Get meeting stats
        const stats = await this.getMeetingStats(meetingId);
        return this.mapToResponseDTO(meeting, stats);
    }
    async getAllMeetings(userId, organizationId, filters) {
        let query = db
            .from('meetings')
            .select('*', { count: 'exact' })
            .eq('organization_id', organizationId);
        if (filters?.status) {
            query = query.eq('status', filters.status);
        }
        if (filters?.platform) {
            query = query.eq('platform', filters.platform);
        }
        if (filters?.start_date) {
            query = query.gte('start_time', filters.start_date);
        }
        if (filters?.end_date) {
            query = query.lte('end_time', filters.end_date);
        }
        query = query.order('created_at', { ascending: false });
        const { data: meetings, error, count } = await query;
        if (error)
            throw new Error(`Failed to fetch meetings: ${error.message}`);
        // Get stats for each meeting
        const meetingsWithStats = await Promise.all((meetings || []).map(async (meeting) => {
            const stats = await this.getMeetingStats(meeting.id);
            return this.mapToResponseDTO(meeting, stats);
        }));
        return {
            meetings: meetingsWithStats,
            total: count || 0
        };
    }
    async updateMeeting(meetingId, userId, organizationId, updateData) {
        // Check if meeting exists and user has permission
        const { data: existingMeeting, error: checkError } = await db
            .from('meetings')
            .select('*')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (checkError || !existingMeeting)
            throw new Error('Meeting not found');
        if (existingMeeting.created_by !== userId) {
            throw new Error('You can only update your own meetings');
        }
        // Update meeting
        const { data: meeting, error } = await db
            .from('meetings')
            .update({
            ...updateData,
            updated_at: new Date()
        })
            .eq('id', meetingId)
            .select()
            .single();
        if (error)
            throw new Error(`Failed to update meeting: ${error.message}`);
        const stats = await this.getMeetingStats(meetingId);
        return this.mapToResponseDTO(meeting, stats);
    }
    async deleteMeeting(meetingId, userId, organizationId) {
        const { data: meeting, error: checkError } = await db
            .from('meetings')
            .select('created_by')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (checkError || !meeting)
            throw new Error('Meeting not found');
        if (meeting.created_by !== userId) {
            throw new Error('You can only delete your own meetings');
        }
        const { error } = await db
            .from('meetings')
            .delete()
            .eq('id', meetingId);
        if (error)
            throw new Error(`Failed to delete meeting: ${error.message}`);
    }
    async syncAttendance(meetingId, userId, organizationId) {
        // Get meeting details
        const { data: meeting, error: meetingError } = await db
            .from('meetings')
            .select('*')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (meetingError || !meeting)
            throw new Error('Meeting not found');
        if (meeting.created_by !== userId) {
            throw new Error('You can only sync attendance for your own meetings');
        }
        // Get platform connection
        const connection = await this.platformService.getPlatformConnection(userId, meeting.platform);
        if (!connection) {
            throw new Error(`Please connect your ${meeting.platform} account first`);
        }
        // Get participants from platform
        const startTime = meeting.start_time || new Date();
        const endTime = meeting.end_time || new Date();
        const participants = await this.platformService.getMeetingParticipants(connection, meeting.meeting_link, startTime, endTime);
        // Create attendance log
        const { data: log, error: logError } = await db
            .from('meeting_attendance_logs')
            .insert({
            meeting_id: meetingId,
            sync_status: 'SYNCING',
            raw_response: { participants_count: participants.length }
        })
            .select()
            .single();
        if (logError)
            console.error('Failed to create log:', logError);
        let updatedCount = 0;
        // Process each participant
        for (const participant of participants) {
            // Check if participant already exists in meeting
            const { data: existing } = await db
                .from('meeting_participants')
                .select('*')
                .eq('meeting_id', meetingId)
                .eq('participant_email', participant.email)
                .single();
            const isQualified = participant.duration_minutes >= (meeting.min_attendance_minutes || 0);
            const attendanceStatus = participant.duration_minutes > 0 ? 'PRESENT' : 'ABSENT';
            const participantData = {
                meeting_id: meetingId,
                participant_email: participant.email,
                participant_name: participant.name,
                join_time: participant.join_time,
                leave_time: participant.leave_time,
                duration_minutes: participant.duration_minutes,
                attendance_status: attendanceStatus,
                is_qualified: isQualified,
                signature_required: meeting.requires_signature && isQualified
            };
            let meetingParticipant;
            if (existing) {
                // Update existing participant
                const { data: updated, error: updateError } = await db
                    .from('meeting_participants')
                    .update(participantData)
                    .eq('id', existing.id)
                    .select()
                    .single();
                if (!updateError) {
                    meetingParticipant = updated;
                    updatedCount++;
                }
            }
            else {
                // Create new participant
                const { data: created, error: createError } = await db
                    .from('meeting_participants')
                    .insert(participantData)
                    .select()
                    .single();
                if (!createError) {
                    meetingParticipant = created;
                    updatedCount++;
                }
            }
            // Generate signature token if needed
            if (meetingParticipant && meetingParticipant.signature_required && !meetingParticipant.signature_token) {
                const token = await this.generateSignatureToken(meetingParticipant.id, meeting.signature_expiry_minutes);
                // Send email with signature link
                const baseUrl = process.env.API_URL || 'http://localhost:3000';
                const signatureUrl = `${baseUrl}/api/meetings/signature/${token}`;
                try {
                    await this.emailService.sendSignatureEmail(participant.email, participant.name, meeting.title, participant.duration_minutes, signatureUrl, meeting.signature_expiry_minutes || 5);
                }
                catch (emailError) {
                    console.error(`Failed to send signature email to ${participant.email}:`, emailError);
                }
            }
        }
        // Update log status
        await db
            .from('meeting_attendance_logs')
            .update({
            sync_status: 'SUCCESS',
            participants_found: participants.length,
            participants_updated: updatedCount,
            synced_at: new Date()
        })
            .eq('id', log?.id);
        // Update meeting status if completed
        if (new Date() > new Date(meeting.end_time || new Date())) {
            await db
                .from('meetings')
                .update({ status: 'COMPLETED' })
                .eq('id', meetingId);
        }
        return {
            meeting_id: meetingId,
            total_found: participants.length,
            total_updated: updatedCount,
            participants
        };
    }
    async generateSignatureToken(meetingParticipantId, expiryMinutes) {
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date();
        expiresAt.setMinutes(expiresAt.getMinutes() + expiryMinutes);
        // Update participant with token
        const { error: updateError } = await db
            .from('meeting_participants')
            .update({
            signature_token: token,
            signature_token_expires: expiresAt
        })
            .eq('id', meetingParticipantId);
        if (updateError)
            throw new Error('Failed to generate signature token');
        // Also create in signature_tokens table
        await db
            .from('signature_tokens')
            .insert({
            meeting_participant_id: meetingParticipantId,
            token,
            expires_at: expiresAt
        });
        return token;
    }
    async getSignatureTokenInfo(token) {
        const { data, error } = await db
            .from('signature_tokens')
            .select(`
        *,
        meeting_participant:meeting_participant_id(
          *,
          meeting:meeting_id(
            id,
            title,
            organization_id
          )
        )
      `)
            .eq('token', token)
            .eq('is_used', false)
            .single();
        if (error || !data)
            throw new Error('Invalid or expired signature token');
        if (new Date(data.expires_at) < new Date()) {
            throw new Error('Signature token has expired');
        }
        return data;
    }
    async submitSignature(token, signatureData, signatureType, ipAddress) {
        // Get token info
        const tokenInfo = await this.getSignatureTokenInfo(token);
        // Update participant with signature
        const { error: updateError } = await db
            .from('meeting_participants')
            .update({
            signature_data: signatureData,
            signature_signed_at: new Date()
        })
            .eq('id', tokenInfo.meeting_participant_id);
        if (updateError)
            throw new Error('Failed to save signature');
        // Mark token as used
        const { error: tokenError } = await db
            .from('signature_tokens')
            .update({
            is_used: true,
            used_at: new Date(),
            ip_address: ipAddress
        })
            .eq('token', token);
        if (tokenError)
            throw new Error('Failed to update token status');
        return {
            success: true,
            message: 'Signature submitted successfully',
            meeting_title: tokenInfo.meeting_participant.meeting.title
        };
    }
    async getMeetingParticipants(meetingId, organizationId) {
        const { data: participants, error } = await db
            .from('meeting_participants')
            .select('*')
            .eq('meeting_id', meetingId)
            .order('participant_name');
        if (error)
            throw new Error('Failed to fetch participants');
        return participants || [];
    }
    async getMeetingStats(meetingId) {
        const { data: participants } = await db
            .from('meeting_participants')
            .select('attendance_status, is_qualified, signature_data')
            .eq('meeting_id', meetingId);
        return {
            total_participants: participants?.length || 0,
            present_count: participants?.filter(p => p.attendance_status === 'PRESENT').length || 0,
            qualified_count: participants?.filter(p => p.is_qualified === true).length || 0,
            signed_count: participants?.filter(p => p.signature_data).length || 0
        };
    }
    isValidMeetingLink(link, platform) {
        const patterns = {
            'GOOGLE_MEET': /^https?:\/\/(meet\.google\.com\/[a-z-]+)/i,
            'ZOOM': /^https?:\/\/(zoom\.us\/j\/\d+)/i,
            'TEAMS': /^https?:\/\/(teams\.microsoft\.com\/l\/meetup-join\/[^\/]+)/i
        };
        return patterns[platform]?.test(link) || false;
    }
    mapToResponseDTO(meeting, stats) {
        return {
            id: meeting.id,
            organization_id: meeting.organization_id,
            created_by: meeting.created_by,
            created_by_name: meeting.created_by_user?.full_name,
            title: meeting.title,
            description: meeting.description,
            meeting_link: meeting.meeting_link,
            platform: meeting.platform,
            start_time: meeting.start_time,
            end_time: meeting.end_time,
            duration_minutes: meeting.duration_minutes,
            min_attendance_minutes: meeting.min_attendance_minutes,
            requires_signature: meeting.requires_signature,
            signature_expiry_minutes: meeting.signature_expiry_minutes,
            status: meeting.status,
            join_instructions: meeting.join_instructions,
            meeting_metadata: meeting.meeting_metadata,
            created_at: meeting.created_at,
            updated_at: meeting.updated_at,
            stats
        };
    }
}
