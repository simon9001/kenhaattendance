// src/index.ts
import dotenv from 'dotenv';
dotenv.config();
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import authRouter from './auth/auth.routes.js';
import { db, adminDb, dbMonitor } from './config/database.js';
import userRouter from './Users/user.routes.js';
import staffRouter from './Users/staff.routes.js';
import meetingRouter from './meetings/meeting.routes.js';
import joinRouter from './meetings/join.routes.js';
import organisationRouter from './organisation/organisation.routes.js';
import attendanceRouter from './attendance/attendance.routes.js';
import reportsRouter from './reports/reports.routes.js';
import { MeetingService } from './meetings/meeting.service.js';
import { backgroundService } from './jobs/background.service.js';
// ─── Env Validation ───────────────────────────────────────────────────────────
const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'JWT_SECRET', 'TOKEN_ENCRYPTION_KEY'];
const missing = required.filter(v => !process.env[v]);
if (missing.length > 0) {
    console.error('\n❌ Missing required environment variables:', missing.join(', '));
    process.exit(1);
}
if ((process.env.TOKEN_ENCRYPTION_KEY || '').length < 64) {
    console.error('\n❌ TOKEN_ENCRYPTION_KEY must be a 64-char hex string. Generate: openssl rand -hex 32');
    process.exit(1);
}
// ─── Simple in-memory rate limiter ───────────────────────────────────────────
// Stores { count, resetAt } per key. Cleans up every minute.
const rateLimitMap = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [key, val] of rateLimitMap.entries()) {
        if (val.resetAt < now)
            rateLimitMap.delete(key);
    }
}, 60_000);
function rateLimit(maxPerMinute) {
    return async (c, next) => {
        const ip = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'unknown';
        const key = `${c.req.path}:${ip}`;
        const now = Date.now();
        const entry = rateLimitMap.get(key);
        if (!entry || entry.resetAt < now) {
            rateLimitMap.set(key, { count: 1, resetAt: now + 60_000 });
        }
        else {
            entry.count++;
            if (entry.count > maxPerMinute) {
                return c.json({ error: 'Too many requests. Please try again in a minute.' }, 429);
            }
        }
        await next();
    };
}
// ─── App Setup ────────────────────────────────────────────────────────────────
const app = new Hono();
app.use('*', logger());
// CORS: allow frontend URL + localhost in development
const allowedOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:5173',
    'http://localhost:5173',
    'http://localhost:3001',
].filter((v, i, a) => a.indexOf(v) === i); // deduplicate
app.use('*', cors({
    origin: (origin) => {
        if (!origin)
            return allowedOrigins[0]; // same-origin / curl
        return allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    exposeHeaders: ['Content-Length', 'Content-Disposition'],
    maxAge: 600,
    credentials: true,
}));
// ─── Health Endpoints ─────────────────────────────────────────────────────────
app.get('/', async (c) => {
    const status = await dbMonitor.checkConnection();
    return c.json({
        status: 'Server is running',
        version: '2.0.0',
        supabase: { connected: status.connected, latency: status.latency ? `${status.latency}ms` : undefined },
        timestamp: new Date().toISOString(),
    });
});
app.get('/health', (c) => c.json({
    status: 'healthy',
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    timestamp: new Date().toISOString(),
}));
app.get('/supabase-status', async (c) => {
    const status = await dbMonitor.checkConnection();
    return c.json({ status: status.connected ? 'connected' : 'disconnected', ...status }, status.connected ? 200 : 503);
});
// ─── Rate-limited auth routes ─────────────────────────────────────────────────
// 20 login/register attempts per IP per minute
app.use('/api/auth/login', rateLimit(20));
app.use('/api/auth/register', rateLimit(10));
app.use('/api/auth/forgot-password', rateLimit(5));
// Signature submission: 5 per IP per minute (prevents brute-force token guessing)
app.use('/api/sign-in/*/submit', rateLimit(5));
// Join routes: 20 lookups, 10 joins, 120 pings (generous — 30 s interval × 4 per min headroom)
app.use('/api/join/:code', rateLimit(20));
app.use('/api/join/:code/ping', rateLimit(120));
app.use('/api/join/:code/leave', rateLimit(20));
app.use('/api/join/:code/beacon', rateLimit(20));
// ─── Routes ───────────────────────────────────────────────────────────────────
app.route('/api/auth', authRouter);
app.route('/api/users', userRouter);
app.route('/api/staff', staffRouter);
app.route('/api/meetings', meetingRouter);
app.route('/api/join', joinRouter); // separate path avoids /:id wildcard conflict
app.route('/api/organisations', organisationRouter);
app.route('/api/reports', reportsRouter);
app.route('/api', attendanceRouter);
// ─── Zoom Webhook ─────────────────────────────────────────────────────────────
// Receives Zoom events: meeting.ended, participant.left
app.post('/webhooks/zoom', async (c) => {
    try {
        const body = await c.req.json();
        // Zoom URL validation challenge
        if (body.event === 'endpoint.url_validation') {
            const crypto = await import('crypto');
            const hash = crypto.default
                .createHmac('sha256', process.env.ZOOM_WEBHOOK_SECRET_TOKEN || '')
                .update(body.payload.plainToken)
                .digest('hex');
            return c.json({ plainToken: body.payload.plainToken, encryptedToken: hash });
        }
        if (body.event === 'meeting.ended') {
            const zoomMeetingId = body.payload?.object?.id;
            if (zoomMeetingId) {
                // Find meeting by link pattern
                const { data: meetings } = await adminDb
                    .from('meetings')
                    .select('id, created_by, organization_id')
                    .ilike('meeting_link', `%zoom.us/j/${zoomMeetingId}%`)
                    .eq('status', 'ACTIVE');
                if (meetings && meetings.length > 0) {
                    const meetingService = new MeetingService();
                    for (const m of meetings) {
                        meetingService.endMeeting(m.id, m.organization_id).catch(err => console.error(`[ZoomWebhook] endMeeting failed for ${m.id}:`, err.message));
                    }
                }
            }
        }
        return c.json({ received: true });
    }
    catch (err) {
        console.error('[ZoomWebhook] Error:', err.message);
        return c.json({ error: 'Webhook processing failed' }, 500);
    }
});
// ─── Server Bootstrap ─────────────────────────────────────────────────────────
async function startServer() {
    console.log('\n' + '='.repeat(52));
    console.log('  AttendTrack Server v2.0');
    console.log('='.repeat(52));
    const status = await dbMonitor.checkConnection();
    console.log(status.connected
        ? `✅ Supabase connected (${status.latency}ms)`
        : `❌ Supabase disconnected: ${status.message}`);
    const port = parseInt(process.env.PORT || '3000');
    serve({ fetch: app.fetch, port }, (info) => {
        console.log(`\n🌐 http://localhost:${info.port}`);
        console.log(`🔐 Auth:     http://localhost:${info.port}/api/auth`);
        console.log(`📊 Health:   http://localhost:${info.port}/health`);
        console.log(`📬 Webhooks: http://localhost:${info.port}/webhooks/zoom`);
        console.log('='.repeat(52) + '\n');
        // Start background jobs (auto-leave, email retry, meeting sync)
        backgroundService.start();
    });
}
process.on('SIGTERM', () => { console.log('\n📴 Shutting down…'); process.exit(0); });
process.on('SIGINT', () => { console.log('\n📴 Shutting down…'); process.exit(0); });
startServer().catch(err => { console.error('❌ Failed to start server:', err); process.exit(1); });
