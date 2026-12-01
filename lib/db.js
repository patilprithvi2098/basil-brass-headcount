import postgres from 'postgres';

// Supabase transaction pooler: prepared statements must be off.
export const sql = postgres(process.env.DATABASE_URL, { prepare: false, ssl: 'require', max: 10, idle_timeout: 20, connect_timeout: 10, max_lifetime: 120 });
