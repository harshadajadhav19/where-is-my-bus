import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

async function runSeed() {
  console.log('🚀 Connecting to MySQL to run Schema and Seed migration...');
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true
  });

  try {
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
    console.log('📄 Executing schema.sql...');
    await connection.query(schemaSql);
    console.log('✅ Schema created successfully.');

    const seedSql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf-8');
    console.log('🌱 Executing seed.sql...');
    await connection.query(seedSql);
    console.log('✅ Seed data inserted successfully for Sanjay Ghodawat Institute!');
  } catch (error) {
    console.error('❌ Error executing database migration:', error);
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  runSeed();
}
