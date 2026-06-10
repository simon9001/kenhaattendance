import { MeetingService } from './meeting.service.js';
import { PlatformService } from './platform.service.js';
const meetingService = new MeetingService();
const platformService = new PlatformService();
export class MeetingController {
    // Platform connection
    async connectPlatform(c) {
        try {
            const currentUser = c.get('user');
            const { platform, auth_code, redirect_uri } = await c.req.json();
            if (!platform || !auth_code) {
                return c.json({ error: 'Platform and auth code are required' }, 400);
            }
            const connection = await platformService.connectPlatform(currentUser.id, platform, auth_code, redirect_uri);
            return c.json({
                message: `${platform} connected successfully`,
                connection: {
                    platform: connection.platform,
                    email: connection.platform_user_email,
                    name: connection.platform_user_name
                }
            });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getConnections(c) {
        try {
            const currentUser = c.get('user');
            const platforms = ['GOOGLE_MEET', 'ZOOM', 'TEAMS'];
            const connections = await Promise.all(platforms.map(async (platform) => {
                const connection = await platformService.getPlatformConnection(currentUser.id, platform);
                return connection ? {
                    platform: connection.platform,
                    email: connection.platform_user_email,
                    name: connection.platform_user_name,
                    is_active: connection.is_active
                } : null;
            }));
            return c.json({ connections: connections.filter(c => c !== null) });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    // Meeting management
    async createMeeting(c) {
        try {
            const currentUser = c.get('user');
            const meetingData = await c.req.json();
            if (!meetingData.title || !meetingData.platform) {
                return c.json({ error: 'Title and platform are required' }, 400);
            }
            if (meetingData.platform !== 'GOOGLE_MEET' && !meetingData.meeting_link) {
                return c.json({ error: 'Meeting link is required for this platform' }, 400);
            }
            const meeting = await meetingService.createMeeting(currentUser.id, currentUser.organization_id, meetingData);
            return c.json({ message: 'Meeting created successfully', meeting }, 201);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getAllMeetings(c) {
        try {
            const currentUser = c.get('user');
            const queryParams = c.req.query();
            const filters = {
                status: queryParams.status,
                platform: queryParams.platform,
                start_date: queryParams.start_date,
                end_date: queryParams.end_date
            };
            const result = await meetingService.getAllMeetings(currentUser.id, currentUser.organization_id, filters);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    async getMeetingById(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            const meeting = await meetingService.getMeetingById(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ meeting });
        }
        catch (error) {
            return c.json({ error: error.message }, 404);
        }
    }
    async updateMeeting(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            const updateData = await c.req.json();
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            const meeting = await meetingService.updateMeeting(meetingId, currentUser.id, currentUser.organization_id, updateData);
            return c.json({ message: 'Meeting updated successfully', meeting });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async deleteMeeting(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            await meetingService.deleteMeeting(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ message: 'Meeting deleted successfully' });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    // Attendance sync
    async syncAttendance(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            const result = await meetingService.syncAttendance(meetingId, currentUser.id, currentUser.organization_id);
            return c.json({ message: 'Attendance synced successfully', result });
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
    async getMeetingParticipants(c) {
        try {
            const meetingId = c.req.param('id');
            const currentUser = c.get('user');
            if (!meetingId) {
                return c.json({ error: 'Meeting ID is required' }, 400);
            }
            const participants = await meetingService.getMeetingParticipants(meetingId, currentUser.organization_id);
            return c.json({ participants });
        }
        catch (error) {
            return c.json({ error: error.message }, 500);
        }
    }
    // Signature handling
    async getSignatureForm(c) {
        try {
            const token = c.req.param('token');
            if (!token) {
                return c.json({ error: 'Signature token is required' }, 400);
            }
            const tokenInfo = await meetingService.getSignatureTokenInfo(token);
            // Return HTML form instead of JSON for direct browser access
            const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>Meeting Attendance Signature</title>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <style>
                * { margin: 0; padding: 0; box-sizing: border-box; }
                body {
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                    min-height: 100vh;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    padding: 20px;
                }
                .container {
                    background: white;
                    border-radius: 20px;
                    box-shadow: 0 20px 60px rgba(0,0,0,0.3);
                    padding: 40px;
                    max-width: 600px;
                    width: 100%;
                }
                h1 { color: #333; margin-bottom: 10px; }
                .meeting-info {
                    background: #f5f5f5;
                    padding: 20px;
                    border-radius: 10px;
                    margin: 20px 0;
                }
                .signature-pad {
                    border: 2px solid #ddd;
                    border-radius: 10px;
                    margin: 20px 0;
                    cursor: crosshair;
                }
                canvas {
                    width: 100%;
                    height: 200px;
                    border-radius: 8px;
                }
                button {
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                    color: white;
                    border: none;
                    padding: 12px 30px;
                    border-radius: 25px;
                    font-size: 16px;
                    cursor: pointer;
                    margin: 10px 5px;
                    transition: transform 0.2s;
                }
                button:hover { transform: scale(1.05); }
                button:active { transform: scale(0.95); }
                .btn-clear { background: #dc3545; }
                .btn-submit { background: #28a745; }
                .status {
                    margin-top: 20px;
                    padding: 10px;
                    border-radius: 5px;
                    display: none;
                }
                .status.success { background: #d4edda; color: #155724; display: block; }
                .status.error { background: #f8d7da; color: #721c24; display: block; }
                .participant-info {
                    background: #e8f4f8;
                    padding: 15px;
                    border-radius: 10px;
                    margin: 15px 0;
                }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>📝 Meeting Attendance Signature</h1>
                <p>Please sign to confirm your attendance</p>
                
                <div class="meeting-info">
                    <strong>Meeting:</strong> ${tokenInfo.meeting_participant.meeting.title}<br>
                    <strong>Participant:</strong> ${tokenInfo.meeting_participant.participant_name || tokenInfo.meeting_participant.participant_email}
                </div>
                
                <div class="participant-info">
                    <strong>⏱️ Duration:</strong> ${tokenInfo.meeting_participant.duration_minutes} minutes<br>
                    <strong>✅ Status:</strong> Qualified for signature
                </div>
                
                <div class="signature-pad">
                    <canvas id="signatureCanvas" width="500" height="200"></canvas>
                </div>
                
                <div style="text-align: center;">
                    <button class="btn-clear" onclick="clearSignature()">🗑️ Clear Signature</button>
                    <button class="btn-submit" onclick="submitSignature()">✍️ Submit Signature</button>
                </div>
                
                <div id="status" class="status"></div>
                
                <p style="margin-top: 20px; font-size: 12px; color: #666; text-align: center;">
                    ⚠️ This link can only be used once and will expire in ${Math.ceil((new Date(tokenInfo.expires_at).getTime() - new Date().getTime()) / 60000)} minutes
                </p>
            </div>
            
            <script>
                let canvas = document.getElementById('signatureCanvas');
                let ctx = canvas.getContext('2d');
                let drawing = false;
                
                // Set canvas size
                canvas.width = 500;
                canvas.height = 200;
                ctx.strokeStyle = '#333';
                ctx.lineWidth = 2;
                
                // Drawing functions
                function startDrawing(e) {
                    drawing = true;
                    const pos = getMousePos(canvas, e);
                    ctx.beginPath();
                    ctx.moveTo(pos.x, pos.y);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                }
                
                function draw(e) {
                    if (!drawing) return;
                    const pos = getMousePos(canvas, e);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(pos.x, pos.y);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                }
                
                function stopDrawing() {
                    drawing = false;
                    ctx.beginPath();
                }
                
                function getMousePos(canvas, evt) {
                    const rect = canvas.getBoundingClientRect();
                    const scaleX = canvas.width / rect.width;
                    const scaleY = canvas.height / rect.height;
                    return {
                        x: (evt.clientX - rect.left) * scaleX,
                        y: (evt.clientY - rect.top) * scaleY
                    };
                }
                
                // Touch events for mobile
                function getTouchPos(canvas, evt) {
                    const rect = canvas.getBoundingClientRect();
                    const scaleX = canvas.width / rect.width;
                    const scaleY = canvas.height / rect.height;
                    return {
                        x: (evt.touches[0].clientX - rect.left) * scaleX,
                        y: (evt.touches[0].clientY - rect.top) * scaleY
                    };
                }
                
                function startTouchDrawing(e) {
                    e.preventDefault();
                    drawing = true;
                    const pos = getTouchPos(canvas, e);
                    ctx.beginPath();
                    ctx.moveTo(pos.x, pos.y);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                }
                
                function touchDraw(e) {
                    e.preventDefault();
                    if (!drawing) return;
                    const pos = getTouchPos(canvas, e);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(pos.x, pos.y);
                    ctx.lineTo(pos.x, pos.y);
                    ctx.stroke();
                }
                
                canvas.addEventListener('mousedown', startDrawing);
                canvas.addEventListener('mousemove', draw);
                canvas.addEventListener('mouseup', stopDrawing);
                canvas.addEventListener('mouseleave', stopDrawing);
                canvas.addEventListener('touchstart', startTouchDrawing);
                canvas.addEventListener('touchmove', touchDraw);
                canvas.addEventListener('touchend', stopDrawing);
                
                function clearSignature() {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.fillStyle = 'white';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.strokeStyle = '#333';
                    ctx.lineWidth = 2;
                }
                clearSignature();
                
                async function submitSignature() {
                    const canvas = document.getElementById('signatureCanvas');
                    const signatureData = canvas.toDataURL();
                    const statusDiv = document.getElementById('status');
                    
                    statusDiv.className = 'status';
                    statusDiv.innerHTML = 'Submitting signature...';
                    statusDiv.style.display = 'block';
                    
                    try {
                        const response = await fetch('/api/meetings/signature/submit', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify({
                                token: '${token}',
                                signature_data: signatureData,
                                signature_type: 'DRAWN'
                            })
                        });
                        
                        const result = await response.json();
                        
                        if (response.ok) {
                            statusDiv.className = 'status success';
                            statusDiv.innerHTML = '✅ Signature submitted successfully! You can now close this window.';
                            document.querySelector('button').disabled = true;
                        } else {
                            statusDiv.className = 'status error';
                            statusDiv.innerHTML = '❌ ' + (result.error || 'Failed to submit signature');
                        }
                    } catch (error) {
                        statusDiv.className = 'status error';
                        statusDiv.innerHTML = '❌ Network error. Please try again.';
                    }
                }
            </script>
        </body>
        </html>
      `;
            return c.html(html);
        }
        catch (error) {
            const errorHtml = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>Signature Error</title>
            <style>
                body {
                    font-family: Arial, sans-serif;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    height: 100vh;
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                }
                .error-container {
                    background: white;
                    padding: 40px;
                    border-radius: 20px;
                    text-align: center;
                    max-width: 500px;
                }
                h1 { color: #dc3545; }
                button {
                    background: #667eea;
                    color: white;
                    border: none;
                    padding: 10px 20px;
                    border-radius: 5px;
                    cursor: pointer;
                    margin-top: 20px;
                }
            </style>
        </head>
        <body>
            <div class="error-container">
                <h1>❌ Invalid or Expired Link</h1>
                <p>${error.message}</p>
                <p>The signature link may have expired or already been used.</p>
                <button onclick="window.close()">Close Window</button>
            </div>
        </body>
        </html>
      `;
            return c.html(errorHtml, 400);
        }
    }
    async submitSignature(c) {
        try {
            const { token, signature_data, signature_type } = await c.req.json();
            const ipAddress = c.req.header('x-forwarded-for') || c.req.header('cf-connecting-ip') || 'unknown';
            if (!token || !signature_data) {
                return c.json({ error: 'Token and signature data are required' }, 400);
            }
            const result = await meetingService.submitSignature(token, signature_data, signature_type || 'DRAWN', ipAddress);
            return c.json(result);
        }
        catch (error) {
            return c.json({ error: error.message }, 400);
        }
    }
}
