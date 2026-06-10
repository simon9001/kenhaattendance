// src/physical/physical.controller.ts
import type { Context } from 'hono';
import { PhysicalService } from './physical.service.js';

const physicalService = new PhysicalService();

export class PhysicalController {
  
  async generateQRToken(c: Context) {
    try {
      const meetingId = c.req.param('id');
      if (!meetingId) {
        return c.json({ error: 'Meeting ID is required' }, 400);
      }
      const qrToken = physicalService.generateQRToken(meetingId);
      return c.json({ qrToken });
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }
  
  async validateQR(c: Context) {
    try {
      const meetingId = c.req.param('meetingId');
      const qrToken = c.req.param('qrToken');
      const lat = Number(c.req.query('lat') || 0);
      const lng = Number(c.req.query('lng') || 0);
      
      if (!meetingId || !qrToken) {
        return c.json({ error: 'Meeting ID and QR Token are required' }, 400);
      }
      
      const result = await physicalService.validateQR(meetingId, qrToken, lat, lng);
      return c.json(result);
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }
  
  async submitPhysicalSignature(c: Context) {
    try {
      const meetingId = c.req.param('meetingId');
      const qrToken = c.req.param('qrToken');
      const body = await c.req.json();
      
      if (!meetingId || !qrToken || !body.signatureDataUrl) {
        return c.json({ error: 'Meeting ID, QR Token, and signatureDataUrl are required' }, 400);
      }
      
      const result = await physicalService.submitPhysicalSignature(
        meetingId,
        qrToken,
        body.signatureDataUrl,
        Number(body.attendeeLat || 0),
        Number(body.attendeeLng || 0),
        body.saveToLibrary,
        body.deviceFingerprint,
        body.staffId,
        body.guestName,
        body.guestDesignation,
        body.guestDepartment
      );
      
      return c.json(result);
    } catch (error: any) {
      return c.json({ error: error.message }, 400);
    }
  }
}
