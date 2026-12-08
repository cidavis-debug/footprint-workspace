-- Workspace sharing: invite people to a workspace as editor or viewer.
--
-- Rules in one place:
--   * The owner of a workspace tree is the owner of its TOP workspace. There is exactly one, and it cannot be removed.
--   * Access given on a workspace also covers everything nested under it. It never reaches parents or siblings.
--   * Editors read and write content. Viewers read and ask questions. Only the owner invites, removes, renames or deletes.
--   * Chat history stays private to the person who wrote it.
-- Existing data keeps working unchanged: nobody has to be backfilled, because owners are derived from the workspaces table.
-- Undo with supabase/rollback/20261208000000_workspace_sharing.down.sql.

BEGIN;

-- ---------------------------------------------------------------- tidy up impossible nesting
-- The old rule let a workspace point at a parent owned by someone else. Under sharing that would hand it to the other
-- account, so any such row becomes a top-level workspace of its creator.
UPDATE public.workspaces c SET parent_id = NULL
  FROM public.workspaces p WHERE c.parent_id = p.id AND c.owner_id IS DISTINCT FROM p.owner_id;

-- ---------------------------------------------------------------- tables (reached only through the functions below)
CREATE TABLE public.workspace_members (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('editor','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id));
CREATE INDEX ON public.workspace_members(user_id);

CREATE TABLE public.workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor','viewer')),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON public.workspace_invitations(workspace_id);

ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;      -- no policies on purpose: no direct client access
ALTER TABLE public.workspace_invitations ENABLE ROW LEVEL SECURITY;  -- same
REVOKE ALL ON public.workspace_members, public.workspace_invitations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.workspace_members, public.workspace_invitations TO service_role;

-- ---------------------------------------------------------------- who am I here?
-- 'owner', 'editor', 'viewer' or NULL. Walks up from the workspace to its top; UNION stops on bad (looping) data.
CREATE OR REPLACE FUNCTION public.workspace_role(_workspace_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH RECURSIVE chain AS (
    SELECT w.id, w.parent_id, w.owner_id FROM public.workspaces w WHERE w.id = _workspace_id
    UNION
    SELECT w.id, w.parent_id, w.owner_id FROM public.workspaces w JOIN chain c ON w.id = c.parent_id)
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN EXISTS (SELECT 1 FROM chain c WHERE c.parent_id IS NULL AND c.owner_id = auth.uid()) THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM chain c JOIN public.workspace_members m ON m.workspace_id = c.id AND m.user_id = auth.uid() WHERE m.role = 'editor') THEN 'editor'
    WHEN EXISTS (SELECT 1 FROM chain c JOIN public.workspace_members m ON m.workspace_id = c.id AND m.user_id = auth.uid()) THEN 'viewer'
  END $$;

CREATE OR REPLACE FUNCTION public.can_read_workspace(_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.workspace_role(_workspace_id) IS NOT NULL $$;

CREATE OR REPLACE FUNCTION public.can_write_workspace(_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT coalesce(public.workspace_role(_workspace_id) IN ('owner','editor'), false) $$;

CREATE OR REPLACE FUNCTION public.is_direct_member(_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = _workspace_id AND m.user_id = auth.uid()) $$;

-- Storage paths are "<workspace id>/<file>". Anything else belongs to no workspace.
CREATE OR REPLACE FUNCTION public.path_workspace(_name text) RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN split_part(_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(_name, '/', 1)::uuid END $$;

-- ---------------------------------------------------------------- chats are private
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE CASCADE;
UPDATE public.conversations c SET created_by = w.owner_id FROM public.workspaces w WHERE w.id = c.workspace_id AND c.created_by IS NULL;
ALTER TABLE public.conversations ALTER COLUMN created_by SET DEFAULT auth.uid();
ALTER TABLE public.conversations ALTER COLUMN created_by SET NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_workspace_author ON public.conversations(workspace_id, created_by);

-- ---------------------------------------------------------------- rows never move between workspaces or owners
CREATE OR REPLACE FUNCTION public.keep_workspace_place() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'A workspace cannot contain itself.'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.id <> OLD.id) THEN
    RAISE EXCEPTION 'A workspace cannot change owner or move.';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER t_workspaces_place BEFORE INSERT OR UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.keep_workspace_place();

CREATE OR REPLACE FUNCTION public.keep_row_in_workspace() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN RAISE EXCEPTION 'This item cannot move to another workspace.'; END IF;
  RETURN NEW;
END; $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['collections','sources','conversations','engineering_claims','engineering_alerts','source_changes'] LOOP
    EXECUTE format('CREATE TRIGGER t_%s_place BEFORE UPDATE OF workspace_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.keep_row_in_workspace()', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- policies
DROP POLICY "Own workspaces" ON public.workspaces;
-- Written against the row's own columns and its parent, so "insert ... returning" can see the new row.
CREATE POLICY "Workspace read" ON public.workspaces FOR SELECT TO authenticated USING (
  (parent_id IS NULL AND owner_id = auth.uid())
  OR public.is_direct_member(id)
  OR (parent_id IS NOT NULL AND public.can_read_workspace(parent_id)));
CREATE POLICY "Workspace create" ON public.workspaces FOR INSERT TO authenticated WITH CHECK (
  owner_id = auth.uid() AND (parent_id IS NULL OR public.can_write_workspace(parent_id)));
CREATE POLICY "Workspace rename" ON public.workspaces FOR UPDATE TO authenticated
  USING (public.workspace_role(id) = 'owner') WITH CHECK (public.workspace_role(id) = 'owner');
CREATE POLICY "Workspace delete" ON public.workspaces FOR DELETE TO authenticated USING (public.workspace_role(id) = 'owner');

DROP POLICY "Workspace collections" ON public.collections;
CREATE POLICY "Collections read" ON public.collections FOR SELECT TO authenticated USING (public.can_read_workspace(workspace_id));
CREATE POLICY "Collections write" ON public.collections FOR ALL TO authenticated
  USING (public.can_write_workspace(workspace_id)) WITH CHECK (public.can_write_workspace(workspace_id));

DROP POLICY "Workspace sources" ON public.sources;
CREATE POLICY "Sources read" ON public.sources FOR SELECT TO authenticated USING (public.can_read_workspace(workspace_id));
CREATE POLICY "Sources write" ON public.sources FOR ALL TO authenticated
  USING (public.can_write_workspace(workspace_id))
  WITH CHECK (public.can_write_workspace(workspace_id)
    AND (collection_id IS NULL OR EXISTS (SELECT 1 FROM public.collections c WHERE c.id = collection_id AND c.workspace_id = sources.workspace_id))
    AND (file_path IS NULL OR public.path_workspace(file_path) = workspace_id));

DROP POLICY "Workspace conversations" ON public.conversations;
CREATE POLICY "Own conversations" ON public.conversations FOR ALL TO authenticated
  USING (created_by = auth.uid() AND public.can_read_workspace(workspace_id))
  WITH CHECK (created_by = auth.uid() AND public.can_read_workspace(workspace_id));

DROP POLICY "Conversation messages" ON public.messages;
CREATE POLICY "Own messages" ON public.messages FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid() AND public.can_read_workspace(c.workspace_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid() AND public.can_read_workspace(c.workspace_id)));

DROP POLICY "Owners manage claims" ON public.engineering_claims;
CREATE POLICY "Claims read" ON public.engineering_claims FOR SELECT TO authenticated USING (public.can_read_workspace(workspace_id));
CREATE POLICY "Claims write" ON public.engineering_claims FOR ALL TO authenticated
  USING (public.can_write_workspace(workspace_id))
  WITH CHECK (public.can_write_workspace(workspace_id)
    AND EXISTS (SELECT 1 FROM public.sources s WHERE s.id = source_id AND s.workspace_id = engineering_claims.workspace_id));

DROP POLICY "Owners manage alerts" ON public.engineering_alerts;
CREATE POLICY "Alerts read" ON public.engineering_alerts FOR SELECT TO authenticated USING (public.can_read_workspace(workspace_id));
CREATE POLICY "Alerts write" ON public.engineering_alerts FOR ALL TO authenticated
  USING (public.can_write_workspace(workspace_id))
  WITH CHECK (public.can_write_workspace(workspace_id)
    AND EXISTS (SELECT 1 FROM public.engineering_claims c WHERE c.id = new_claim_id AND c.workspace_id = engineering_alerts.workspace_id)
    AND (related_claim_id IS NULL OR EXISTS (SELECT 1 FROM public.engineering_claims c WHERE c.id = related_claim_id AND c.workspace_id = engineering_alerts.workspace_id)));

DROP POLICY "Owners manage source changes" ON public.source_changes;
CREATE POLICY "Source changes read" ON public.source_changes FOR SELECT TO authenticated USING (public.can_read_workspace(workspace_id));
CREATE POLICY "Source changes write" ON public.source_changes FOR ALL TO authenticated
  USING (public.can_write_workspace(workspace_id))
  WITH CHECK (public.can_write_workspace(workspace_id)
    AND (source_id IS NULL OR EXISTS (SELECT 1 FROM public.sources s WHERE s.id = source_id AND s.workspace_id = source_changes.workspace_id)));

DROP POLICY "Workspace files read" ON storage.objects;
DROP POLICY "Workspace files insert" ON storage.objects;
DROP POLICY "Workspace files update" ON storage.objects;
DROP POLICY "Workspace files delete" ON storage.objects;
CREATE POLICY "Workspace files read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'sources' AND public.can_read_workspace(public.path_workspace(name)));
CREATE POLICY "Workspace files insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'sources' AND public.can_write_workspace(public.path_workspace(name)));
CREATE POLICY "Workspace files update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'sources' AND public.can_write_workspace(public.path_workspace(name)))
  WITH CHECK (bucket_id = 'sources' AND public.can_write_workspace(public.path_workspace(name)));
CREATE POLICY "Workspace files delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'sources' AND public.can_write_workspace(public.path_workspace(name)));

-- ---------------------------------------------------------------- what the app calls
-- Every workspace I can see, with my role and whether it belongs to someone else.
CREATE OR REPLACE FUNCTION public.my_workspace_access() RETURNS TABLE (workspace_id uuid, role text, shared_with_me boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT w.id, public.workspace_role(w.id), public.workspace_role(w.id) <> 'owner'
  FROM public.workspaces w WHERE public.workspace_role(w.id) IS NOT NULL $$;

-- Owner plus everyone with access here, including access inherited from a parent.
CREATE OR REPLACE FUNCTION public.list_workspace_people(_workspace_id uuid)
RETURNS TABLE (user_id uuid, email text, full_name text, role text, granted_on uuid, granted_on_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_read_workspace(_workspace_id) THEN RAISE EXCEPTION 'You do not have access to this workspace.'; END IF;
  RETURN QUERY
  WITH RECURSIVE chain AS (
    SELECT w.id, w.parent_id, w.owner_id, w.name FROM public.workspaces w WHERE w.id = _workspace_id
    UNION
    SELECT w.id, w.parent_id, w.owner_id, w.name FROM public.workspaces w JOIN chain c ON w.id = c.parent_id)
  SELECT p.id, p.email, p.full_name, 'owner'::text, c.id, c.name FROM chain c JOIN public.profiles p ON p.id = c.owner_id WHERE c.parent_id IS NULL
  UNION ALL
  SELECT p.id, p.email, p.full_name, m.role, c.id, c.name FROM chain c
    JOIN public.workspace_members m ON m.workspace_id = c.id JOIN public.profiles p ON p.id = m.user_id;
END; $$;

CREATE OR REPLACE FUNCTION public.list_workspace_invitations(_workspace_id uuid)
RETURNS TABLE (id uuid, email text, role text, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.workspace_role(_workspace_id) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Only the owner can see invitations.'; END IF;
  RETURN QUERY SELECT i.id, i.email, i.role, i.expires_at FROM public.workspace_invitations i
    WHERE i.workspace_id = _workspace_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    ORDER BY i.created_at DESC;
END; $$;

-- Demo visitors (anonymous sign-ins) can neither invite nor be invited.
CREATE OR REPLACE FUNCTION public.is_guest() RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous', 'false') = 'true' $$;

-- Returns the raw token once; only its SHA-256 is stored. Two random UUIDs give about 244 random bits.
CREATE OR REPLACE FUNCTION public.invite_to_workspace(_workspace_id uuid, _email text, _role text DEFAULT 'viewer') RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE addr text := lower(btrim(coalesce(_email, ''))); tok text;
BEGIN
  IF public.workspace_role(_workspace_id) IS DISTINCT FROM 'owner' OR public.is_guest() THEN RAISE EXCEPTION 'Only the owner can invite people.'; END IF;
  IF _role IS NULL OR _role NOT IN ('editor','viewer') THEN RAISE EXCEPTION 'Invite people as editor or viewer.'; END IF;
  IF addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Enter a valid email address.'; END IF;
  IF EXISTS (SELECT 1 FROM public.list_workspace_people(_workspace_id) p WHERE lower(p.email) = addr) THEN
    RAISE EXCEPTION 'That person already has access.'; END IF;
  UPDATE public.workspace_invitations SET revoked_at = now()
    WHERE workspace_id = _workspace_id AND email = addr AND accepted_at IS NULL AND revoked_at IS NULL;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.workspace_invitations (workspace_id, email, role, token_hash, invited_by, expires_at)
    VALUES (_workspace_id, addr, _role, encode(sha256(convert_to(tok, 'UTF8')), 'hex'), auth.uid(), now() + interval '7 days');
  RETURN tok;
END; $$;

CREATE OR REPLACE FUNCTION public.cancel_invitation(_invitation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ws uuid;
BEGIN
  SELECT workspace_id INTO ws FROM public.workspace_invitations WHERE id = _invitation_id;
  IF ws IS NULL OR public.workspace_role(ws) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  UPDATE public.workspace_invitations SET revoked_at = now() WHERE id = _invitation_id AND accepted_at IS NULL;
END; $$;

-- Reason is NULL when the signed-in person can accept. Nothing about the workspace is shown to the wrong person.
CREATE OR REPLACE FUNCTION public.preview_invitation(_token text) RETURNS TABLE (workspace_name text, role text, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE inv public.workspace_invitations; me text; why text;
BEGIN
  IF auth.uid() IS NULL OR public.is_guest() THEN RETURN QUERY SELECT NULL::text, NULL::text, 'Sign in with your own account to accept.'::text; RETURN; END IF;
  SELECT lower(u.email) INTO me FROM auth.users u WHERE u.id = auth.uid();
  SELECT * INTO inv FROM public.workspace_invitations WHERE token_hash = encode(sha256(convert_to(coalesce(_token, ''), 'UTF8')), 'hex');
  why := CASE WHEN inv.id IS NULL THEN 'This invitation link is not valid.'
              WHEN me IS DISTINCT FROM inv.email THEN 'This invitation was sent to a different email address.'
              WHEN inv.accepted_at IS NOT NULL THEN 'This invitation was already used.'
              WHEN inv.revoked_at IS NOT NULL THEN 'This invitation was cancelled.'
              WHEN inv.expires_at <= now() THEN 'This invitation has expired.' END;
  RETURN QUERY SELECT
    (SELECT w.name FROM public.workspaces w WHERE w.id = inv.workspace_id AND why IS NULL),
    CASE WHEN why IS NULL THEN inv.role END, why;
END; $$;

CREATE OR REPLACE FUNCTION public.accept_invitation(_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv public.workspace_invitations; me text;
BEGIN
  IF auth.uid() IS NULL OR public.is_guest() THEN RAISE EXCEPTION 'Sign in with your own account to accept.'; END IF;
  SELECT lower(u.email) INTO me FROM auth.users u WHERE u.id = auth.uid();
  SELECT * INTO inv FROM public.workspace_invitations WHERE token_hash = encode(sha256(convert_to(coalesce(_token, ''), 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invitation link is not valid.'; END IF;
  IF me IS DISTINCT FROM inv.email THEN RAISE EXCEPTION 'This invitation was sent to a different email address.'; END IF;
  IF inv.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'This invitation was already used.'; END IF;
  IF inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'This invitation was cancelled.'; END IF;
  IF inv.expires_at <= now() THEN RAISE EXCEPTION 'This invitation has expired.'; END IF;
  INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (inv.workspace_id, auth.uid(), inv.role)
    ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role;
  UPDATE public.workspace_invitations SET accepted_at = now() WHERE id = inv.id;
  RETURN inv.workspace_id;
END; $$;

CREATE OR REPLACE FUNCTION public.set_member_role(_workspace_id uuid, _user_id uuid, _role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.workspace_role(_workspace_id) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Only the owner can change roles.'; END IF;
  IF _role IS NULL OR _role NOT IN ('editor','viewer') THEN RAISE EXCEPTION 'Choose editor or viewer.'; END IF;
  UPDATE public.workspace_members SET role = _role WHERE workspace_id = _workspace_id AND user_id = _user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'That person was not added on this workspace.'; END IF;
END; $$;

-- The owner removes anyone; anyone else can remove only themselves (leave).
CREATE OR REPLACE FUNCTION public.remove_member(_workspace_id uuid, _user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR (_user_id IS DISTINCT FROM auth.uid() AND public.workspace_role(_workspace_id) IS DISTINCT FROM 'owner') THEN
    RAISE EXCEPTION 'Not allowed.'; END IF;
  DELETE FROM public.workspace_members WHERE workspace_id = _workspace_id AND user_id = _user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'That person was not added on this workspace.'; END IF;
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'workspace_role(uuid)', 'can_read_workspace(uuid)', 'can_write_workspace(uuid)', 'is_direct_member(uuid)', 'path_workspace(text)', 'is_guest()',
    'my_workspace_access()', 'list_workspace_people(uuid)', 'list_workspace_invitations(uuid)', 'invite_to_workspace(uuid,text,text)',
    'cancel_invitation(uuid)', 'preview_invitation(text)', 'accept_invitation(text)', 'set_member_role(uuid,uuid,text)', 'remove_member(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.keep_workspace_place() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.keep_row_in_workspace() FROM PUBLIC, anon, authenticated;

COMMIT;
