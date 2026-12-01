import postgres from 'postgres';

// Supabase transaction pooler: prepared statements must be off.
export const sql = postgres(process.env.DATABASE_URL, { prepare: false, ssl: 'require', max: 3, idle_timeout: 20 });
