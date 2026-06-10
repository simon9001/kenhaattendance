import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb.rpc('get_table_columns', { table_name: 'user_platform_connections' });
    if (error) {
        // If RPC doesn't exist, query standard information_schema
        const { data: cols, error: err2 } = await adminDb
            .from('user_platform_connections')
            .insert({ id: '00000000-0000-0000-0000-000000000000' }) // deliberate error to see columns or trace
            .select();
        console.log('Error output to see columns:', err2?.message || cols);
    }
    else {
        console.log('Columns:', data);
    }
}
test();
