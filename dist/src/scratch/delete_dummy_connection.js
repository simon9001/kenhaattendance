import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb
        .from('user_platform_connections')
        .delete()
        .eq('id', '00000000-0000-0000-0000-000000000000')
        .select();
    console.log('Delete result:', error || data);
}
test();
