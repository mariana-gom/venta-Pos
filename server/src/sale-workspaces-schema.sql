CREATE TABLE IF NOT EXISTS sale_workspaces (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), route_id TEXT NOT NULL REFERENCES routes(id),
 opening_id TEXT NOT NULL REFERENCES route_openings(id), device_id TEXT NOT NULL, draft_id TEXT REFERENCES sale_drafts(id),
 revision INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('active','cancelled','completed')),
 payload TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_draft ON sale_workspaces(draft_id) WHERE draft_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workspace_opening ON sale_workspaces(opening_id,state);
