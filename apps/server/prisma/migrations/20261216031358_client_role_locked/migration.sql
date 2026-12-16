-- Phase 19 review: the database itself keeps clients and employees apart.
-- 1. A user's role can never change to or from CLIENT (a client never becomes an employee, and an
--    employee or the owner never becomes a client).
-- 2. A client is never tracked: no device, work session or profile photo can belong to one.
-- The app already refuses all of these; the triggers stop a bug or a manual UPDATE as well.

CREATE FUNCTION users_client_role_locked() RETURNS trigger AS $$
BEGIN
  IF NEW."role" IS DISTINCT FROM OLD."role"
     AND (OLD."role"::text = 'CLIENT' OR NEW."role"::text = 'CLIENT') THEN
    RAISE EXCEPTION 'a user cannot change to or from the CLIENT role'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_client_role_locked
  BEFORE UPDATE OF "role" ON "users"
  FOR EACH ROW EXECUTE FUNCTION users_client_role_locked();

CREATE FUNCTION refuse_client_user() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "id" = NEW."user_id" AND "role"::text = 'CLIENT') THEN
    RAISE EXCEPTION 'a client is never tracked (%)', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER devices_no_client
  BEFORE INSERT OR UPDATE OF "user_id" ON "devices"
  FOR EACH ROW EXECUTE FUNCTION refuse_client_user();

CREATE TRIGGER work_sessions_no_client
  BEFORE INSERT OR UPDATE OF "user_id" ON "work_sessions"
  FOR EACH ROW EXECUTE FUNCTION refuse_client_user();

CREATE TRIGGER profile_photos_no_client
  BEFORE INSERT OR UPDATE OF "user_id" ON "profile_photos"
  FOR EACH ROW EXECUTE FUNCTION refuse_client_user();
