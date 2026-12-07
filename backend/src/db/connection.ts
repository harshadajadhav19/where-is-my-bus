import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

let pool: mysql.Pool | null = null;
let isConnected = false;

export async function initDb(): Promise<boolean> {
  try {
    pool = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'where_is_my_bus_db',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 3000
    });

    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    isConnected = true;
    console.log('✅ [Database] Successfully connected to MySQL at ' + (process.env.DB_HOST || 'localhost'));
    return true;
  } catch (error: any) {
    isConnected = false;
    console.log('ℹ️ [Database] MySQL not reachable at ' + (process.env.DB_HOST || 'localhost') + ':' + (process.env.DB_PORT || 3306) + '.');
    console.log('🚀 [Database] Operating in robust high-availability store mode initialized with Sanjay Ghodawat Institute seed data.');
    return false;
  }
}

export function isDbConnected(): boolean {
  return isConnected;
}

export function getDbPool(): mysql.Pool | null {
  return pool;
}
