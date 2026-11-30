CREATE TABLE IF NOT EXISTS pending_route_sales (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES users(id), device_id TEXT NOT NULL REFERENCES sync_devices(id),
 route_id TEXT NOT NULL REFERENCES routes(id), opening_id TEXT NOT NULL REFERENCES route_openings(id),session_id TEXT NOT NULL REFERENCES cash_sessions(id),
 created_at TEXT NOT NULL,received_at TEXT NOT NULL,catalog_version TEXT NOT NULL REFERENCES catalog_versions(id),
 input TEXT NOT NULL,input_hash TEXT NOT NULL,total_cents INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('awaiting_stock','review','confirmed','rejected')),reason TEXT,decision_by TEXT REFERENCES users(id),updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pending_sales_route ON pending_route_sales(route_id,state,created_at);
CREATE TRIGGER IF NOT EXISTS pending_sales_no_delete BEFORE DELETE ON pending_route_sales BEGIN SELECT RAISE(ABORT,'Historial permanente'); END;
CREATE TRIGGER IF NOT EXISTS pending_sales_origin BEFORE UPDATE ON pending_route_sales WHEN NEW.id<>OLD.id OR NEW.actor_id<>OLD.actor_id OR NEW.device_id<>OLD.device_id OR NEW.route_id<>OLD.route_id OR NEW.opening_id<>OLD.opening_id OR NEW.session_id<>OLD.session_id OR NEW.created_at<>OLD.created_at OR NEW.received_at<>OLD.received_at OR NEW.catalog_version<>OLD.catalog_version OR NEW.input<>OLD.input OR NEW.input_hash<>OLD.input_hash OR NEW.total_cents<>OLD.total_cents BEGIN SELECT RAISE(ABORT,'Origen de venta pendiente inmutable'); END;
