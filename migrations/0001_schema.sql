CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified_at TEXT,
  password_hash TEXT,
  github_id TEXT UNIQUE,
  github_login TEXT,
  updates_opt_in INTEGER,
  cio_synced_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL
);

CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE auth_links (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, purpose TEXT NOT NULL, expires INTEGER NOT NULL,
  pending_password TEXT, UNIQUE(user_id, purpose)
);

CREATE TABLE sent_emails (
  to_email TEXT NOT NULL, category TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(to_email, category)
);

CREATE TABLE auth_limits (
  key TEXT PRIMARY KEY, until INTEGER NOT NULL, attempts INTEGER NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  revision INTEGER NOT NULL,
  components INTEGER NOT NULL,
  connections INTEGER NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  stars INTEGER NOT NULL DEFAULT 0 CHECK (stars >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX projects_owner ON projects(owner_id, updated_at);

CREATE TABLE agent_connects (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL UNIQUE,
  project_id TEXT,
  client TEXT,
  user_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  token TEXT,
  created_at INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  approved_at INTEGER
);
CREATE INDEX agent_connects_project ON agent_connects(user_id, project_id, approved_at);

CREATE INDEX projects_public_rank ON projects(stars DESC, id DESC) WHERE is_public = 1;

CREATE TABLE project_stars (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
) WITHOUT ROWID;

CREATE TRIGGER project_star_added AFTER INSERT ON project_stars BEGIN
  UPDATE projects SET stars = stars + 1 WHERE id = NEW.project_id;
END;

CREATE TRIGGER project_star_removed AFTER DELETE ON project_stars BEGIN
  UPDATE projects SET stars = stars - 1 WHERE id = OLD.project_id;
END;

-- The read-only Boot.dev exhibit is bundled with the app. Only its public listing lives here.
INSERT INTO projects (id, owner_id, name, description, revision, components, connections, created_at, updated_at, is_public)
VALUES ('bootdev', 'site', 'Boot.dev', 'Follow a coding lesson from the browser to saved progress.', 1, 9, 6,
    strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), 1);
