    CREATE TABLE IF NOT EXISTS installation (id BIGINT PRIMARY KEY CHECK(id=1), completed_at BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_names (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS session_devices (
      token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
      id TEXT UNIQUE NOT NULL, label TEXT NOT NULL,
      created_at BIGINT, last_seen BIGINT
    );
    CREATE TABLE IF NOT EXISTS session_keys (
      session_id TEXT PRIMARY KEY REFERENCES session_devices(id) ON DELETE CASCADE,
      signing_key TEXT NOT NULL, agreement_key TEXT NOT NULL,
      fingerprint TEXT NOT NULL, created_at BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS session_key_challenges (
      session_id TEXT PRIMARY KEY REFERENCES session_devices(id) ON DELETE CASCADE,
      nonce TEXT NOT NULL, expires_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id,expires_at);
    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      category TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
      state TEXT NOT NULL, city TEXT NOT NULL, created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL, moderation TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE IF NOT EXISTS listing_photos (
      listing_id TEXT PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
      jpeg BYTEA NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      target_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at BIGINT NOT NULL, UNIQUE(owner_id,target_id), CHECK(owner_id<>target_id)
    );
    CREATE INDEX IF NOT EXISTS blocks_target ON blocks(target_id,owner_id);
    CREATE TABLE IF NOT EXISTS listing_reports (
      id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, reporter_id TEXT NOT NULL,
      target_id TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL,
      snapshot TEXT NOT NULL, created_at BIGINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', reviewer_id TEXT, reviewed_at BIGINT,
      UNIQUE(listing_id,reporter_id)
    );
    CREATE INDEX IF NOT EXISTS report_queue ON listing_reports(status,created_at);
    CREATE TABLE IF NOT EXISTS report_photos (
      report_id TEXT PRIMARY KEY REFERENCES listing_reports(id) ON DELETE CASCADE,
      jpeg BYTEA NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_entries (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES community_entries(id) ON DELETE CASCADE,
      nickname TEXT NOT NULL, content TEXT NOT NULL, created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL, moderation TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE INDEX IF NOT EXISTS community_parent ON community_entries(parent_id,moderation,expires_at);
    CREATE INDEX IF NOT EXISTS community_author ON community_entries(account_id,created_at);
    CREATE TABLE IF NOT EXISTS community_likes (
      post_id TEXT NOT NULL REFERENCES community_entries(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY(post_id,account_id)
    );
    CREATE TABLE IF NOT EXISTS community_reports (
      id TEXT PRIMARY KEY, entry_id TEXT NOT NULL, reporter_id TEXT NOT NULL,
      target_id TEXT NOT NULL, reason TEXT NOT NULL, snapshot TEXT NOT NULL,
      created_at BIGINT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      reviewer_id TEXT, reviewed_at BIGINT, UNIQUE(entry_id,reporter_id)
    );
    CREATE INDEX IF NOT EXISTS community_report_queue ON community_reports(status,created_at);
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      listing_id TEXT NOT NULL, listing_title TEXT NOT NULL,
      sender_label TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','accepted','declined','closed')),
      created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL,
      CHECK(sender_id<>recipient_id)
    );
    CREATE TABLE IF NOT EXISTS sealed_consents (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL REFERENCES session_devices(id) ON DELETE CASCADE,
      peer_id TEXT NOT NULL REFERENCES session_devices(id) ON DELETE CASCADE,
      PRIMARY KEY(conversation_id,session_id)
    );
    CREATE TABLE IF NOT EXISTS sealed_message_ids (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_session TEXT NOT NULL, message_id TEXT NOT NULL,
      PRIMARY KEY(conversation_id,sender_session,message_id)
    );
    CREATE INDEX IF NOT EXISTS conversation_sender ON conversations(sender_id,created_at);
    CREATE INDEX IF NOT EXISTS conversation_recipient ON conversations(recipient_id,status,expires_at);
    CREATE INDEX IF NOT EXISTS conversation_expiry ON conversations(expires_at);
    
    CREATE TABLE IF NOT EXISTS private_reports (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, message_id TEXT NOT NULL,
      reporter_id TEXT NOT NULL, target_id TEXT NOT NULL, reason TEXT NOT NULL,
      detail TEXT NOT NULL, kind TEXT NOT NULL, evidence TEXT,
      created_at BIGINT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      reviewer_id TEXT, reviewed_at BIGINT,
      UNIQUE(conversation_id,message_id,reporter_id)
    );
    CREATE INDEX IF NOT EXISTS private_report_queue ON private_reports(status,created_at);
    CREATE INDEX IF NOT EXISTS private_report_author ON private_reports(reporter_id,created_at);
    CREATE TABLE IF NOT EXISTS moderators (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS moderation_events (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, listing_id TEXT NOT NULL,
      moderator_id TEXT NOT NULL, decision TEXT NOT NULL, created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS moderation_queue ON listings(moderation,expires_at,created_at);
    CREATE INDEX IF NOT EXISTS listings_expiry ON listings(expires_at);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

CREATE OR REPLACE FUNCTION livrelocal.close_conversations_after_block() RETURNS trigger LANGUAGE plpgsql SET search_path = livrelocal, pg_catalog AS $$
BEGIN
 UPDATE conversations SET status='closed' WHERE status IN ('pending','accepted') AND ((sender_id=NEW.owner_id AND recipient_id=NEW.target_id) OR (recipient_id=NEW.owner_id AND sender_id=NEW.target_id));
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS close_conversations_after_block ON blocks;
CREATE TRIGGER close_conversations_after_block AFTER INSERT ON blocks FOR EACH ROW EXECUTE FUNCTION livrelocal.close_conversations_after_block();

-- Versioned declaration for new listing photos. Existing photos remain NULL
-- (no retroactive claim of acceptance).
ALTER TABLE listing_photos ADD COLUMN IF NOT EXISTS policy_version TEXT;
ALTER TABLE listing_photos ADD COLUMN IF NOT EXISTS policy_accepted_at BIGINT;
CREATE TABLE IF NOT EXISTS image_notices (
 id TEXT PRIMARY KEY, email TEXT NOT NULL, reference TEXT NOT NULL,
 listing_id TEXT, target_id TEXT, reason TEXT NOT NULL,
 claimant_role TEXT NOT NULL, detail TEXT NOT NULL, created_at BIGINT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','removed','dismissed','reviewed')),
 reviewer_id TEXT, reviewed_at BIGINT
);
CREATE INDEX IF NOT EXISTS image_notices_queue ON image_notices(status,created_at);
CREATE INDEX IF NOT EXISTS image_notices_email ON image_notices(email,created_at);
