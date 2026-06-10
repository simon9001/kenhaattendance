// src/meetings/meeting.service.ts
import { adminDb as db } from '../config/database.js';
import { PlatformService } from './platform.service.js';
import { EmailService } from '../utils/email.service.js';
import { emailQueue } from '../jobs/background.service.js';
import crypto from 'crypto';
// How long (minutes) a participant can go without a ping before they're auto-left
const STALE_PING_MINUTES = 5;
// Grace period for participants who just joined and haven't sent a first ping yet
const FRESH_JOIN_GRACE_MIN = 8;
export class MeetingService {
    platformService;
    emailService;
    constructor() {
        this.platformService = new PlatformService();
        this.emailService = new EmailService();
    }
    get frontendUrl() {
        return process.env.FRONTEND_URL || 'http://localhost:5173';
    }
    signatureUrl(token) {
        return `${this.frontendUrl}/sign-in/${token}`;
    }
    generateMeetingCode() {
        // 8 bytes = 64 bits of entropy (16 hex chars)
        return crypto.randomBytes(8).toString('hex');
    }
    // Centralised qualification check — single source of truth
    isQualified(durationMinutes, minRequired) {
        return durationMinutes >= minRequired;
    }
    // ─── Meeting CRUD ─────────────────────────────────────────────────────────────
    async createMeeting(userId, organizationId, meetingData) {
        let connection = null;
        const needsAutoLink = !meetingData.meeting_link;
        if (needsAutoLink) {
            connection = await this.platformService.getPlatformConnection(userId, meetingData.platform);
            if (connection) {
                try {
                    if (meetingData.platform === 'GOOGLE_MEET') {
                        meetingData.meeting_link = await this.platformService.createGoogleMeet(connection, meetingData);
                    }
                    else if (meetingData.platform === 'TEAMS') {
                        const result = await this.platformService.createTeamsMeeting(connection, meetingData);
                        meetingData.meeting_link = result.joinUrl;
                        meetingData.meeting_metadata = {
                            ...(meetingData.meeting_metadata || {}),
                            teams_meeting_id: result.meetingId,
                        };
                    }
                    else if (meetingData.platform === 'ZOOM') {
                        meetingData.meeting_link = await this.platformService.createZoomMeeting(connection, meetingData);
                    }
                }
                catch (platformErr) {
                    console.warn(`[CreateMeeting] Auto-generate ${meetingData.platform} link failed: ${platformErr.message}`);
                    meetingData.meeting_link = '';
                }
            }
        }
        const meetingCode = this.generateMeetingCode();
        const frontendUrl = this.frontendUrl;
        const { data: meeting, error } = await db
            .from('meetings')
            .insert({
            organization_id: organizationId,
            created_by: userId,
            title: meetingData.title,
            description: meetingData.description || '',
            meeting_link: meetingData.meeting_link || '',
            platform: meetingData.platform,
            start_time: meetingData.start_time || new Date(),
            end_time: meetingData.end_time || new Date(Date.now() + 3_600_000),
            duration_minutes: meetingData.duration_minutes || 60,
            min_attendance_minutes: meetingData.min_attendance_minutes || 0,
            requires_signature: meetingData.requires_signature !== false,
            signature_expiry_minutes: meetingData.signature_expiry_minutes || 1440,
            join_instructions: meetingData.join_instructions || '',
            meeting_metadata: {
                ...(meetingData.meeting_metadata || {}),
                meeting_code: meetingCode,
                tracking_join_url: `${frontendUrl}/join/${meetingCode}`,
            },
            status: 'SCHEDULED',
        })
            .select()
            .single();
        if (error || !meeting)
            throw new Error(`Failed to create meeting: ${error?.message || 'Unknown error'}`);
        return this.mapToResponseDTO(meeting);
    }
    async getMeetingById(meetingId, userId, organizationId) {
        const { data: meeting, error } = await db
            .from('meetings')
            .select('*, created_by_user:created_by(full_name, email)')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (error || !meeting)
            throw new Error('Meeting not found');
        const [{ data: org }, { data: pList }, stats] = await Promise.all([
            db.from('organizations').select('name').eq('id', meeting.organization_id).single(),
            db.from('meeting_participants').select('*').eq('meeting_id', meetingId).order('participant_name'),
            this.getMeetingStats(meetingId),
        ]);
        const mappedParticipants = (pList || []).map(p => ({
            id: p.id,
            meetingId: p.meeting_id,
            participant_email: p.participant_email,
            participant_name: p.participant_name,
            guestName: p.participant_name,
            guestEmail: p.participant_email,
            join_time: p.join_time,
            leave_time: p.leave_time,
            duration_minutes: p.duration_minutes || 0,
            attendance_status: p.attendance_status,
            is_qualified: p.is_qualified,
            thresholdMet: p.is_qualified,
            signedAt: p.signature_signed_at,
            signatureImageUrl: p.signature_data,
            signature_data: p.signature_data,
            signature_signed_at: p.signature_signed_at,
        }));
        const response = this.mapToResponseDTO(meeting, stats);
        response.organisation = { id: meeting.organization_id, name: org?.name || 'AttendSync' };
        response.participants = mappedParticipants;
        const code = meeting.meeting_metadata?.meeting_code;
        if (code) {
            response.tracking_join_url = `${this.frontendUrl}/join/${code}`;
            response.meeting_code = code;
        }
        return response;
    }
    async getAllMeetings(userId, organizationId, filters) {
        let query = db
            .from('meetings')
            .select('*', { count: 'exact' })
            .eq('organization_id', organizationId);
        if (filters?.status)
            query = query.eq('status', filters.status);
        if (filters?.platform)
            query = query.eq('platform', filters.platform);
        if (filters?.start_date)
            query = query.gte('start_time', filters.start_date);
        if (filters?.end_date)
            query = query.lte('end_time', filters.end_date);
        query = query.order('created_at', { ascending: false });
        const { data: meetings, error, count } = await query;
        if (error)
            throw new Error(`Failed to fetch meetings: ${error.message}`);
        const meetingsWithStats = await Promise.all((meetings || []).map(async (m) => {
            const stats = await this.getMeetingStats(m.id);
            return this.mapToResponseDTO(m, stats);
        }));
        return { meetings: meetingsWithStats, total: count || 0 };
    }
    async updateMeeting(meetingId, userId, organizationId, updateData) {
        const { data: existing, error: checkError } = await db
            .from('meetings')
            .select('created_by')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (checkError || !existing)
            throw new Error('Meeting not found');
        if (existing.created_by !== userId)
            throw new Error('You can only update your own meetings');
        const { data: meeting, error } = await db
            .from('meetings')
            .update({ ...updateData, updated_at: new Date() })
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
        if (meeting.created_by !== userId)
            throw new Error('You can only delete your own meetings');
        const { error } = await db.from('meetings').delete().eq('id', meetingId);
        if (error)
            throw new Error(`Failed to delete meeting: ${error.message}`);
    }
    // ─── Meeting State ─────────────────────────────────────────────────────────────
    async setMeetingStatus(meetingId, status, organizationId) {
        const { error } = await db
            .from('meetings')
            .update({ status, updated_at: new Date() })
            .eq('id', meetingId)
            .eq('organization_id', organizationId);
        if (error)
            throw new Error(`Failed to update meeting status: ${error.message}`);
    }
    async endMeeting(meetingId, organizationId) {
        const { data: meeting, error } = await db
            .from('meetings')
            .update({ status: 'COMPLETED', updated_at: new Date() })
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .select()
            .single();
        if (error || !meeting)
            throw new Error(`Failed to end meeting: ${error?.message || 'Not found'}`);
        // Auto-sync attendance from platform (non-blocking, delayed for Teams)
        if (meeting.platform && !['NONE', 'CUSTOM'].includes(meeting.platform)) {
            const syncDelay = meeting.platform === 'TEAMS' ? 90_000 : 0;
            setTimeout(() => {
                this.syncAttendance(meetingId, meeting.created_by, organizationId).catch(err => console.error(`[EndMeeting] Sync failed for ${meetingId}:`, err.message));
            }, syncDelay);
        }
        if (!meeting.requires_signature)
            return { count: 0 };
        const { data: participants } = await db
            .from('meeting_participants')
            .select('id, participant_email, participant_name, duration_minutes')
            .eq('meeting_id', meetingId)
            .eq('is_qualified', true)
            .is('signature_data', null);
        if (!participants || participants.length === 0)
            return { count: 0 };
        const payloads = [];
        for (const p of participants) {
            try {
                const token = await this.generateSignatureToken(p.id, meeting.signature_expiry_minutes || 1440);
                payloads.push({
                    participantEmail: p.participant_email,
                    participantName: p.participant_name || 'Attendee',
                    meetingTitle: meeting.title,
                    duration: p.duration_minutes || 0,
                    signatureUrl: this.signatureUrl(token),
                    expiryMinutes: meeting.signature_expiry_minutes || 1440,
                });
            }
            catch (tokenErr) {
                console.error(`[EndMeeting] Token gen failed for ${p.participant_email}:`, tokenErr.message);
            }
        }
        // Use the retry queue instead of fire-and-forget
        emailQueue.enqueueBulk(payloads);
        return { count: payloads.length };
    }
    // ─── Participants ─────────────────────────────────────────────────────────────
    async addParticipant(meetingId, email, name, organizationId) {
        const { data: created, error } = await db
            .from('meeting_participants')
            .insert({
            meeting_id: meetingId,
            participant_email: email,
            participant_name: name,
            attendance_status: 'PRESENT',
            is_qualified: true,
            duration_minutes: 60,
            join_time: new Date(),
        })
            .select()
            .single();
        if (error)
            throw new Error(`Failed to add participant: ${error.message}`);
        return created;
    }
    async inviteParticipants(meetingId, participants, organizationId) {
        const { data: meeting } = await db.from('meetings').select('*').eq('id', meetingId).single();
        if (!meeting)
            throw new Error('Meeting not found');
        const startTime = new Date(meeting.start_time || Date.now());
        const meetingCode = meeting.meeting_metadata?.meeting_code;
        const joinUrl = meetingCode
            ? `${this.frontendUrl}/join/${meetingCode}`
            : meeting.meeting_link || '';
        await Promise.allSettled(participants.map(async (p) => {
            const email = typeof p === 'string' ? p : p.email;
            const name = (typeof p === 'object' && p.name) ? p.name : email.split('@')[0] || 'Attendee';
            await db
                .from('meeting_participants')
                .upsert({
                meeting_id: meetingId,
                participant_email: email,
                participant_name: name,
                attendance_status: 'ABSENT',
                is_qualified: false,
                duration_minutes: 0,
            }, { onConflict: 'meeting_id,participant_email' });
            try {
                await this.emailService.sendMeetingInviteEmail(email, name, meeting.title, joinUrl, startTime, meeting.platform || 'GOOGLE_MEET');
            }
            catch (err) {
                console.error(`[Invite] Email failed for ${email}:`, err.message);
            }
        }));
    }
    async resendSignatureLinks(meetingId, organizationId) {
        const { data: meeting } = await db
            .from('meetings').select('*')
            .eq('id', meetingId).eq('organization_id', organizationId)
            .single();
        if (!meeting)
            throw new Error('Meeting not found');
        const { data: participants } = await db
            .from('meeting_participants')
            .select('id, participant_email, participant_name, duration_minutes')
            .eq('meeting_id', meetingId)
            .eq('is_qualified', true)
            .is('signature_data', null);
        if (!participants || participants.length === 0)
            return { count: 0 };
        const payloads = [];
        for (const p of participants) {
            const token = await this.generateSignatureToken(p.id, meeting.signature_expiry_minutes || 1440);
            payloads.push({
                participantEmail: p.participant_email,
                participantName: p.participant_name || 'Attendee',
                meetingTitle: meeting.title,
                duration: p.duration_minutes || 0,
                signatureUrl: this.signatureUrl(token),
                expiryMinutes: meeting.signature_expiry_minutes || 1440,
            });
        }
        emailQueue.enqueueBulk(payloads);
        return { count: payloads.length };
    }
    async resendSignatureLinkForParticipant(meetingId, participantEmail, organizationId) {
        const { data: meeting } = await db
            .from('meetings')
            .select('title, signature_expiry_minutes, organization_id')
            .eq('id', meetingId).eq('organization_id', organizationId)
            .single();
        if (!meeting)
            throw new Error('Meeting not found');
        const { data: participant } = await db
            .from('meeting_participants')
            .select('id, participant_name, duration_minutes')
            .eq('meeting_id', meetingId)
            .eq('participant_email', participantEmail)
            .is('signature_data', null)
            .single();
        if (!participant)
            throw new Error('Participant not found or already signed');
        const token = await this.generateSignatureToken(participant.id, meeting.signature_expiry_minutes || 1440);
        emailQueue.enqueue({
            participantEmail,
            participantName: participant.participant_name || 'Attendee',
            meetingTitle: meeting.title,
            duration: participant.duration_minutes || 0,
            signatureUrl: this.signatureUrl(token),
            expiryMinutes: meeting.signature_expiry_minutes || 1440,
        });
    }
    // ─── Public Join Tracking ─────────────────────────────────────────────────────
    async getMeetingByCode(code) {
        // Query via JSONB field — avoids full-table scan
        const { data: meeting } = await db
            .from('meetings')
            .select('*, organizations:organization_id(name)')
            .filter('meeting_metadata->>meeting_code', 'eq', code)
            .maybeSingle();
        if (meeting)
            return meeting;
        // Legacy fallback: some old records stored code in a top-level column
        const { data: legacy } = await db
            .from('meetings')
            .select('*, organizations:organization_id(name)')
            .eq('meeting_code', code)
            .maybeSingle();
        if (legacy)
            return legacy;
        throw new Error('Meeting not found for the provided code');
    }
    async recordJoin(code, participantEmail, participantName, deviceFingerprint) {
        const meeting = await this.getMeetingByCode(code);
        const now = new Date();
        await db.from('meeting_attendance_logs').insert({
            meeting_id: meeting.id,
            sync_status: 'JOIN_EVENT',
            raw_response: { email: participantEmail, name: participantName, deviceFingerprint, time: now.toISOString() },
        });
        const { data: existing } = await db
            .from('meeting_participants')
            .select('*')
            .eq('meeting_id', meeting.id)
            .eq('participant_email', participantEmail)
            .single();
        const finalName = participantName || existing?.participant_name || participantEmail.split('@')[0] || 'Attendee';
        const metadata = { ...(existing?.participant_metadata || {}), deviceFingerprint, type: 'INTERNAL_JOIN_LINK' };
        if (existing) {
            await db.from('meeting_participants').update({
                attendance_status: 'PRESENT',
                is_qualified: true,
                join_time: existing.join_time || now,
                participant_name: finalName,
                participant_metadata: metadata,
            }).eq('id', existing.id);
        }
        else {
            await db.from('meeting_participants').insert({
                meeting_id: meeting.id,
                participant_email: participantEmail,
                participant_name: finalName,
                attendance_status: 'PRESENT',
                is_qualified: true,
                duration_minutes: meeting.duration_minutes || 60,
                join_time: now,
                signature_required: meeting.requires_signature,
                participant_metadata: metadata,
            });
        }
        return { meeting_link: meeting.meeting_link || '', meeting_title: meeting.title };
    }
    // Ping updates leave_time as "last seen at" so the auto-leave job can detect staleness
    async pingPresence(code, email) {
        const meeting = await this.getMeetingByCode(code);
        await db
            .from('meeting_participants')
            .update({ leave_time: new Date() })
            .eq('meeting_id', meeting.id)
            .eq('participant_email', email)
            .eq('attendance_status', 'PRESENT');
    }
    async recordLeave(code, email) {
        const meeting = await this.getMeetingByCode(code);
        const now = new Date();
        const { data: participant } = await db
            .from('meeting_participants')
            .select('join_time, leave_time, duration_minutes, participant_metadata')
            .eq('meeting_id', meeting.id)
            .eq('participant_email', email)
            .single();
        const joinTime = participant?.join_time
            ? new Date(participant.join_time)
            : new Date(meeting.start_time || now);
        // Use the earlier of: (a) last known ping, (b) now
        // This prevents inflated duration if the user left much earlier but clicked Leave late
        const lastPing = participant?.leave_time ? new Date(participant.leave_time) : null;
        const leaveTime = lastPing && lastPing < now ? lastPing : now;
        const duration = Math.max(0, Math.floor((leaveTime.getTime() - joinTime.getTime()) / 60_000));
        const minRequired = meeting.min_attendance_minutes || 0;
        const qualified = this.isQualified(duration, minRequired);
        await db.from('meeting_participants').update({
            leave_time: leaveTime,
            duration_minutes: duration,
            attendance_status: qualified ? 'PRESENT' : 'PARTIAL',
            is_qualified: qualified,
            signature_required: meeting.requires_signature && qualified,
            participant_metadata: {
                ...(participant?.participant_metadata || {}),
                duration_source: 'INTERNAL',
            },
        })
            .eq('meeting_id', meeting.id)
            .eq('participant_email', email);
        return { duration_minutes: duration, meeting_title: meeting.title };
    }
    // ─── Auto-leave stale participants (called by BackgroundService) ──────────────
    // Marks PRESENT participants as left if they haven't pinged in STALE_PING_MINUTES.
    async autoLeaveStaleParticipants() {
        const staleThreshold = new Date(Date.now() - STALE_PING_MINUTES * 60_000);
        const freshThreshold = new Date(Date.now() - FRESH_JOIN_GRACE_MIN * 60_000);
        // Case 1: Has pinged before (leave_time is set) but ping is old
        const { data: pingedStale } = await db
            .from('meeting_participants')
            .select('id, join_time, leave_time, participant_metadata, meeting_id')
            .eq('attendance_status', 'PRESENT')
            .not('leave_time', 'is', null)
            .lt('leave_time', staleThreshold.toISOString());
        // Case 2: Joined but never sent a ping (leave_time is null) and grace period expired
        const { data: neverPinged } = await db
            .from('meeting_participants')
            .select('id, join_time, leave_time, participant_metadata, meeting_id')
            .eq('attendance_status', 'PRESENT')
            .is('leave_time', null)
            .lt('join_time', freshThreshold.toISOString());
        const candidates = [...(pingedStale || []), ...(neverPinged || [])];
        if (candidates.length === 0)
            return { processed: 0 };
        // Fetch meeting details for all affected meetings in one query
        const meetingIds = [...new Set(candidates.map(p => p.meeting_id))];
        const { data: meetings } = await db
            .from('meetings')
            .select('id, status, min_attendance_minutes, requires_signature, signature_expiry_minutes, title')
            .in('id', meetingIds)
            .eq('status', 'ACTIVE'); // only process participants in still-active meetings
        const meetingMap = new Map((meetings || []).map(m => [m.id, m]));
        let processed = 0;
        for (const p of candidates) {
            const meeting = meetingMap.get(p.meeting_id);
            if (!meeting)
                continue; // meeting ended already — skip
            const joinTime = p.join_time ? new Date(p.join_time) : new Date();
            const leaveTime = p.leave_time ? new Date(p.leave_time) : joinTime;
            const duration = Math.max(0, Math.floor((leaveTime.getTime() - joinTime.getTime()) / 60_000));
            const qualified = this.isQualified(duration, meeting.min_attendance_minutes || 0);
            await db.from('meeting_participants').update({
                attendance_status: qualified ? 'PRESENT' : 'PARTIAL',
                is_qualified: qualified,
                duration_minutes: duration,
                leave_time: leaveTime,
                signature_required: meeting.requires_signature && qualified,
                participant_metadata: {
                    ...(p.participant_metadata || {}),
                    duration_source: 'PING',
                    auto_left_at: new Date().toISOString(),
                },
            }).eq('id', p.id);
            processed++;
        }
        return { processed };
    }
    // ─── Platform Sync ────────────────────────────────────────────────────────────
    async syncAttendance(meetingId, userId, organizationId) {
        const { data: meeting, error: meetingError } = await db
            .from('meetings')
            .select('*')
            .eq('id', meetingId)
            .eq('organization_id', organizationId)
            .single();
        if (meetingError || !meeting)
            throw new Error('Meeting not found');
        if (meeting.created_by !== userId)
            throw new Error('You can only sync attendance for your own meetings');
        const connection = await this.platformService.getPlatformConnection(userId, meeting.platform);
        if (!connection)
            throw new Error(`Please connect your ${meeting.platform} account first`);
        const { participants, syncNote } = await this.platformService.getMeetingParticipants(connection, meeting.meeting_link, new Date(meeting.start_time || new Date()), new Date(meeting.end_time || new Date()), meeting.meeting_metadata ?? {});
        if (syncNote) {
            console.warn(`[Sync] ${meetingId}: ${syncNote}`);
        }
        const { data: log } = await db
            .from('meeting_attendance_logs')
            .insert({
            meeting_id: meetingId,
            sync_status: 'SYNCING',
            raw_response: { participants_count: participants.length, sync_note: syncNote },
        })
            .select()
            .single();
        let updatedCount = 0;
        for (const participant of participants) {
            const platformDuration = participant.duration_minutes;
            const isQualifiedNow = this.isQualified(platformDuration, meeting.min_attendance_minutes || 0);
            const attendanceStatus = platformDuration > 0 ? 'PRESENT' : 'ABSENT';
            const { data: existing } = await db
                .from('meeting_participants')
                .select('id, duration_minutes, is_qualified, participant_metadata')
                .eq('meeting_id', meetingId)
                .eq('participant_email', participant.email)
                .single();
            let meetingParticipant;
            if (existing) {
                const internalDuration = existing.duration_minutes || 0;
                // Take the LONGER duration — never penalise someone because the platform under-counted
                const finalDuration = Math.max(internalDuration, platformDuration);
                // Never downgrade qualification — if internal tracking already qualified them, keep it
                const finalQualified = existing.is_qualified || this.isQualified(finalDuration, meeting.min_attendance_minutes || 0);
                const { data: updated } = await db
                    .from('meeting_participants')
                    .update({
                    join_time: participant.join_time,
                    leave_time: participant.leave_time,
                    duration_minutes: finalDuration,
                    attendance_status: finalDuration > 0 ? 'PRESENT' : attendanceStatus,
                    is_qualified: finalQualified,
                    signature_required: meeting.requires_signature && finalQualified,
                    participant_metadata: {
                        ...(existing.participant_metadata || {}),
                        duration_source: platformDuration >= internalDuration ? 'PLATFORM' : 'INTERNAL',
                        last_synced_at: new Date().toISOString(),
                    },
                })
                    .eq('id', existing.id)
                    .select()
                    .single();
                meetingParticipant = updated;
            }
            else {
                const { data: created } = await db
                    .from('meeting_participants')
                    .insert({
                    meeting_id: meetingId,
                    participant_email: participant.email,
                    participant_name: participant.name,
                    join_time: participant.join_time,
                    leave_time: participant.leave_time,
                    duration_minutes: platformDuration,
                    attendance_status: attendanceStatus,
                    is_qualified: isQualifiedNow,
                    signature_required: meeting.requires_signature && isQualifiedNow,
                    participant_metadata: {
                        duration_source: 'PLATFORM',
                        last_synced_at: new Date().toISOString(),
                    },
                })
                    .select()
                    .single();
                meetingParticipant = created;
            }
            if (meetingParticipant)
                updatedCount++;
            // Queue signature email if needed
            if (meetingParticipant?.signature_required &&
                !meetingParticipant.signature_token &&
                !meetingParticipant.signature_data) {
                try {
                    const token = await this.generateSignatureToken(meetingParticipant.id, meeting.signature_expiry_minutes || 1440);
                    emailQueue.enqueue({
                        participantEmail: participant.email,
                        participantName: participant.name,
                        meetingTitle: meeting.title,
                        duration: meetingParticipant.duration_minutes,
                        signatureUrl: this.signatureUrl(token),
                        expiryMinutes: meeting.signature_expiry_minutes || 1440,
                    });
                }
                catch (err) {
                    console.error(`[Sync] Token gen failed for ${participant.email}:`, err.message);
                }
            }
        }
        await db
            .from('meeting_attendance_logs')
            .update({
            sync_status: 'SUCCESS',
            participants_found: participants.length,
            participants_updated: updatedCount,
            synced_at: new Date(),
            raw_response: { participants_count: participants.length, sync_note: syncNote },
        })
            .eq('id', log?.id);
        if (meeting.end_time && new Date() > new Date(meeting.end_time)) {
            await db.from('meetings').update({ status: 'COMPLETED' }).eq('id', meetingId);
        }
        return { meeting_id: meetingId, total_found: participants.length, total_updated: updatedCount, sync_note: syncNote, participants };
    }
    // ─── Signature Token Management ───────────────────────────────────────────────
    async generateSignatureToken(meetingParticipantId, expiryMinutes) {
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);
        // Invalidate any previous unused tokens for this participant
        await db
            .from('signature_tokens')
            .update({ is_used: true })
            .eq('meeting_participant_id', meetingParticipantId)
            .eq('is_used', false);
        await db.from('meeting_participants').update({
            signature_token: token,
            signature_token_expires: expiresAt,
        }).eq('id', meetingParticipantId);
        const { error } = await db.from('signature_tokens').insert({
            meeting_participant_id: meetingParticipantId,
            token,
            expires_at: expiresAt,
        });
        if (error)
            throw new Error('Failed to generate signature token');
        return token;
    }
    async getSignatureTokenInfo(token) {
        const { data, error } = await db
            .from('signature_tokens')
            .select(`
        *,
        meeting_participant:meeting_participant_id(
          *,
          meeting:meeting_id(id, title, organization_id)
        )
      `)
            .eq('token', token)
            .eq('is_used', false)
            .single();
        if (error || !data)
            throw new Error('Invalid or expired signature token');
        if (new Date(data.expires_at) < new Date())
            throw new Error('Signature token has expired');
        return data;
    }
    async submitSignature(token, signatureData, signatureType, ipAddress) {
        const now = new Date();
        // Atomic update — prevents race conditions on concurrent submissions
        const { data: updatedToken, error } = await db
            .from('signature_tokens')
            .update({ is_used: true, used_at: now, ip_address: ipAddress })
            .eq('token', token)
            .eq('is_used', false)
            .gt('expires_at', now.toISOString())
            .select(`
        *,
        meeting_participant:meeting_participant_id(
          *,
          meeting:meeting_id(id, title)
        )
      `)
            .single();
        if (error || !updatedToken)
            throw new Error('Invalid, already used, or expired signature token');
        const pId = updatedToken.meeting_participant?.id || updatedToken.meeting_participant_id;
        await db.from('meeting_participants').update({
            signature_data: signatureData,
            signature_signed_at: now,
        }).eq('id', pId);
        return {
            success: true,
            message: 'Signature submitted successfully',
            meeting_title: updatedToken.meeting_participant?.meeting?.title,
        };
    }
    // ─── Stats ────────────────────────────────────────────────────────────────────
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
            qualified_count: participants?.filter(p => p.is_qualified).length || 0,
            signed_count: participants?.filter(p => p.signature_data).length || 0,
        };
    }
    // ─── Private helpers ──────────────────────────────────────────────────────────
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
            meeting_metadata: meeting.meeting_metadata || {},
            created_at: meeting.created_at,
            updated_at: meeting.updated_at,
            stats,
        };
    }
}
