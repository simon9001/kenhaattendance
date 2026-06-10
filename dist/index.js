// src/index.ts
import dotenv from 'dotenv';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import authRouter from './auth/auth.routes.js';
import { db, dbMonitor } from './config/database.js';
import userRouter from './Users/user.routes.js';
import meetingRouter from './meetings/meeting.routes.js';
import organisationRouter from './organisation/organisation.routes.js';
// Load environment variables at the very beginning
dotenv.config();
// Verify required environment variables
const requiredEnvVars = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'JWT_SECRET'];
const missingEnvVars = requiredEnvVars.filter(varName => !process.env[varName]);
if (missingEnvVars.length > 0) {
    console.error('\n❌ Missing required environment variables:');
    missingEnvVars.forEach(varName => console.error(`   - ${varName}`));
    console.error('\n📝 Please create a .env file with these variables');
    console.error('📋 Example .env file:');
    console.error(`
SUPABASE_URL=your_supabase_project_url_here
SUPABASE_ANON_KEY=your_supabase_anon_key_here
JWT_SECRET=your-secret-key-here
JWT_REFRESH_SECRET=your-refresh-secret-here
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
PORT=3000
NODE_ENV=development
`);
    process.exit(1);
}
const app = new Hono();
// Middleware
app.use('*', logger());
app.use('*', cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    exposeHeaders: ['Content-Length'],
    maxAge: 600,
}));
// Root endpoint
app.get('/', async (c) => {
    const connectionStatus = await dbMonitor.checkConnection();
    return c.json({
        status: 'Server is running',
        version: '1.0.0',
        supabase: {
            connected: connectionStatus.connected,
            message: connectionStatus.message,
            latency: connectionStatus.latency ? `${connectionStatus.latency}ms` : undefined,
            lastChecked: dbMonitor.getLastChecked()?.toISOString()
        },
        endpoints: {
            auth: '/api/auth',
            health: '/health',
            supabaseStatus: '/supabase-status'
        },
        timestamp: new Date().toISOString()
    });
});
// Health check endpoint
app.get('/health', (c) => {
    return c.json({
        status: 'healthy',
        uptime: process.uptime(),
        memoryUsage: process.memoryUsage(),
        supabaseConnected: dbMonitor.getConnectionStatus(),
        timestamp: new Date().toISOString()
    });
});
// Detailed Supabase status endpoint
app.get('/supabase-status', async (c) => {
    const connectionStatus = await dbMonitor.checkConnection();
    if (connectionStatus.connected) {
        return c.json({
            status: 'connected',
            message: connectionStatus.message,
            details: {
                connected: true,
                latency: `${connectionStatus.latency}ms`,
                lastChecked: dbMonitor.getLastChecked()?.toISOString(),
                timestamp: new Date().toISOString(),
                environment: process.env.NODE_ENV || 'development'
            }
        });
    }
    else {
        return c.json({
            status: 'disconnected',
            message: connectionStatus.message,
            details: {
                connected: false,
                timestamp: new Date().toISOString(),
                environment: process.env.NODE_ENV || 'development',
                suggestion: 'Check your SUPABASE_URL and SUPABASE_ANON_KEY environment variables'
            }
        }, 503);
    }
});
// Auth routes
app.route('/api/auth', authRouter);
app.route('/api/users', userRouter);
app.route('/api/meetings', meetingRouter);
app.route('/api/organisations', organisationRouter);
// Start server
async function startServer() {
    console.log('\n' + '='.repeat(50));
    console.log('🚀 Starting Attendance System Server');
    console.log('='.repeat(50) + '\n');
    // Test Supabase connection
    console.log('📡 Testing Supabase connection...');
    const connectionStatus = await dbMonitor.checkConnection();
    if (connectionStatus.connected) {
        console.log('✅ ' + connectionStatus.message);
        console.log(`📊 Connection latency: ${connectionStatus.latency}ms\n`);
    }
    else {
        console.log('❌ ' + connectionStatus.message);
        console.log('⚠️  Server will start but database features may not work\n');
    }
    const port = parseInt(process.env.PORT || '3000');
    serve({
        fetch: app.fetch,
        port: port
    }, (info) => {
        console.log('='.repeat(50));
        console.log(`🌐 Server is running on http://localhost:${info.port}`);
        console.log(`📊 Health check: http://localhost:${info.port}/health`);
        console.log(`🔌 Supabase status: http://localhost:${info.port}/supabase-status`);
        console.log(`🔐 Auth endpoints: http://localhost:${info.port}/api/auth`);
        console.log('='.repeat(50) + '\n');
    });
}
// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('\n📴 Received SIGTERM, shutting down gracefully...');
    process.exit(0);
});
process.on('SIGINT', () => {
    console.log('\n📴 Received SIGINT, shutting down gracefully...');
    process.exit(0);
});
startServer().catch((error) => {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
});
