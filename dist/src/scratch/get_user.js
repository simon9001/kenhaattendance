import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb
        .from('users')
        .select('email, role, full_name')
        .limit(5);
    console.log('Users in DB:', data);
    if (error)
        console.error(error);
}
test();
