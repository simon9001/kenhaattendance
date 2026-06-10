// src/meetings/platform.service.ts
import { adminDb as db } from '../config/database.js';
import { google } from 'googleapis';
import crypto from 'crypto';
// ─── AES-256-GCM Token Encryption ────────────────────────────────────────────
const ENCRYPTION_KEY_HEX = process.env.TOKEN_ENCRYPTION_KEY || '';
function getEncryptionKey() {
    if (!ENCRYPTION_KEY_HEX || ENCRYPTION_KEY_HEX.length < 64) {
        throw new Error('TOKEN_ENCRYPTION_KEY must be a 32-byte hex string (64 chars). Generate with: openssl rand -hex 32');
    }
    return Buffer.from(ENCRYPTION_KEY_HEX, 'hex');
}
function encryptToken(plaintext) {
    if (!plaintext)
        return '';
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    // Format: iv:tag:ciphertext (all hex)
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}
function decryptToken(ciphertext) {
    if (!ciphertext)
        return '';
    // If not encrypted (legacy plain token), return as-is
    if (!ciphertext.includes(':'))
        return ciphertext;
    const key = getEncryptionKey();
    const parts = ciphertext.split(':');
    if (parts.length !== 3)
        return ciphertext;
    const [ivHex, tagHex, encHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const enc = Buffer.from(encHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return decipher.update(enc).toString('utf8') + decipher.final('utf8');
}
// ─── Google Meet API helper ───────────────────────────────────────────────────
async function fetchGoogleUserInfo(accessToken) {
    const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok)
        throw new Error('Failed to fetch Google user info');
    const data = await res.json();
    return { email: data.email ?? '', name: data.name ?? '' };
}
export class PlatformService {
    async createGoogleMeet(connection, meetingData) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        const oauth2Client = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
        oauth2Client.setCredentials({
            access_token: decryptToken(validConnection.access_token),
            refresh_token: decryptToken(validConnection.refresh_token),
            expiry_date: new Date(validConnection.token_expiry).getTime(),
        });
        const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
        const event = {
            summary: meetingData.title,
            description: meetingData.description || '',
            start: {
                dateTime: meetingData.start_time
                    ? new Date(meetingData.start_time).toISOString()
                    : new Date().toISOString(),
            },
            end: {
                dateTime: meetingData.end_time
                    ? new Date(meetingData.end_time).toISOString()
                    : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
            conferenceData: {
                createRequest: {
                    requestId: `meet-${Date.now()}-${Math.random().toString(36).substring(7)}`,
                    conferenceSolutionKey: { type: 'hangoutsMeet' },
                },
            },
        };
        const response = await calendar.events.insert({
            calendarId: 'primary',
            requestBody: event,
            conferenceDataVersion: 1,
        });
        if (!response.data?.hangoutLink) {
            throw new Error('Failed to generate Google Meet link. Ensure Google Calendar permissions are granted.');
        }
        return response.data.hangoutLink;
    }
    async createZoomMeeting(connection, meetingData) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        const accessToken = decryptToken(validConnection.access_token);
        const body = {
            topic: meetingData.title,
            type: 2, // scheduled
            start_time: meetingData.start_time
                ? new Date(meetingData.start_time).toISOString()
                : new Date().toISOString(),
            duration: meetingData.duration_minutes || 60,
            settings: {
                join_before_host: true,
                waiting_room: false,
                participant_video: true,
                host_video: true,
            },
        };
        const res = await fetch('https://api.zoom.us/v2/users/me/meetings', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });
        const text = await res.text();
        if (!res.ok) {
            console.error(`❌ Zoom Meeting Creation Failed (HTTP ${res.status}). Raw response:`, text);
            let errorMsg = `Zoom API error (HTTP ${res.status})`;
            try {
                const parsed = JSON.parse(text);
                if (parsed.message)
                    errorMsg += `: ${parsed.message}`;
            }
            catch {
                errorMsg += `: ${text.substring(0, 150).trim()}`;
            }
            throw new Error(errorMsg);
        }
        const data = JSON.parse(text);
        if (!data.join_url)
            throw new Error('Failed to generate Zoom meeting link.');
        return data.join_url;
    }
    // Returns both the join URL and the Graph API meeting ID.
    // The meetingId is needed for attendance reports — store it in meeting_metadata.
    async createTeamsMeeting(connection, meetingData) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        const accessToken = decryptToken(validConnection.access_token);
        const event = {
            startDateTime: meetingData.start_time
                ? new Date(meetingData.start_time).toISOString()
                : new Date().toISOString(),
            endDateTime: meetingData.end_time
                ? new Date(meetingData.end_time).toISOString()
                : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            subject: meetingData.title,
        };
        const res = await fetch('https://graph.microsoft.com/v1.0/me/onlineMeetings', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(event),
        });
        const text = await res.text();
        if (!res.ok) {
            console.error(`❌ Teams Meeting Creation Failed (HTTP ${res.status}). Raw response:`, text);
            try {
                const parsed = JSON.parse(text);
                // Personal Microsoft accounts don't support /me/onlineMeetings
                if (parsed.error?.code === 'AuthenticationError' || parsed.error?.code === 'Forbidden') {
                    throw new Error('Your Microsoft account does not support creating Teams meetings via API. ' +
                        'This requires a Microsoft 365 work or school account. Please paste a Teams link manually.');
                }
                if (parsed.error?.message) {
                    throw new Error(`Microsoft Graph API error: ${parsed.error.message}`);
                }
            }
            catch (e) {
                if (e.message?.includes('Microsoft'))
                    throw e;
            }
            throw new Error(`Microsoft Graph API error (HTTP ${res.status}): ${text.substring(0, 200).replace(/<[^>]*>/g, '').trim()}`);
        }
        const data = JSON.parse(text);
        if (!data.joinWebUrl) {
            throw new Error('Failed to generate Microsoft Teams link. Ensure permissions are granted.');
        }
        return { joinUrl: data.joinWebUrl, meetingId: data.id ?? '' };
    }
    async connectPlatform(userId, platform, authCode, redirectUri) {
        let tokens;
        switch (platform) {
            case 'GOOGLE_MEET':
                tokens = await this.exchangeGoogleCode(authCode, redirectUri);
                break;
            case 'ZOOM':
                tokens = await this.exchangeZoomCode(authCode, redirectUri);
                break;
            case 'TEAMS':
                tokens = await this.exchangeTeamsCode(authCode, redirectUri);
                break;
            default:
                throw new Error('Unsupported platform');
        }
        // Preserve existing refresh token if new one is empty (e.g. Google subsequent connection)
        let finalRefreshToken = tokens.refresh_token;
        if (!finalRefreshToken) {
            const existing = await this.getPlatformConnection(userId, platform);
            if (existing && existing.refresh_token) {
                finalRefreshToken = decryptToken(existing.refresh_token);
            }
        }
        // Encrypt tokens before storing
        const { data: connection, error } = await db
            .from('user_platform_connections')
            .upsert({
            user_id: userId,
            platform,
            access_token: encryptToken(tokens.access_token),
            refresh_token: encryptToken(finalRefreshToken),
            token_expiry: tokens.expiry,
            platform_user_email: tokens.email,
            platform_user_name: tokens.name,
            is_active: true,
            updated_at: new Date(),
        }, { onConflict: 'user_id,platform' })
            .select()
            .single();
        if (error)
            throw new Error(`Failed to connect ${platform}: ${error.message}`);
        return connection;
    }
    /**
     * Save already-exchanged OAuth tokens directly (used during SSO sign-up).
     * Unlike connectPlatform(), this does NOT re-exchange an auth code.
     */
    async connectPlatformDirect(userId, platform, accessToken, refreshToken, expiry, email, name) {
        // Preserve existing refresh token if new one is empty
        let finalRefreshToken = refreshToken;
        if (!finalRefreshToken) {
            const existing = await this.getPlatformConnection(userId, platform);
            if (existing && existing.refresh_token) {
                finalRefreshToken = decryptToken(existing.refresh_token);
            }
        }
        const { data: connection, error } = await db
            .from('user_platform_connections')
            .upsert({
            user_id: userId,
            platform,
            access_token: encryptToken(accessToken),
            refresh_token: encryptToken(finalRefreshToken),
            token_expiry: expiry,
            platform_user_email: email,
            platform_user_name: name,
            is_active: true,
            updated_at: new Date(),
        }, { onConflict: 'user_id,platform' })
            .select()
            .single();
        if (error)
            throw new Error(`Failed to auto-connect ${platform}: ${error.message}`);
        return connection;
    }
    async getPlatformConnection(userId, platform) {
        const { data, error } = await db
            .from('user_platform_connections')
            .select('*')
            .eq('user_id', userId)
            .eq('platform', platform)
            .eq('is_active', true)
            .single();
        if (error)
            return null;
        return data;
    }
    async disconnectPlatform(userId, platform) {
        const { data, error } = await db
            .from('user_platform_connections')
            .delete()
            .eq('user_id', userId)
            .eq('platform', platform)
            .select();
        if (error)
            throw new Error(`Failed to disconnect ${platform}: ${error.message}`);
        return data;
    }
    async refreshTokenIfNeeded(connection) {
        if (new Date(connection.token_expiry) > new Date()) {
            return connection;
        }
        let newTokens;
        switch (connection.platform) {
            case 'GOOGLE_MEET':
                newTokens = await this.refreshGoogleToken(decryptToken(connection.refresh_token));
                break;
            case 'ZOOM':
                newTokens = await this.refreshZoomToken(decryptToken(connection.refresh_token));
                break;
            case 'TEAMS':
                newTokens = await this.refreshTeamsToken(decryptToken(connection.refresh_token));
                break;
            default:
                throw new Error('Unsupported platform');
        }
        const newRefresh = newTokens.refresh_token
            ? encryptToken(newTokens.refresh_token)
            : connection.refresh_token;
        const { data, error } = await db
            .from('user_platform_connections')
            .update({
            access_token: encryptToken(newTokens.access_token),
            refresh_token: newRefresh,
            token_expiry: newTokens.expiry,
            updated_at: new Date(),
        })
            .eq('id', connection.id)
            .select()
            .single();
        if (error)
            throw new Error('Failed to refresh token');
        return data;
    }
    async getMeetingParticipants(connection, meetingLink, startTime, endTime, meetingMetadata) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        switch (connection.platform) {
            case 'GOOGLE_MEET':
                return this.getGoogleMeetParticipants(validConnection, meetingLink, startTime, endTime);
            case 'ZOOM':
                return this.getZoomParticipants(validConnection, meetingLink, startTime, endTime);
            case 'TEAMS':
                return this.getTeamsParticipants(validConnection, meetingLink, startTime, endTime, meetingMetadata);
            default:
                throw new Error('Unsupported platform');
        }
    }
    // ─── Google ────────────────────────────────────────────────────────────────
    async exchangeGoogleCode(code, redirectUri) {
        console.log('🔄 Google OAuth Exchange started with redirect_uri:', redirectUri);
        const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: process.env.GOOGLE_CLIENT_ID || '',
                client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
            }),
        });
        const text = await res.text();
        if (!res.ok) {
            console.error('❌ Google OAuth Exchange Failed. Raw response:', text);
            let errorMsg = `Google OAuth failed (HTTP ${res.status})`;
            try {
                const parsed = JSON.parse(text);
                if (parsed.error_description || parsed.error) {
                    errorMsg += `: ${parsed.error_description || parsed.error}`;
                }
            }
            catch {
                errorMsg += `: ${text.substring(0, 150).replace(/<[^>]*>/g, '').trim()}`;
            }
            throw new Error(errorMsg);
        }
        const data = JSON.parse(text);
        // Fetch user info separately — token endpoint does not return email/name
        const userInfo = await fetchGoogleUserInfo(data.access_token);
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token ?? '',
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
            email: userInfo.email,
            name: userInfo.name,
        };
    }
    async refreshGoogleToken(refreshToken) {
        const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                refresh_token: refreshToken,
                client_id: process.env.GOOGLE_CLIENT_ID || '',
                client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
                grant_type: 'refresh_token',
            }),
        });
        const text = await res.text();
        if (!res.ok) {
            console.error('❌ Google Token Refresh Failed. Raw response:', text);
            let errorMsg = `Failed to refresh Google token (HTTP ${res.status})`;
            try {
                const parsed = JSON.parse(text);
                if (parsed.error_description || parsed.error) {
                    errorMsg += `: ${parsed.error_description || parsed.error}`;
                }
            }
            catch {
                errorMsg += `: ${text.substring(0, 150).replace(/<[^>]*>/g, '').trim()}`;
            }
            throw new Error(errorMsg);
        }
        const data = JSON.parse(text);
        return {
            access_token: data.access_token,
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
        };
    }
    async getGoogleMeetParticipants(connection, meetingLink, _startTime, _endTime) {
        const meetingCode = this.extractGoogleMeetId(meetingLink);
        const accessToken = decryptToken(connection.access_token);
        const res = await fetch(`https://meet.googleapis.com/v1/spaces/${meetingCode}/participants`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (res.ok) {
            const data = await res.json();
            const participants = (data.participants ?? []).map((p) => ({
                email: p.email ?? '',
                name: p.displayName ?? '',
                join_time: p.joinTime,
                leave_time: p.leaveTime,
                duration_minutes: this.calculateDuration(p.joinTime, p.leaveTime),
            }));
            if (participants.length > 0)
                return { participants };
        }
        // Google Meet REST API is only available for active meetings with the API enabled.
        // We do NOT fall back to Calendar invite lists — those reflect invitations, not attendance.
        // Internal browser-based tracking (ping/leave) remains the source of truth for Google Meet.
        const syncNote = `Google Meet API unavailable (HTTP ${res.status}). Internal tracking is the attendance source for this meeting.`;
        console.warn(`[GoogleMeet] ${syncNote}`);
        return { participants: [], syncNote };
    }
    // ─── Zoom ──────────────────────────────────────────────────────────────────
    async exchangeZoomCode(code, redirectUri) {
        const res = await fetch('https://zoom.us/oauth/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Authorization: `Basic ${Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')}`,
            },
            body: new URLSearchParams({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
        });
        const data = await res.json();
        const userInfo = await fetch('https://api.zoom.us/v2/users/me', {
            headers: { Authorization: `Bearer ${data.access_token}` },
        }).then(r => r.json());
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token ?? '',
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
            email: userInfo.email ?? '',
            name: `${userInfo.first_name ?? ''} ${userInfo.last_name ?? ''}`.trim(),
        };
    }
    async refreshZoomToken(refreshToken) {
        const res = await fetch('https://zoom.us/oauth/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Authorization: `Basic ${Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')}`,
            },
            body: new URLSearchParams({ refresh_token: refreshToken, grant_type: 'refresh_token' }),
        });
        const data = await res.json();
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
        };
    }
    async getZoomParticipants(connection, meetingLink, _startTime, _endTime) {
        const meetingId = this.extractZoomMeetingId(meetingLink);
        const accessToken = decryptToken(connection.access_token);
        const res = await fetch(`https://api.zoom.us/v2/metrics/meetings/${meetingId}/participants`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        const text = await res.text();
        if (!res.ok) {
            let errorMsg = `Zoom API error (HTTP ${res.status})`;
            try {
                const parsed = JSON.parse(text);
                if (parsed.message)
                    errorMsg += `: ${parsed.message}`;
            }
            catch {
                errorMsg += `: ${text.substring(0, 150).replace(/<[^>]*>/g, '').trim()}`;
            }
            throw new Error(errorMsg);
        }
        const data = JSON.parse(text);
        const participants = (data.participants ?? []).map((p) => ({
            email: p.user_email ?? '',
            name: p.name ?? '',
            join_time: p.join_time,
            leave_time: p.leave_time,
            duration_minutes: p.duration ?? 0,
        }));
        return { participants };
    }
    // ─── Teams ─────────────────────────────────────────────────────────────────
    async exchangeTeamsCode(code, redirectUri) {
        const authority = process.env.MICROSOFT_AUTHORITY || 'https://login.microsoftonline.com/common';
        const clientId = process.env.TEAMS_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID || '';
        const clientSecret = process.env.TEAMS_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET || '';
        const res = await fetch(`${authority}/oauth2/v2.0/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                code,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
            }),
        });
        const data = await res.json();
        // Fetch user info from MS Graph
        const userRes = await fetch('https://graph.microsoft.com/v1.0/me', {
            headers: { Authorization: `Bearer ${data.access_token}` },
        }).then(r => r.json());
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token ?? '',
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
            email: userRes.mail ?? userRes.userPrincipalName ?? '',
            name: userRes.displayName ?? '',
        };
    }
    async refreshTeamsToken(refreshToken) {
        const authority = process.env.MICROSOFT_AUTHORITY || 'https://login.microsoftonline.com/common';
        const clientId = process.env.TEAMS_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID || '';
        const clientSecret = process.env.TEAMS_CLIENT_SECRET || process.env.MICROSOFT_CLIENT_SECRET || '';
        const res = await fetch(`${authority}/oauth2/v2.0/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                refresh_token: refreshToken,
                grant_type: 'refresh_token',
            }),
        });
        const data = await res.json();
        return {
            access_token: data.access_token,
            expiry: new Date(Date.now() + (data.expires_in ?? 3600) * 1000),
        };
    }
    async getTeamsParticipants(connection, _meetingLink, _startTime, _endTime, meetingMetadata) {
        const accessToken = decryptToken(connection.access_token);
        const graphMeetingId = meetingMetadata?.teams_meeting_id;
        if (!graphMeetingId) {
            const syncNote = 'Teams sync requires the meeting to be created via the API (no teams_meeting_id in metadata). Internal tracking is the attendance source.';
            console.warn(`[Teams] ${syncNote}`);
            return { participants: [], syncNote };
        }
        const reportsUrl = `https://graph.microsoft.com/v1.0/me/onlineMeetings/${graphMeetingId}/attendanceReports`;
        const res = await fetch(reportsUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!res.ok) {
            const text = await res.text();
            let parsed = {};
            try {
                parsed = JSON.parse(text);
            }
            catch { }
            const errCode = parsed.error?.code ?? '';
            const errMsg = parsed.error?.message ?? '';
            if (errCode === 'AuthenticationError' || errCode === 'Forbidden' || res.status === 403) {
                const syncNote = 'Teams attendance reports require a Microsoft 365 work/school account. Internal tracking is the attendance source.';
                console.warn(`[Teams] ${syncNote}`);
                return { participants: [], syncNote };
            }
            if (res.status === 404 || errCode === 'NotFound') {
                const syncNote = 'Teams attendance report not ready yet — reports are available ~60s after meeting ends. Retry sync in a few minutes.';
                console.warn(`[Teams] ${syncNote}`);
                return { participants: [], syncNote };
            }
            throw new Error(`Microsoft Graph API error (HTTP ${res.status}): ${errMsg || 'Unknown error'}`);
        }
        const data = await res.json();
        const report = data.value?.[0];
        if (!report)
            return { participants: [], syncNote: 'Teams returned no attendance reports for this meeting.' };
        const detailRes = await fetch(`${reportsUrl}/${report.id}/attendanceRecords`, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!detailRes.ok)
            return { participants: [], syncNote: 'Failed to fetch Teams attendance records.' };
        const detailData = await detailRes.json();
        const participants = (detailData.value ?? []).map((r) => ({
            email: r.emailAddress ?? '',
            name: r.identity?.displayName ?? '',
            join_time: r.attendanceIntervals?.[0]?.joinDateTime,
            leave_time: r.attendanceIntervals?.[0]?.leaveDateTime,
            duration_minutes: r.totalAttendanceInSeconds
                ? Math.floor(r.totalAttendanceInSeconds / 60)
                : Math.floor((r.attendanceIntervals?.[0]?.durationInSeconds ?? 0) / 60),
        }));
        return { participants };
    }
    // ─── Helpers ───────────────────────────────────────────────────────────────
    extractGoogleMeetId(link) {
        const match = link.match(/meet\.google\.com\/([a-z-]+)/i);
        if (!match)
            throw new Error('Invalid Google Meet link');
        return match[1];
    }
    extractZoomMeetingId(link) {
        const match = link.match(/zoom\.us\/j\/(\d+)/i);
        if (!match)
            throw new Error('Invalid Zoom meeting link');
        return match[1];
    }
    extractTeamsMeetingId(link) {
        const match = link.match(/teams\.microsoft\.com\/l\/meetup-join\/([^\/]+)/i);
        if (!match)
            throw new Error('Invalid Teams meeting link');
        return match[1];
    }
    calculateDuration(joinTime, leaveTime) {
        if (!joinTime || !leaveTime)
            return 0;
        return Math.floor((new Date(leaveTime).getTime() - new Date(joinTime).getTime()) / 60000);
    }
}
