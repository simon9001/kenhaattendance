import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from './src/config/database.js';
async function test() {
    const tables = ['meetings', 'participants', 'users', 'organizations'];
    for (const table of tables) {
        const { data, error } = await adminDb
            .from('pg_attribute')
            .select('attname')
            .eq('attrelid', `public.${table}`); // using a query that is simpler:
        // Actually, a simpler way is to query the supabase pg API or information_schema:
        // But Hono client can query raw sql if we use an RPC, or we can use another trick:
        // Since we want to know columns, we can check any error message by inserting empty/invalid object
        // Or we can query using a standard select on a view or table.
        // Wait, let's query standard information_schema:
        const { data: cols, error: err } = await adminDb
            .from('pg_catalog.pg_tables')
            .select('*')
            .limit(1);
        // Oh, since we can't run raw SQL directly without RPC, let's check if there's any table definition
        // in the codebase! Let's grep for 'table' or 'from(' in the codebase.
    }
    // Let's do standard Supabase client call to get one record if any exists, but since they might be empty:
    // Let's see what is inside the backend types files!
}
async function getCols() {
    // We can query using the REST API to get the OpenAPI schema!
    // Supabase exposes OpenAPI schema on the root URL!
    const url = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    const res = await fetch(`${url}/rest/v1/?apikey=${anonKey}`);
    const schema = await res.json();
    console.log('Tables in schema:', Object.keys(schema.definitions || {}));
    for (const table of ['meetings', 'participants', 'users', 'organizations']) {
        console.log(`Columns for ${table}:`, Object.keys(schema.definitions?.[table]?.properties || {}));
    }
}
getCols();
