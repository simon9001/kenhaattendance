// src/config/database.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

class Database {
  private static instance: Database;
  private client: SupabaseClient;
  private connectionStatus: boolean = false;
  private lastChecked: Date | null = null;

  private adminClient: SupabaseClient;

  private constructor() {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_ANON_KEY;

    // Debug: Check if env variables are loaded (remove in production)
    console.log('🔍 Checking environment variables:');
    console.log('SUPABASE_URL exists:', !!supabaseUrl);
    console.log('SUPABASE_ANON_KEY exists:', !!supabaseKey);

    if (!supabaseUrl || !supabaseKey) {
      console.error('❌ Missing environment variables:');
      if (!supabaseUrl) console.error('   - SUPABASE_URL is not set');
      if (!supabaseKey) console.error('   - SUPABASE_ANON_KEY is not set');
      console.error('📝 Please create a .env file with these variables');
      throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set');
    }

    this.client = createClient(supabaseUrl, supabaseKey);

    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supabaseServiceKey) {
      this.adminClient = createClient(supabaseUrl, supabaseServiceKey);
      console.log('🛡️ Supabase admin client initialized successfully');
    } else {
      console.warn('⚠️ SUPABASE_SERVICE_ROLE_KEY is not set. Admin operations might fail due to RLS.');
      this.adminClient = this.client;
    }

    console.log('📦 Supabase client initialized successfully');
  }

  public static getInstance(): Database {
    if (!Database.instance) {
      Database.instance = new Database();
    }
    return Database.instance;
  }

  public getClient(): SupabaseClient {
    return this.client;
  }

  public getAdminClient(): SupabaseClient {
    return this.adminClient;
  }

  public async checkConnection(): Promise<{ connected: boolean; message: string; latency?: number }> {
    const startTime = Date.now();
    
    try {
      // Try to query a simple table - adjust table name as needed
      const { error } = await this.client
        .from('users')
        .select('count')
        .limit(1);

      const latency = Date.now() - startTime;
      
      if (error) {
        this.connectionStatus = false;
        return { 
          connected: false, 
          message: `Connection failed: ${error.message}`,
          latency 
        };
      }

      this.connectionStatus = true;
      this.lastChecked = new Date();
      
      return { 
        connected: true, 
        message: 'Connected to Supabase successfully',
        latency 
      };
    } catch (error: any) {
      this.connectionStatus = false;
      return { 
        connected: false, 
        message: `Connection error: ${error.message}` 
      };
    }
  }

  public getConnectionStatus(): boolean {
    return this.connectionStatus;
  }

  public getLastChecked(): Date | null {
    return this.lastChecked;
  }
}

export const db = Database.getInstance().getClient();
export const adminDb = Database.getInstance().getAdminClient();
export const dbMonitor = Database.getInstance();