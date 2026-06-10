import nodemailer from 'nodemailer';

const BRAND_GREEN = '#1E4A3D';
const BRAND_ORANGE = '#C8522A';

function baseLayout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { background: #F4F6F4; font-family: 'Segoe UI', Arial, sans-serif; color: #1a1a1a; }
  .wrap { max-width: 600px; margin: 32px auto; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.07); }
  .hdr { background: ${BRAND_GREEN}; padding: 28px 36px; }
  .hdr-logo { font-size: 20px; font-weight: 800; color: #fff; letter-spacing: -0.5px; }
  .hdr-logo span { color: #7FD9B8; }
  .body { padding: 36px; }
  .title { font-size: 22px; font-weight: 700; color: #111; margin-bottom: 8px; }
  .subtitle { font-size: 14px; color: #555; line-height: 1.6; }
  .info-box { background: #F0F8F4; border: 1px solid #B8D8CC; border-radius: 8px; padding: 16px 20px; margin: 24px 0; }
  .info-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; }
  .info-label { color: #666; font-weight: 600; }
  .info-val { color: #111; }
  .btn-wrap { text-align: center; margin: 28px 0; }
  .btn { display: inline-block; background: ${BRAND_GREEN}; color: #fff !important; padding: 14px 36px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 15px; letter-spacing: -0.2px; }
  .btn:hover { background: #163a2e; }
  .btn-orange { background: ${BRAND_ORANGE}; }
  .note { font-size: 12px; color: #888; text-align: center; margin-top: 8px; }
  .ftr { background: #F4F6F4; padding: 20px 36px; text-align: center; font-size: 11px; color: #999; border-top: 1px solid #e5e5e5; }
  .divider { height: 1px; background: #eee; margin: 20px 0; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hdr">
    <div class="hdr-logo">Attend<span>Track</span></div>
  </div>
  <div class="body">${body}</div>
  <div class="ftr">
    This is an automated message from AttendTrack &bull; Do not reply to this email.<br/>
    &copy; ${new Date().getFullYear()} AttendTrack. All rights reserved.
  </div>
</div>
</body>
</html>`;
}

export interface SignatureEmailPayload {
  participantEmail: string;
  participantName: string;
  meetingTitle: string;
  duration: number;
  signatureUrl: string;
  expiryMinutes: number;
}

export class EmailService {
  private transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
      pool: true,
      maxConnections: 10,
      maxMessages: 100,
    });
  }

  private get from(): string {
    return process.env.SMTP_FROM || '"AttendTrack" <no-reply@attendtrack.app>';
  }

  // ─── Single signature email ──────────────────────────────────────────────────

  async sendSignatureEmail(
    participantEmail: string,
    participantName: string,
    meetingTitle: string,
    duration: number,
    signatureUrl: string,
    expiryMinutes: number
  ) {
    const expiryLabel = expiryMinutes >= 1440
      ? `${Math.round(expiryMinutes / 60)} hours`
      : `${expiryMinutes} minutes`;

    const body = `
      <div class="title">Sign Your Attendance</div>
      <p class="subtitle">Hi <strong>${participantName || 'there'}</strong>, thank you for attending the session below. Please sign your attendance record before the link expires.</p>
      <div class="info-box">
        <div class="info-row"><span class="info-label">SESSION</span><span class="info-val">${meetingTitle}</span></div>
        <div class="info-row"><span class="info-label">DURATION</span><span class="info-val">${duration} minutes</span></div>
        <div class="info-row"><span class="info-label">STATUS</span><span class="info-val" style="color:#1E4A3D;font-weight:700;">✓ Qualified</span></div>
      </div>
      <div class="btn-wrap">
        <a href="${signatureUrl}" class="btn">Sign Attendance Form</a>
      </div>
      <p class="note">⏱ This link expires in <strong>${expiryLabel}</strong> and can only be used once.</p>
      <div class="divider"></div>
      <p style="font-size:12px;color:#888;text-align:center;">If you did not attend this session, you can safely ignore this email.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: participantEmail,
      subject: `Sign Attendance: ${meetingTitle}`,
      html: baseLayout('Sign Your Attendance', body),
    });
  }

  // ─── Bulk signature emails (parallel, batched) ───────────────────────────────
  // Returns counts of successes and failures without throwing.
  async sendBulkSignatureEmails(
    payloads: SignatureEmailPayload[]
  ): Promise<{ sent: number; failed: number }> {
    const BATCH = 50;
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < payloads.length; i += BATCH) {
      const chunk = payloads.slice(i, i + BATCH);
      const results = await Promise.allSettled(
        chunk.map(p =>
          this.sendSignatureEmail(
            p.participantEmail,
            p.participantName,
            p.meetingTitle,
            p.duration,
            p.signatureUrl,
            p.expiryMinutes
          )
        )
      );
      for (const r of results) {
        if (r.status === 'fulfilled') sent++;
        else {
          failed++;
          console.error('[EmailService] Bulk send error:', r.reason?.message);
        }
      }
    }

    return { sent, failed };
  }

  // ─── Password reset ──────────────────────────────────────────────────────────

  async sendPasswordResetEmail(email: string, resetUrl: string) {
    const body = `
      <div class="title">Reset Your Password</div>
      <p class="subtitle">We received a request to reset your AttendTrack password. Click the button below to set a new password. This link is valid for <strong>1 hour</strong>.</p>
      <div class="btn-wrap">
        <a href="${resetUrl}" class="btn btn-orange">Reset Password</a>
      </div>
      <p class="note">If you didn't request a password reset, you can safely ignore this email. Your password will not change.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: email,
      subject: 'Reset your AttendTrack password',
      html: baseLayout('Reset Your Password', body),
    });
  }

  // ─── Team invite ─────────────────────────────────────────────────────────────

  async sendInviteEmail(email: string, name: string, inviteUrl: string) {
    const body = `
      <div class="title">You've been invited to AttendTrack</div>
      <p class="subtitle">Hi <strong>${name}</strong>, you have been added to an AttendTrack organisation. Click below to activate your account and set your password.</p>
      <div class="btn-wrap">
        <a href="${inviteUrl}" class="btn">Accept Invitation</a>
      </div>
      <p class="note">This invitation link is valid for <strong>7 days</strong>.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: email,
      subject: 'You have been invited to AttendTrack',
      html: baseLayout('Team Invitation', body),
    });
  }

  // ─── Meeting invite (join link) ───────────────────────────────────────────────

  async sendMeetingInviteEmail(
    email: string,
    name: string,
    meetingTitle: string,
    meetingLink: string,
    startTime: Date,
    platform: string
  ) {
    const platformLabel: Record<string, string> = {
      GOOGLE_MEET: 'Google Meet',
      TEAMS: 'Microsoft Teams',
      ZOOM: 'Zoom',
    };
    const body = `
      <div class="title">Meeting Invitation</div>
      <p class="subtitle">Hi <strong>${name || 'there'}</strong>, you have been invited to the following meeting:</p>
      <div class="info-box">
        <div class="info-row"><span class="info-label">SESSION</span><span class="info-val">${meetingTitle}</span></div>
        <div class="info-row"><span class="info-label">PLATFORM</span><span class="info-val">${platformLabel[platform] || platform}</span></div>
        <div class="info-row"><span class="info-label">DATE &amp; TIME</span><span class="info-val">${startTime.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' })}</span></div>
      </div>
      <div class="btn-wrap">
        <a href="${meetingLink}" class="btn">Join Meeting</a>
      </div>
      <p class="note">Attendance will be tracked automatically. Sign your attendance form when prompted after the meeting.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: email,
      subject: `Meeting Invitation: ${meetingTitle}`,
      html: baseLayout('Meeting Invitation', body),
    });
  }

  // ─── Meeting reminder ────────────────────────────────────────────────────────

  async sendMeetingReminderEmail(
    email: string,
    name: string,
    meetingTitle: string,
    meetingLink: string,
    minutesUntilStart: number
  ) {
    const label = minutesUntilStart >= 60
      ? `${Math.round(minutesUntilStart / 60)} hour(s)`
      : `${minutesUntilStart} minutes`;

    const body = `
      <div class="title">Your meeting starts soon</div>
      <p class="subtitle">Hi <strong>${name || 'there'}</strong>, your meeting <strong>${meetingTitle}</strong> starts in <strong>${label}</strong>.</p>
      <div class="btn-wrap">
        <a href="${meetingLink}" class="btn">Join Now</a>
      </div>
      <p class="note">Make sure you join on time — attendance is tracked from the moment you join.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: email,
      subject: `Reminder: ${meetingTitle} starts in ${label}`,
      html: baseLayout('Meeting Reminder', body),
    });
  }

  // ─── Attendance confirmation (after signing) ──────────────────────────────────

  async sendAttendanceConfirmationEmail(
    email: string,
    name: string,
    meetingTitle: string,
    signedAt: Date
  ) {
    const body = `
      <div class="title">Attendance Confirmed</div>
      <p class="subtitle">Hi <strong>${name || 'there'}</strong>, your attendance for <strong>${meetingTitle}</strong> has been successfully recorded and signed.</p>
      <div class="info-box">
        <div class="info-row"><span class="info-label">SESSION</span><span class="info-val">${meetingTitle}</span></div>
        <div class="info-row"><span class="info-label">SIGNED AT</span><span class="info-val">${signedAt.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' })}</span></div>
        <div class="info-row"><span class="info-label">STATUS</span><span class="info-val" style="color:#1E4A3D;font-weight:700;">✓ Recorded</span></div>
      </div>
      <p style="font-size:13px;color:#555;text-align:center;">Your attendance record is now final. No further action is needed.</p>
    `;

    return this.transporter.sendMail({
      from: this.from,
      to: email,
      subject: `Attendance Confirmed: ${meetingTitle}`,
      html: baseLayout('Attendance Confirmed', body),
    });
  }
}
