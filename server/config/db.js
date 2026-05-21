import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../../database/smart_exam.db');

const mainDb = new Database(dbPath);

function runQuery(dbInstance, sql, params = []) {
  // mysql2 uses ? placeholders, matching SQLite's ? placeholders.
  // Sometimes params contain undefined values, which SQLite doesn't like, so convert to null.
  const cleanParams = params.map(p => p === undefined ? null : p);
  const isSelect = sql.trim().match(/^(select|show|pragma|desc|explain)/i);

  if (isSelect) {
    const rows = dbInstance.prepare(sql).all(...cleanParams);
    return [rows, []];
  } else {
    const info = dbInstance.prepare(sql).run(...cleanParams);
    const result = {
      insertId: Number(info.lastInsertRowid),
      affectedRows: info.changes
    };
    return [result, []];
  }
}

const pool = {
  async query(sql, params) {
    return runQuery(mainDb, sql, params);
  },

  async getConnection() {
    // Return a new SQLite connection for transactions to prevent interference
    const connDb = new Database(dbPath);
    return {
      async query(sql, params) {
        return runQuery(connDb, sql, params);
      },
      async beginTransaction() {
        connDb.prepare('BEGIN').run();
      },
      async commit() {
        connDb.prepare('COMMIT').run();
      },
      async rollback() {
        connDb.prepare('ROLLBACK').run();
      },
      release() {
        try {
          connDb.close();
        } catch (e) {
          // ignore
        }
      }
    };
  }
};

// Test connection on startup
(async () => {
  try {
    const connection = await pool.getConnection();
    console.log('SQLite Database connected successfully at:', dbPath);
    connection.release();
  } catch (error) {
    console.error('Database connection failed:', error.message);
  }
})();

export default pool;

