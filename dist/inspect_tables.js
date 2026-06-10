import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from './src/config/database.js';
async function test() {
    const { data, error } = await adminDb.rpc('get_tables_info');
    if (error) {
        // If RPC doesn't exist, try querying using standard postgres tables if possible, 
        // or select from common tables
        console.error('RPC Error:', error);
        // Try querying information_schema via standard select if allowed, else let's try standard tables
        const tables = ['meetings', 'meeting', 'participants', 'participant', 'users', 'user', 'organisations', 'organizations'];
        for (const t of tables) {
            const { error: err } = await adminDb.from(t).select('*').limit(1);
            console.log(`Table '${t}' exists:`, !err, err ? `(${err.message})` : '');
        }
    }
    else {
        console.log('Tables:', data);
    }
}
test();
