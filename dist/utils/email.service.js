import nodemailer from 'nodemailer';
export class EmailService {
    transporter;
    constructor() {
        this.transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
            port: parseInt(process.env.SMTP_PORT || '587'),
            secure: false, // true for 465, false for other ports
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }
    async sendSignatureEmail(participantEmail, participantName, meetingTitle, duration, signatureUrl, expiryMinutes) {
        const htmlTemplate = `
      <!DOCTYPE html>
      <html>
      <head>
          <style>
              body {
                  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                  background-color: #f4f7f6;
                  color: #333;
                  padding: 20px;
              }
              .container {
                  background-color: #ffffff;
                  border-radius: 8px;
                  padding: 30px;
                  max-width: 600px;
                  margin: 0 auto;
                  box-shadow: 0 4px 6px rgba(0,0,0,0.1);
              }
              .header {
                  text-align: center;
                  padding-bottom: 20px;
                  border-bottom: 1px solid #eee;
              }
              h2 {
                  color: #764ba2;
              }
              .content {
                  padding: 20px 0;
                  line-height: 1.6;
              }
              .button-container {
                  text-align: center;
                  margin: 30px 0;
              }
              .btn {
                  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                  color: white !important;
                  padding: 12px 30px;
                  text-decoration: none;
                  border-radius: 25px;
                  font-weight: bold;
                  display: inline-block;
              }
              .footer {
                  text-align: center;
                  font-size: 12px;
                  color: #999;
                  margin-top: 20px;
                  border-top: 1px solid #eee;
                  padding-top: 20px;
              }
              .highlight {
                  background-color: #e8f4f8;
                  padding: 10px;
                  border-radius: 5px;
                  margin: 15px 0;
              }
          </style>
      </head>
      <body>
          <div class="container">
              <div class="header">
                  <h2>Meeting Attendance Confirmation</h2>
              </div>
              <div class="content">
                  <p>Hello ${participantName || 'Participant'},</p>
                  <p>Thank you for attending <strong>${meetingTitle}</strong>.</p>
                  
                  <div class="highlight">
                      <p><strong>Attendance Summary:</strong></p>
                      <p>Duration: ${duration} minutes</p>
                      <p>Status: Qualified</p>
                  </div>
                  
                  <p>To finalize your attendance record, please sign the confirmation form by clicking the button below:</p>
                  
                  <div class="button-container">
                      <a href="${signatureUrl}" class="btn">Sign Attendance Form</a>
                  </div>
                  
                  <p><em>Note: This link will expire in ${expiryMinutes} minutes.</em></p>
              </div>
              <div class="footer">
                  <p>This is an automated message. Please do not reply to this email.</p>
              </div>
          </div>
      </body>
      </html>
    `;
        const mailOptions = {
            from: process.env.SMTP_FROM || '"Attendance System" <no-reply@attendancesystem.com>',
            to: participantEmail,
            subject: `Action Required: Confirm Attendance for ${meetingTitle}`,
            html: htmlTemplate,
        };
        try {
            const info = await this.transporter.sendMail(mailOptions);
            console.log('Message sent: %s', info.messageId);
            return info;
        }
        catch (error) {
            console.error('Error sending signature email:', error);
            throw error;
        }
    }
}
