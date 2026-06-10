import dotenv from 'dotenv';
dotenv.config();
import { adminDb } from '../config/database.js';
async function test() {
    const { data, error } = await adminDb
        .from('meeting_attendance_logs')
        .select('*')
        .limit(1);
    if (error) {
        console.log("meeting_attendance_logs error/not exist:", error.message);
    }
    else {
        console.log("meeting_attendance_logs exists!", data);
    }
}
test();
