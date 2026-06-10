// src/physical/physical.service.ts
import { adminDb as db } from '../config/database.js';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
export class PhysicalService {
    generateQRToken(meetingId) {
        return jwt.sign({ meetingId }, process.env.JWT_SECRET, { expiresIn: '5m' });
    }
    async validateQR(meetingId, qrToken, lat, lng) {
        try {
            const decoded = jwt.verify(qrToken, process.env.JWT_SECRET);
            if (decoded.meetingId !== meetingId) {
                return { valid: false, error: 'QR code does not match this meeting' };
            }
        }
        catch {
            return { valid: false, error: 'QR code is invalid or has expired' };
        }
        // Fetch meeting details
        const { data: meeting, error } = await db
            .from('meetings')
            .select(`
        *,
        organizations:organization_id (
          name
        )
      `)
            .eq('id', meetingId)
            .single();
        if (error || !meeting) {
            return { valid: false, error: 'Meeting not found' };
        }
        const metadata = meeting.meeting_metadata || {};
        const geoFenceRadiusM = metadata.geoFenceRadiusM || 100;
        const staffIdGateEnabled = metadata.staffIdGateEnabled || false;
        const org = meeting.organizations;
        // Check geo-fence coordinates
        const meetingLat = metadata.latitude || metadata.lat;
        const meetingLng = metadata.longitude || metadata.lng;
        if (meetingLat !== undefined && meetingLng !== undefined) {
            const distance = this.calculateDistance(lat, lng, Number(meetingLat), Number(meetingLng));
            if (distance > geoFenceRadiusM) {
                return {
                    valid: false,
                    error: `You are too far from the venue. Distance: ${Math.round(distance)}m. Geo-fence limit: ${geoFenceRadiusM}m.`,
                    meetingTitle: meeting.title,
                    venueName: metadata.venueName,
                    organisationName: org?.name || 'AttendSync Organization',
                    staffIdGateEnabled,
                    geoFenceRadiusM
                };
            }
        }
        return {
            valid: true,
            meetingTitle: meeting.title,
            venueName: metadata.venueName,
            organisationName: org?.name || 'AttendSync Organization',
            staffIdGateEnabled,
            geoFenceRadiusM
        };
    }
    async submitPhysicalSignature(meetingId, qrToken, signatureDataUrl, attendeeLat, attendeeLng, saveToLibrary, deviceFingerprint, staffId, guestName, guestDesignation, guestDepartment) {
        // Validate QR token first
        try {
            const decoded = jwt.verify(qrToken, process.env.JWT_SECRET);
            if (decoded.meetingId !== meetingId) {
                throw new Error('QR code does not match this meeting');
            }
        }
        catch {
            throw new Error('QR code is invalid or has expired');
        }
        // Fetch meeting details
        const { data: meeting, error: meetingErr } = await db
            .from('meetings')
            .select('*')
            .eq('id', meetingId)
            .single();
        if (meetingErr || !meeting) {
            throw new Error('Meeting not found');
        }
        // Determine participant details
        let participantEmail = '';
        let participantName = guestName || 'Guest Participant';
        // If staffId was provided, look up the user profile
        if (staffId) {
            // In our design, we search by staffId or email in the users table
            // Let's search by email or custom field. For now, since user has email:
            const { data: user } = await db
                .from('users')
                .select('*')
                .eq('email', staffId) // We allow email as staffId
                .single();
            if (user) {
                participantEmail = user.email;
                participantName = user.full_name;
                // Save to user signature library if requested
                if (saveToLibrary) {
                    const userMeta = user.user_metadata || {};
                    const library = userMeta.signatureLibrary || [];
                    if (!library.includes(signatureDataUrl)) {
                        library.push(signatureDataUrl);
                        await db
                            .from('users')
                            .update({
                            user_metadata: {
                                ...userMeta,
                                signatureLibrary: library
                            }
                        })
                            .eq('id', user.id);
                    }
                }
            }
            else {
                // Fallback email if they just typed a non-existent email as staffId
                if (staffId.includes('@')) {
                    participantEmail = staffId;
                }
            }
        }
        if (!participantEmail) {
            participantEmail = `guest-${Date.now()}@attendancesystem.com`;
        }
        // Record participant in meeting_participants
        const participantMeta = {
            deviceFingerprint,
            designation: guestDesignation,
            department: guestDepartment,
            attendeeLat,
            attendeeLng,
            type: 'PHYSICAL_QR'
        };
        // Check if participant already recorded
        const { data: existing } = await db
            .from('meeting_participants')
            .select('*')
            .eq('meeting_id', meetingId)
            .eq('participant_email', participantEmail)
            .single();
        let participantId = '';
        const now = new Date();
        if (existing) {
            participantId = existing.id;
            await db
                .from('meeting_participants')
                .update({
                attendance_status: 'PRESENT',
                is_qualified: true,
                duration_minutes: meeting.duration_minutes || 60,
                join_time: existing.join_time || now,
                signature_data: signatureDataUrl,
                signature_signed_at: now,
                participant_metadata: {
                    ...(existing.participant_metadata || {}),
                    ...participantMeta
                }
            })
                .eq('id', existing.id);
        }
        else {
            const { data: created, error: createErr } = await db
                .from('meeting_participants')
                .insert({
                meeting_id: meetingId,
                participant_email: participantEmail,
                participant_name: participantName,
                attendance_status: 'PRESENT',
                is_qualified: true,
                duration_minutes: meeting.duration_minutes || 60,
                join_time: now,
                signature_required: true,
                signature_data: signatureDataUrl,
                signature_signed_at: now,
                participant_metadata: participantMeta
            })
                .select()
                .single();
            if (createErr) {
                throw new Error(`Failed to record physical attendance: ${createErr.message}`);
            }
            participantId = created.id;
        }
        const hash = crypto.createHash('sha256').update(signatureDataUrl).digest('hex');
        return {
            success: true,
            participantId,
            signedAt: now.toISOString(),
            signatureHash: hash
        };
    }
    calculateDistance(lat1, lon1, lat2, lon2) {
        const R = 6371e3; // metres
        const phi1 = lat1 * Math.PI / 180;
        const phi2 = lat2 * Math.PI / 180;
        const deltaPhi = (lat2 - lat1) * Math.PI / 180;
        const deltaLambda = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) *
                Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c; // in metres
    }
}
