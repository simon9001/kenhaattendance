import { adminDb as db } from '../config/database.js';
import PDFDocument from 'pdfkit';
export class ReportsController {
    async generateCSVReport(c) {
        try {
            const meetingId = c.req.param('meetingId');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            // Fetch meeting details
            const { data: meeting, error: meetingError } = await db
                .from('meetings')
                .select(`
          *,
          organizations:organization_id (
            name
          )
        `)
                .eq('id', meetingId)
                .single();
            if (meetingError || !meeting) {
                return c.json({ error: 'Meeting not found' }, 404);
            }
            // Fetch participants
            const { data: participants, error: participantsError } = await db
                .from('meeting_participants')
                .select('*')
                .eq('meeting_id', meetingId)
                .order('participant_name');
            if (participantsError) {
                return c.json({ error: 'Failed to fetch participants' }, 500);
            }
            // Build CSV content
            const headers = ['Name', 'Email', 'Join Time', 'Leave Time', 'Duration (Min)', 'Status', 'Qualified', 'Signed At'];
            const rows = (participants || []).map(p => [
                p.participant_name || '',
                p.participant_email || '',
                p.join_time ? new Date(p.join_time).toISOString() : '',
                p.leave_time ? new Date(p.leave_time).toISOString() : '',
                p.duration_minutes || 0,
                p.attendance_status || '',
                p.is_qualified ? 'Yes' : 'No',
                p.signature_signed_at ? new Date(p.signature_signed_at).toISOString() : ''
            ]);
            const csvContent = [
                `Attendance Report for: ${meeting.title}`,
                `Organization: ${meeting.organizations?.name || 'AttendSync'}`,
                `Platform: ${meeting.platform} (${meeting.meeting_link || 'No Link'})`,
                `Date: ${meeting.start_time ? new Date(meeting.start_time).toLocaleDateString() : 'N/A'}`,
                '',
                headers.join(','),
                ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
            ].join('\n');
            c.header('Content-Type', 'text/csv');
            c.header('Content-Disposition', `attachment; filename="attendance-report-${meetingId}.csv"`);
            return c.body(csvContent);
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async generatePDFReport(c) {
        try {
            const meetingId = c.req.param('meetingId');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            const { data: meeting, error: meetingError } = await db
                .from('meetings')
                .select(`
          *,
          organizations:organization_id (
            name
          )
        `)
                .eq('id', meetingId)
                .single();
            if (meetingError || !meeting) {
                return c.json({ error: 'Meeting not found' }, 404);
            }
            const { data: participants, error: participantsError } = await db
                .from('meeting_participants')
                .select('*')
                .eq('meeting_id', meetingId)
                .order('participant_name');
            if (participantsError) {
                return c.json({ error: 'Failed to fetch participants' }, 500);
            }
            // Create a PDF Document using pdfkit (disable default font behavior and handle standard pages)
            const doc = new PDFDocument({ margin: 50 });
            // Buffer the PDF output
            const chunks = [];
            doc.on('data', (chunk) => chunks.push(chunk));
            // Premium PDF Design & Layout
            doc.fillColor('#4F46E5').fontSize(24).text(meeting.title, { underline: true });
            doc.moveDown(0.5);
            doc.fillColor('#374151').fontSize(12);
            doc.text(`Organization: ${meeting.organizations?.name || 'AttendSync'}`);
            doc.text(`Platform: ${meeting.platform} (${meeting.meeting_link || 'No Link'})`);
            doc.text(`Date & Time: ${meeting.start_time ? new Date(meeting.start_time).toLocaleString() : 'N/A'} to ${meeting.end_time ? new Date(meeting.end_time).toLocaleString() : 'N/A'}`);
            doc.text(`Duration: ${meeting.duration_minutes || 60} minutes`);
            doc.text(`Min Required Attendance: ${meeting.min_attendance_minutes || 0} minutes`);
            doc.moveDown(1.5);
            // Table Header Title
            doc.fillColor('#111827').fontSize(14).text('Participant Details');
            doc.moveDown(0.5);
            // Table Header Row
            const tableTop = doc.y;
            doc.fontSize(10).fillColor('#4F46E5');
            doc.text('Name', 50, tableTop, { width: 140 });
            doc.text('Email', 190, tableTop, { width: 170 });
            doc.text('Duration', 360, tableTop, { width: 60 });
            doc.text('Status', 420, tableTop, { width: 60 });
            doc.text('Signed', 480, tableTop, { width: 80 });
            doc.moveTo(50, tableTop + 15).lineTo(560, tableTop + 15).strokeColor('#E5E7EB').stroke();
            let currentY = tableTop + 25;
            doc.fillColor('#374151');
            for (const p of (participants || [])) {
                if (currentY > 700) {
                    doc.addPage();
                    currentY = 50;
                }
                doc.text(p.participant_name || 'Attendee', 50, currentY, { width: 140 });
                doc.text(p.participant_email || '—', 190, currentY, { width: 170 });
                doc.text(`${p.duration_minutes || 0} min`, 360, currentY, { width: 60 });
                doc.text(p.attendance_status || 'ABSENT', 420, currentY, { width: 60 });
                doc.text(p.signature_signed_at ? 'Yes' : 'No', 480, currentY, { width: 80 });
                // Draw the signature line or micro signature image if available
                if (p.signature_data && p.signature_data.startsWith('data:image')) {
                    try {
                        const base64Data = p.signature_data.replace(/^data:image\/\w+;base64,/, '');
                        const imgBuffer = Buffer.from(base64Data, 'base64');
                        doc.image(imgBuffer, 510, currentY - 5, { height: 15 });
                    }
                    catch (e) {
                        // Ignore if image parse fails
                    }
                }
                doc.moveTo(50, currentY + 18).lineTo(560, currentY + 18).strokeColor('#F3F4F6').stroke();
                currentY += 25;
            }
            doc.end();
            // Wait for stream completion
            const pdfBuffer = await new Promise((resolve, reject) => {
                doc.on('end', () => resolve(Buffer.concat(chunks)));
                doc.on('error', (err) => reject(err));
            });
            c.header('Content-Type', 'application/pdf');
            c.header('Content-Disposition', `attachment; filename="attendance-report-${meetingId}.pdf"`);
            return c.body(pdfBuffer);
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
}
