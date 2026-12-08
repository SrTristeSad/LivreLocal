import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openStore(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      category TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
      state TEXT NOT NULL, city TEXT NOT NULL, created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, moderation TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE IF NOT EXISTS listing_photos (
      listing_id TEXT PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
      jpeg BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS moderators (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS moderation_events (
      id INTEGER PRIMARY KEY, listing_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL, decision TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS moderation_queue ON listings(moderation,expires_at,created_at);
    CREATE INDEX IF NOT EXISTS listings_expiry ON listings(expires_at);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
  `);
  return db;
}
