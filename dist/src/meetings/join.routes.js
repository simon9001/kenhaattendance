// src/meetings/join.routes.ts
import { Hono } from 'hono';
import { MeetingService } from './meeting.service.js';
const joinRouter = new Hono();
const meetingService = new MeetingService();
// GET /api/join/:code — fetch meeting info (public, rate-limited in index.ts)
joinRouter.get('/:code', async (c) => {
    try {
        const code = c.req.param('code');
        if (!code)
            return c.json({ error: 'Code is required' }, 400);
        const meeting = await meetingService.getMeetingByCode(code);
        return c.json({
            title: meeting.title,
            description: meeting.description,
            platform: meeting.platform,
            start_time: meeting.start_time,
            end_time: meeting.end_time,
            duration_minutes: meeting.duration_minutes,
            min_attendance_minutes: meeting.min_attendance_minutes,
            organisation_name: meeting.organizations?.name || 'AttendSync',
            status: meeting.status,
        });
    }
    catch (error) {
        return c.json({ error: error.message }, 404);
    }
});
// POST /api/join/:code — submit identity, record join time
joinRouter.post('/:code', async (c) => {
    try {
        const code = c.req.param('code');
        const body = await c.req.json().catch(() => ({}));
        const { email, name, deviceFingerprint } = body;
        if (!code)
            return c.json({ error: 'Code is required' }, 400);
        if (!email?.trim())
            return c.json({ error: 'Email is required' }, 400);
        if (!name?.trim())
            return c.json({ error: 'Name is required' }, 400);
        const result = await meetingService.recordJoin(code, email.trim(), name.trim(), deviceFingerprint);
        return c.json(result);
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// POST /api/join/:code/ping — heartbeat every 30 s (never throws to the client)
joinRouter.post('/:code/ping', async (c) => {
    try {
        const code = c.req.param('code');
        const body = await c.req.json().catch(() => ({}));
        const { email } = body;
        if (!code || !email)
            return c.json({ ok: false }, 400);
        await meetingService.pingPresence(code, email);
        return c.json({ ok: true });
    }
    catch {
        return c.json({ ok: false });
    }
});
// POST /api/join/:code/leave — explicit leave via button click
joinRouter.post('/:code/leave', async (c) => {
    try {
        const code = c.req.param('code');
        const body = await c.req.json().catch(() => ({}));
        const { email } = body;
        if (!code || !email)
            return c.json({ error: 'Code and email are required' }, 400);
        const result = await meetingService.recordLeave(code, email);
        return c.json(result);
    }
    catch (error) {
        return c.json({ error: error.message }, 400);
    }
});
// POST /api/join/:code/beacon — leave signal sent by navigator.sendBeacon on tab/window close
// The browser sends this as Content-Type: application/json (Blob). Response is ignored by client.
joinRouter.post('/:code/beacon', async (c) => {
    try {
        const code = c.req.param('code');
        const body = await c.req.json().catch(() => ({}));
        const { email } = body;
        if (code && email)
            await meetingService.recordLeave(code, email);
    }
    catch {
        // Silently swallow — beacon is best-effort
    }
    return c.body(null, 204);
});
export default joinRouter;
