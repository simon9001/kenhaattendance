import { adminDb } from './src/config/database.js';
async function run() {
    const { data, error } = await adminDb
        .from('users')
        .update({ role: 'ADMIN' })
        .eq('id', '7480e8c1-1266-4668-8eff-f561dc991b7b');
    if (error) {
        console.error('Error updating user:', error);
    }
    else {
        console.log('Successfully updated the user role to ADMIN so they can create meetings.');
    }
    process.exit(0);
}
run();
