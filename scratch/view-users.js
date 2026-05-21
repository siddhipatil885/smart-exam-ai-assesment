import Database from 'better-sqlite3';
const db = new Database('database/smart_exam.db');
const users = db.prepare('SELECT id, name, email, role FROM users').all();
console.log('Users in database:', users);
db.close();
