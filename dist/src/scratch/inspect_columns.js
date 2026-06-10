import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const tables = ['meetings', 'meeting_participants', 'signature_tokens', 'user_platform_connections', 'refresh_tokens', 'email_templates'];
    for (const table of tables) {
        const { data, error } = await adminDb
            .from(table)
            .select('*')
            .limit(1);
        if (error) {
            console.log(`Table '${table}' error/not exist:`, error.message);
        }
        else {
            console.log(`Table '${table}' exists. Columns:`, data.length > 0 ? Object.keys(data[0]) : '(empty table - trying insert/rollback to get columns)');
            // Let's try inserting an invalid object to trigger a PG error that lists the columns, 
            // or check schema definition in the database using Rest API or metadata
        }
    }
}
test();
