import dotenv from 'dotenv';
dotenv.config();
async function testNetwork() {
    const urls = [
        { name: 'Supabase REST', url: `${process.env.SUPABASE_URL}/rest/v1/?apikey=${process.env.SUPABASE_ANON_KEY}` },
        { name: 'Microsoft Token Endpoint', url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token' },
        { name: 'Microsoft Graph', url: 'https://graph.microsoft.com/v1.0/me' }
    ];
    for (const item of urls) {
        const start = Date.now();
        try {
            const res = await fetch(item.url, {
                method: item.name === 'Microsoft Token Endpoint' ? 'POST' : 'GET',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            console.log(`✅ [${item.name}] Status: ${res.status}, Latency: ${Date.now() - start}ms`);
        }
        catch (err) {
            console.log(`❌ [${item.name}] Error: ${err.message}, Latency: ${Date.now() - start}ms`);
        }
    }
}
testNetwork();
