// src/attendance/attendance.service.ts
import crypto from 'crypto';
import { adminDb as db } from '../config/database.js';
export class AttendanceService {
    async getPendingAttendance(userId) {
        const { data: meetings, error: meetingsError } = await db
            .from('meetings')
            .select('id')
            .eq('created_by', userId);
        if (meetingsError || !meetings || meetings.length === 0)
            return [];
        const meetingIds = meetings.map(m => m.id);
        const { data: participants, error } = await db
            .from('meeting_participants')
            .select(`
        id,
        participant_name,
        participant_email,
        duration_minutes,
        signature_token,
        meetings (
          title,
          start_time
        )
      `)
            .in('meeting_id', meetingIds)
            .eq('attendance_status', 'PRESENT')
            .eq('signature_required', true)
            .is('signature_data', null);
        if (error || !participants)
            return [];
        return participants.map((p) => ({
            id: p.id,
            meetingTitle: p.meetings?.title || 'Untitled Meeting',
            meetingDate: p.meetings?.start_time || new Date().toISOString(),
            meetingType: 'VIRTUAL',
            participantName: p.participant_name || 'Participant',
            participantEmail: p.participant_email,
            durationMinutes: p.duration_minutes || 0,
            signInToken: p.signature_token || null,
        }));
    }
    async getSignInParticipant(token) {
        const { data: tokenData, error } = await db
            .from('signature_tokens')
            .select(`
        *,
        meeting_participants (
          *,
          meetings (
            *,
            organizations:organization_id (
              name
            )
          )
        )
      `)
            .eq('token', token)
            .eq('is_used', false)
            .single();
        if (error || !tokenData)
            throw new Error('Invalid or expired signature token');
        if (new Date(tokenData.expires_at) < new Date())
            throw new Error('Signature token has expired');
        const participant = tokenData.meeting_participants;
        const meeting = participant?.meetings;
        const org = meeting?.organizations;
        const metadata = meeting?.meeting_metadata || {};
        const staffIdGateEnabled = metadata.staffIdGateEnabled || false;
        let signatureLibrary = [];
        let prefillDesignation = '';
        let prefillDepartment = '';
        if (participant?.participant_email) {
            const { data: p } = await db
                .from('participants')
                .select('*')
                .eq('email', participant.participant_email)
                .single();
            if (p) {
                prefillDesignation = p.department || '';
                prefillDepartment = p.department || '';
                const { data: sigs } = await db
                    .from('attendance_signatures')
                    .select('signature_data')
                    .eq('participant_id', p.id);
                if (sigs)
                    signatureLibrary = sigs.map(s => s.signature_data);
            }
        }
        return {
            id: participant.id,
            staffIdGateEnabled,
            meetingTitle: meeting?.title || 'Meeting',
            meetingType: 'VIRTUAL',
            dayLabel: undefined,
            organisationName: org?.name || 'AttendSync',
            prefillName: participant.participant_name,
            prefillEmail: participant.participant_email,
            prefillDesignation,
            prefillDepartment,
            signatureLibrary,
            expiresAt: tokenData.expires_at,
        };
    }
    async verifyStaff(token, staffId) {
        const { data: tokenData, error } = await db
            .from('signature_tokens')
            .select(`
        meeting_participants (
          participant_email
        )
      `)
            .eq('token', token)
            .single();
        if (error || !tokenData || !tokenData.meeting_participants) {
            throw new Error('Invalid signature token');
        }
        const participants = tokenData.meeting_participants;
        const email = Array.isArray(participants)
            ? participants[0]?.participant_email
            : participants?.participant_email;
        const { data: p, error: pError } = await db
            .from('participants')
            .select('*')
            .eq('email', email)
            .single();
        if (pError || !p) {
            throw new Error('Staff verification failed. No matching participant profile found.');
        }
        let signatureLibrary = [];
        const { data: sigs } = await db
            .from('attendance_signatures')
            .select('signature_data')
            .eq('participant_id', p.id);
        if (sigs)
            signatureLibrary = sigs.map(s => s.signature_data);
        return {
            verified: true,
            profile: {
                fullName: p.full_name,
                designation: 'Staff Member',
                department: p.department || 'Operations',
                email: p.email,
                signatureLibrary,
            },
        };
    }
    async submitSignIn(token, signatureDataUrl, saveToLibrary, deviceFingerprint, fullName, designation, department) {
        // Atomically mark token as used — only one concurrent request can win this update.
        // If the token was already used or expired, rows_affected will be 0.
        const now = new Date();
        const { data: updatedToken, error: tokenUpdateError } = await db
            .from('signature_tokens')
            .update({ is_used: true, used_at: now })
            .eq('token', token)
            .eq('is_used', false)
            .gt('expires_at', now.toISOString())
            .select(`
        *,
        meeting_participants (
          *,
          meetings (
            *
          )
        )
      `)
            .single();
        if (tokenUpdateError || !updatedToken) {
            throw new Error('This sign-in link is invalid, already used, or has expired.');
        }
        const participant = updatedToken.meeting_participants;
        const participantId = participant?.id || updatedToken.meeting_participant_id;
        const { error: updateError } = await db
            .from('meeting_participants')
            .update({
            signature_data: signatureDataUrl,
            signature_signed_at: now,
            participant_name: fullName || participant?.participant_name,
        })
            .eq('id', participantId);
        if (updateError)
            throw new Error(`Failed to submit signature: ${updateError.message}`);
        // Save to user's signature library if requested
        if (saveToLibrary && participant?.participant_email) {
            let { data: p } = await db
                .from('participants')
                .select('*')
                .eq('email', participant.participant_email)
                .single();
            if (!p) {
                const { data: created } = await db
                    .from('participants')
                    .insert({
                    organization_id: participant.meetings?.organization_id,
                    full_name: fullName || participant.participant_name,
                    email: participant.participant_email,
                    employee_number: '',
                    department: department || 'Operations',
                })
                    .select()
                    .single();
                p = created;
            }
            if (p) {
                const { data: existingSig } = await db
                    .from('attendance_signatures')
                    .select('id')
                    .eq('participant_id', p.id)
                    .eq('signature_data', signatureDataUrl)
                    .single();
                if (!existingSig) {
                    await db
                        .from('attendance_signatures')
                        .insert({ participant_id: p.id, signature_data: signatureDataUrl });
                }
            }
        }
        const hash = crypto.createHash('sha256').update(signatureDataUrl).digest('hex');
        return {
            success: true,
            signedAt: now.toISOString(),
            signatureHash: hash,
        };
    }
}
