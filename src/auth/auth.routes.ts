// src/auth/auth.routes.ts
import { Hono } from 'hono';
import { AuthController } from './auth.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const authRouter = new Hono();
const authController = new AuthController();

// Public routes
authRouter.post('/login', authController.login.bind(authController));
authRouter.post('/register', authController.register.bind(authController));
authRouter.post('/refresh', authController.refresh.bind(authController));

// Public password reset & invitation workflows
authRouter.post('/forgot-password', authController.forgotPassword.bind(authController));
authRouter.post('/reset-password', authController.resetPassword.bind(authController));
authRouter.get('/verify-reset-token', authController.verifyResetToken.bind(authController));
authRouter.get('/verify-invite', authController.verifyInvite.bind(authController));
authRouter.post('/complete-invite', authController.completeInvite.bind(authController));

// SSO routes
authRouter.get('/google', authController.googleLogin.bind(authController));
authRouter.get('/google/callback', authController.googleCallback.bind(authController));
authRouter.get('/microsoft', authController.microsoftLogin.bind(authController));
authRouter.get('/microsoft/callback', authController.microsoftCallback.bind(authController));

// Protected routes
authRouter.post('/logout', authMiddleware, authController.logout.bind(authController));
authRouter.get('/profile', authMiddleware, authController.getProfile.bind(authController));
authRouter.post('/change-password', authMiddleware, authController.changePassword.bind(authController));

// Admin only route example
authRouter.get('/admin-only', authMiddleware, requireRole('ADMIN'), (c) => {
  return c.json({ message: 'This is admin only route' });
});

// HR and Admin route example
authRouter.get('/hr-admin', authMiddleware, requireRole('ADMIN', 'HR'), (c) => {
  return c.json({ message: 'This is for HR and Admin' });
});

export default authRouter;