// Development retention only. A production retention and evidence-hold policy is required.
export function sweepExpired(db, now=Date.now()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM session_key_challenges WHERE expires_at<=?').run(now);
    const sessions=db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now).changes;
    const listings=db.prepare('DELETE FROM listings WHERE expires_at<=?').run(now).changes;
    const community=db.prepare('DELETE FROM community_entries WHERE expires_at<=?').run(now).changes;
    const conversations=db.prepare('DELETE FROM conversations WHERE expires_at<=?').run(now).changes;
    db.exec('COMMIT');
    return {sessions,listings,community,conversations};
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
