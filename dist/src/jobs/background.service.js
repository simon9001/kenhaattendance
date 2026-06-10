// src/jobs/background.service.ts
import { adminDb as db } from '../config/database.js';
import { MeetingService } from '../meetings/meeting.service.js';
import { EmailService } from '../utils/email.service.js';
const MAX_ATTEMPTS = 4;
const RETRY_DELAYS = [0, 60_000, 300_000, 900_000]; // 0s, 1m, 5m, 15m
class EmailRetryQueue {
    queue = [];
    emailService = new EmailService();
    enqueue(payload) {
        this.queue.push({
            id: `${payload.participantEmail}-${Date.now()}`,
            payload,
            attempts: 0,
            nextRetryAt: Date.now(),
        });
    }
    enqueueBulk(payloads) {
        for (const p of payloads)
            this.enqueue(p);
    }
    async flush() {
        const now = Date.now();
        const due = this.queue.filter(j => j.nextRetryAt <= now);
        let sent = 0;
        let failed = 0;
        for (const job of due) {
            try {
                await this.emailService.sendSignatureEmail(job.payload.participantEmail, job.payload.participantName, job.payload.meetingTitle, job.payload.duration, job.payload.signatureUrl, job.payload.expiryMinutes);
                this.queue = this.queue.filter(j => j.id !== job.id);
                sent++;
            }
            catch (err) {
                job.attempts++;
                if (job.attempts >= MAX_ATTEMPTS) {
                    console.error(`[EmailQueue] Permanently failed after ${MAX_ATTEMPTS} attempts: ${job.payload.participantEmail} — ${err.message}`);
                    this.queue = this.queue.filter(j => j.id !== job.id);
                    failed++;
                }
                else {
                    job.nextRetryAt = Date.now() + (RETRY_DELAYS[job.attempts] ?? 900_000);
                    console.warn(`[EmailQueue] Retry ${job.attempts}/${MAX_ATTEMPTS} scheduled for ${job.payload.participantEmail}`);
                }
            }
        }
        return { sent, failed, pending: this.queue.length };
    }
    get size() { return this.queue.length; }
}
export const emailQueue = new EmailRetryQueue();
// ─── BackgroundService ────────────────────────────────────────────────────────
export class BackgroundService {
    meetingService = new MeetingService();
    timers = [];
    start() {
        console.log('[Background] Service starting…');
        // Auto-leave stale participants every 60 s
        this.timers.push(setInterval(() => this.runAutoLeave(), 60_000));
        // Retry failed emails every 2 min
        this.timers.push(setInterval(() => this.runEmailRetry(), 120_000));
        // Sync active meetings + auto-end expired ones every 90 s
        this.timers.push(setInterval(() => this.runMeetingSync(), 90_000));
        // Initial sweep 10 s after boot (gives DB time to settle)
        setTimeout(() => this.runAutoLeave(), 10_000);
        console.log('[Background] Service running — auto-leave(60s) | email-retry(120s) | sync(90s)');
    }
    stop() {
        for (const t of this.timers)
            clearInterval(t);
        this.timers = [];
        console.log('[Background] Service stopped.');
    }
    // ── Auto-leave stale participants ──────────────────────────────────────────
    // A participant is "stale" if they're PRESENT but their last ping is >5 min old.
    // Ping updates leave_time every 30 s, so >5 min means they disconnected silently.
    async runAutoLeave() {
        try {
            const result = await this.meetingService.autoLeaveStaleParticipants();
            if (result.processed > 0) {
                console.log(`[Background] Auto-left ${result.processed} stale participant(s).`);
            }
        }
        catch (err) {
            console.error('[Background] Auto-leave error:', err.message);
        }
    }
    // ── Retry failed signature emails ──────────────────────────────────────────
    async runEmailRetry() {
        if (emailQueue.size === 0)
            return;
        try {
            const { sent, failed, pending } = await emailQueue.flush();
            if (sent > 0 || failed > 0) {
                console.log(`[Background] Email retry — sent:${sent} failed:${failed} pending:${pending}`);
            }
        }
        catch (err) {
            console.error('[Background] Email retry error:', err.message);
        }
    }
    // ── Sync active platform meetings + auto-end expired ones ──────────────────
    async runMeetingSync() {
        try {
            const { data: activeMeetings } = await db
                .from('meetings')
                .select('id, created_by, organization_id, platform, end_time')
                .eq('status', 'ACTIVE')
                .in('platform', ['GOOGLE_MEET', 'TEAMS', 'ZOOM']);
            if (!activeMeetings || activeMeetings.length === 0)
                return;
            const now = new Date();
            for (const m of activeMeetings) {
                if (m.end_time && new Date(m.end_time) < now) {
                    this.meetingService.endMeeting(m.id, m.organization_id).catch(err => console.error(`[Background] Auto-end failed for ${m.id}:`, err.message));
                    continue;
                }
                this.meetingService
                    .syncAttendance(m.id, m.created_by, m.organization_id)
                    .catch(err => console.error(`[Background] Sync failed for ${m.id}:`, err.message));
            }
        }
        catch (err) {
            console.error('[Background] Meeting sync error:', err.message);
        }
    }
}
export const backgroundService = new BackgroundService();
