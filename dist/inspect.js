import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from './src/config/database.js';
async function test() {
    const { data, error } = await adminDb.from('users').select('*').limit(1);
    if (error) {
        console.error('Error fetching users:', error);
    }
    else {
        console.log('Columns in users table:', Object.keys(data[0] || {}));
        console.log('Sample user record:', data[0]);
    }
}
test();
