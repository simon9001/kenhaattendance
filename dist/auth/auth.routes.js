// src/routes/auth.routes.ts
import { Hono } from 'hono';
import { AuthController } from './auth.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
const authRouter = new Hono();
const authController = new AuthController();
// Public routes
authRouter.post('/login', authController.login.bind(authController));
authRouter.post('/register', authController.register.bind(authController));
authRouter.post('/refresh', authController.refresh.bind(authController));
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
