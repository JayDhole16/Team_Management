-- Field workers' route is tracked while they work with My Day open (decided 2026-12-11,
-- consent v7): tracked points, and an index for the last tracked point of a session.
ALTER TYPE "FieldPointKind" ADD VALUE 'TRACK';

CREATE INDEX "field_points_session_id_at_idx" ON "field_points"("session_id", "at");
