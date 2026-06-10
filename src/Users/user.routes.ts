// src/routes/user.routes.ts
import { Hono } from 'hono';
import { UserController } from './user.controller.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const userRouter = new Hono();
const userController = new UserController();

// All user routes require authentication
userRouter.use('*', authMiddleware);

// Public user routes (for authenticated users)
userRouter.get('/me', userController.getCurrentUser.bind(userController));
userRouter.put('/me', userController.updateUser.bind(userController));
userRouter.post('/me/reset-password', userController.resetUserPassword.bind(userController));

// Admin only routes
userRouter.post('/', requireRole('ADMIN'), userController.createUser.bind(userController));
userRouter.get('/', requireRole('ADMIN', 'HR'), userController.getAllUsers.bind(userController));
userRouter.get('/by-role/:role', requireRole('ADMIN', 'HR'), userController.getUsersByRole.bind(userController));
userRouter.get('/organization/:organizationId', requireRole('ADMIN'), userController.getUsersByOrganization.bind(userController));
userRouter.get('/:id', requireRole('ADMIN', 'HR'), userController.getUserById.bind(userController));
userRouter.put('/:id', requireRole('ADMIN'), userController.updateUser.bind(userController));
userRouter.delete('/:id', requireRole('ADMIN'), userController.deleteUser.bind(userController));
userRouter.post('/:id/reset-password', requireRole('ADMIN'), userController.resetUserPassword.bind(userController));
userRouter.patch('/:id/status', requireRole('ADMIN'), userController.updateUserStatus.bind(userController));

export default userRouter;