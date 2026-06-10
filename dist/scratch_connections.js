import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from './src/config/database.js';
async function test() {
    const { data, error } = await adminDb.from('user_platform_connections').select('*');
    if (error) {
        console.error('Error fetching platform connections:', error);
    }
    else {
        console.log('Platform connections in DB:', data);
    }
}
test();
