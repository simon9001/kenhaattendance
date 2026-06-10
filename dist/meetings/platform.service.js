// src/services/platform.service.ts
import { db } from '../config/database.js';
import { google } from 'googleapis';
export class PlatformService {
    async createGoogleMeet(connection, meetingData) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        const oauth2Client = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
        oauth2Client.setCredentials({
            access_token: validConnection.access_token,
            refresh_token: validConnection.refresh_token,
            expiry_date: new Date(validConnection.token_expiry).getTime()
        });
        const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
        const event = {
            summary: meetingData.title,
            description: meetingData.description || '',
            start: {
                dateTime: meetingData.start_time ? new Date(meetingData.start_time).toISOString() : new Date().toISOString(),
            },
            end: {
                dateTime: meetingData.end_time ? new Date(meetingData.end_time).toISOString() : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
            conferenceData: {
                createRequest: {
                    requestId: `meet-${Date.now()}-${Math.random().toString(36).substring(7)}`,
                    conferenceSolutionKey: {
                        type: 'hangoutsMeet'
                    }
                }
            }
        };
        const response = await calendar.events.insert({
            calendarId: 'primary',
            requestBody: event,
            conferenceDataVersion: 1,
        });
        if (!response.data || !response.data.hangoutLink) {
            throw new Error('Failed to generate Google Meet link. Ensure you have granted Google Calendar permissions.');
        }
        return response.data.hangoutLink;
    }
    async connectPlatform(userId, platform, authCode, redirectUri) {
        // Get tokens based on platform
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
        // Save or update connection
        const { data: connection, error } = await db
            .from('user_platform_connections')
            .upsert({
            user_id: userId,
            platform,
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            token_expiry: tokens.expiry,
            platform_user_email: tokens.email,
            platform_user_name: tokens.name,
            is_active: true,
            updated_at: new Date()
        }, {
            onConflict: 'user_id,platform'
        })
            .select()
            .single();
        if (error)
            throw new Error(`Failed to connect ${platform}: ${error.message}`);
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
    async refreshTokenIfNeeded(connection) {
        if (new Date(connection.token_expiry) > new Date()) {
            return connection;
        }
        // Refresh token based on platform
        let newTokens;
        switch (connection.platform) {
            case 'GOOGLE_MEET':
                newTokens = await this.refreshGoogleToken(connection.refresh_token);
                break;
            case 'ZOOM':
                newTokens = await this.refreshZoomToken(connection.refresh_token);
                break;
            case 'TEAMS':
                newTokens = await this.refreshTeamsToken(connection.refresh_token);
                break;
            default:
                throw new Error('Unsupported platform');
        }
        // Update connection
        const { data, error } = await db
            .from('user_platform_connections')
            .update({
            access_token: newTokens.access_token,
            refresh_token: newTokens.refresh_token || connection.refresh_token,
            token_expiry: newTokens.expiry,
            updated_at: new Date()
        })
            .eq('id', connection.id)
            .select()
            .single();
        if (error)
            throw new Error('Failed to refresh token');
        return data;
    }
    async getMeetingParticipants(connection, meetingLink, startTime, endTime) {
        const validConnection = await this.refreshTokenIfNeeded(connection);
        switch (connection.platform) {
            case 'GOOGLE_MEET':
                return this.getGoogleMeetParticipants(validConnection, meetingLink, startTime, endTime);
            case 'ZOOM':
                return this.getZoomParticipants(validConnection, meetingLink, startTime, endTime);
            case 'TEAMS':
                return this.getTeamsParticipants(validConnection, meetingLink, startTime, endTime);
            default:
                throw new Error('Unsupported platform');
        }
    }
    async exchangeGoogleCode(code, redirectUri) {
        const response = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                code,
                client_id: process.env.GOOGLE_CLIENT_ID,
                client_secret: process.env.GOOGLE_CLIENT_SECRET,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code'
            })
        });
        const data = await response.json();
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expiry: new Date(Date.now() + data.expires_in * 1000),
            email: data.email,
            name: data.name
        };
    }
    async refreshGoogleToken(refreshToken) {
        const response = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                refresh_token: refreshToken,
                client_id: process.env.GOOGLE_CLIENT_ID,
                client_secret: process.env.GOOGLE_CLIENT_SECRET,
                grant_type: 'refresh_token'
            })
        });
        const data = await response.json();
        return {
            access_token: data.access_token,
            expiry: new Date(Date.now() + data.expires_in * 1000)
        };
    }
    async getGoogleMeetParticipants(connection, meetingLink, startTime, endTime) {
        // Extract meeting ID from Google Meet link
        const meetingId = this.extractGoogleMeetId(meetingLink);
        // Call Google Meet API to get participants
        const response = await fetch(`https://meet.googleapis.com/v1/spaces/${meetingId}/participants`, {
            headers: {
                'Authorization': `Bearer ${connection.access_token}`
            }
        });
        const data = await response.json();
        // Transform to our format
        return data.participants?.map((p) => ({
            email: p.email,
            name: p.displayName,
            join_time: p.joinTime,
            leave_time: p.leaveTime,
            duration_minutes: this.calculateDuration(p.joinTime, p.leaveTime)
        })) || [];
    }
    async exchangeZoomCode(code, redirectUri) {
        const response = await fetch('https://zoom.us/oauth/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Authorization': `Basic ${Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')}`
            },
            body: new URLSearchParams({
                code,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code'
            })
        });
        const data = await response.json();
        // Get user info
        const userInfo = await fetch('https://api.zoom.us/v2/users/me', {
            headers: { 'Authorization': `Bearer ${data.access_token}` }
        });
        const userData = await userInfo.json();
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expiry: new Date(Date.now() + data.expires_in * 1000),
            email: userData.email,
            name: `${userData.first_name} ${userData.last_name}`
        };
    }
    async refreshZoomToken(refreshToken) {
        const response = await fetch('https://zoom.us/oauth/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Authorization': `Basic ${Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')}`
            },
            body: new URLSearchParams({
                refresh_token: refreshToken,
                grant_type: 'refresh_token'
            })
        });
        const data = await response.json();
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expiry: new Date(Date.now() + data.expires_in * 1000)
        };
    }
    async getZoomParticipants(connection, meetingLink, startTime, endTime) {
        // Extract meeting ID from Zoom link
        const meetingId = this.extractZoomMeetingId(meetingLink);
        // Call Zoom API to get meeting participants
        const response = await fetch(`https://api.zoom.us/v2/metrics/meetings/${meetingId}/participants`, {
            headers: {
                'Authorization': `Bearer ${connection.access_token}`
            }
        });
        const data = await response.json();
        return data.participants?.map((p) => ({
            email: p.user_email,
            name: p.name,
            join_time: p.join_time,
            leave_time: p.leave_time,
            duration_minutes: p.duration
        })) || [];
    }
    async exchangeTeamsCode(code, redirectUri) {
        const response = await fetch(`https://login.microsoftonline.com/${process.env.TEAMS_TENANT_ID}/oauth2/v2.0/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: process.env.TEAMS_CLIENT_ID,
                client_secret: process.env.TEAMS_CLIENT_SECRET,
                code,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code'
            })
        });
        const data = await response.json();
        return {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expiry: new Date(Date.now() + data.expires_in * 1000),
            email: data.email,
            name: data.name
        };
    }
    async refreshTeamsToken(refreshToken) {
        const response = await fetch(`https://login.microsoftonline.com/${process.env.TEAMS_TENANT_ID}/oauth2/v2.0/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: process.env.TEAMS_CLIENT_ID,
                client_secret: process.env.TEAMS_CLIENT_SECRET,
                refresh_token: refreshToken,
                grant_type: 'refresh_token'
            })
        });
        const data = await response.json();
        return {
            access_token: data.access_token,
            expiry: new Date(Date.now() + data.expires_in * 1000)
        };
    }
    async getTeamsParticipants(connection, meetingLink, startTime, endTime) {
        // Extract meeting ID from Teams link
        const meetingId = this.extractTeamsMeetingId(meetingLink);
        // Call Microsoft Graph API to get meeting participants
        const response = await fetch(`https://graph.microsoft.com/v1.0/me/onlineMeetings/${meetingId}/attendanceReports`, {
            headers: {
                'Authorization': `Bearer ${connection.access_token}`
            }
        });
        const data = await response.json();
        return data.value?.[0]?.attendanceRecords?.map((r) => ({
            email: r.emailAddress,
            name: r.identity?.displayName,
            join_time: r.attendanceIntervals?.[0]?.joinDateTime,
            leave_time: r.attendanceIntervals?.[0]?.leaveDateTime,
            duration_minutes: r.attendanceIntervals?.[0]?.durationInSeconds ? r.attendanceIntervals[0].durationInSeconds / 60 : 0
        })) || [];
    }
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
        const join = new Date(joinTime);
        const leave = new Date(leaveTime);
        return Math.floor((leave.getTime() - join.getTime()) / 60000);
    }
}
