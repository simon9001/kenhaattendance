import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb
        .from('users')
        .select('*')
        .limit(1);
    if (data && data.length > 0) {
        console.log('User columns:', Object.keys(data[0]));
    }
    else {
        console.log('No user records found to inspect.');
    }
    const { data: mtg } = await adminDb
        .from('meetings')
        .select('*')
        .limit(1);
    if (mtg && mtg.length > 0) {
        console.log('Meeting columns:', Object.keys(mtg[0]));
    }
    else {
        console.log('No meeting records found to inspect.');
    }
    const { data: part } = await adminDb
        .from('meeting_participants')
        .select('*')
        .limit(1);
    if (part && part.length > 0) {
        console.log('Participant columns:', Object.keys(part[0]));
    }
    else {
        console.log('No participant records found to inspect.');
    }
}
test();
