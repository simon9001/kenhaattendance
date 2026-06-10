import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb
        .from('user_platform_connections')
        .select('*');
    console.log('Active Connections:', data);
    if (error)
        console.error(error);
}
test();
