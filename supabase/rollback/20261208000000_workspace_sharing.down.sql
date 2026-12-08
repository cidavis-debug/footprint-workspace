-- Undo 20261208000000_workspace_sharing.sql: back to "only the creator can see their workspaces".
-- Invitations and memberships are deleted. Workspaces, sources, chats and files are kept.
-- Anything an editor added inside someone else's workspace stays in that workspace.
-- The conversations.created_by column is kept, so a chat a member wrote never becomes readable by the owner.

BEGIN;

DROP POLICY "Workspace read" ON public.workspaces;
DROP POLICY "Workspace create" ON public.workspaces;
DROP POLICY "Workspace rename" ON public.workspaces;
DROP POLICY "Workspace delete" ON public.workspaces;
DROP POLICY "Collections read" ON public.collections;
DROP POLICY "Collections write" ON public.collections;
DROP POLICY "Sources read" ON public.sources;
DROP POLICY "Sources write" ON public.sources;
DROP POLICY "Own conversations" ON public.conversations;
DROP POLICY "Own messages" ON public.messages;
DROP POLICY "Claims read" ON public.engineering_claims;
DROP POLICY "Claims write" ON public.engineering_claims;
DROP POLICY "Alerts read" ON public.engineering_alerts;
DROP POLICY "Alerts write" ON public.engineering_alerts;
DROP POLICY "Source changes read" ON public.source_changes;
DROP POLICY "Source changes write" ON public.source_changes;
DROP POLICY "Workspace files read" ON storage.objects;
DROP POLICY "Workspace files insert" ON storage.objects;
DROP POLICY "Workspace files update" ON storage.objects;
DROP POLICY "Workspace files delete" ON storage.objects;

-- Sub-workspaces that an editor created go back to the owner of the tree, so the owner does not lose them.
DROP TRIGGER t_workspaces_place ON public.workspaces;
WITH RECURSIVE tree AS (
  SELECT id, owner_id AS top_owner FROM public.workspaces WHERE parent_id IS NULL
  UNION
  SELECT w.id, t.top_owner FROM public.workspaces w JOIN tree t ON w.parent_id = t.id)
UPDATE public.workspaces w SET owner_id = t.top_owner FROM tree t WHERE w.id = t.id AND w.owner_id <> t.top_owner;

CREATE POLICY "Own workspaces" ON public.workspaces FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Workspace collections" ON public.collections FOR ALL TO authenticated USING (public.owns_workspace(workspace_id)) WITH CHECK (public.owns_workspace(workspace_id));
CREATE POLICY "Workspace sources" ON public.sources FOR ALL TO authenticated USING (public.owns_workspace(workspace_id)) WITH CHECK (public.owns_workspace(workspace_id));
CREATE POLICY "Workspace conversations" ON public.conversations FOR ALL TO authenticated
  USING (created_by = auth.uid() AND public.owns_workspace(workspace_id))
  WITH CHECK (created_by = auth.uid() AND public.owns_workspace(workspace_id));
CREATE POLICY "Conversation messages" ON public.messages FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid() AND public.owns_workspace(c.workspace_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid() AND public.owns_workspace(c.workspace_id)));
CREATE POLICY "Owners manage claims" ON public.engineering_claims FOR ALL TO authenticated
  USING (public.owns_workspace(workspace_id))
  WITH CHECK (public.owns_workspace(workspace_id) AND EXISTS (SELECT 1 FROM public.sources s WHERE s.id = source_id AND s.workspace_id = engineering_claims.workspace_id));
CREATE POLICY "Owners manage alerts" ON public.engineering_alerts FOR ALL TO authenticated
  USING (public.owns_workspace(workspace_id)) WITH CHECK (public.owns_workspace(workspace_id));
CREATE POLICY "Owners manage source changes" ON public.source_changes FOR ALL TO authenticated
  USING (public.owns_workspace(workspace_id)) WITH CHECK (public.owns_workspace(workspace_id));
CREATE POLICY "Workspace files read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'sources' AND public.owns_workspace(((storage.foldername(name))[1])::uuid));
CREATE POLICY "Workspace files insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'sources' AND public.owns_workspace(((storage.foldername(name))[1])::uuid));
CREATE POLICY "Workspace files update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'sources' AND public.owns_workspace(((storage.foldername(name))[1])::uuid));
CREATE POLICY "Workspace files delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'sources' AND public.owns_workspace(((storage.foldername(name))[1])::uuid));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['collections','sources','conversations','engineering_claims','engineering_alerts','source_changes'] LOOP
    EXECUTE format('DROP TRIGGER t_%s_place ON public.%I', t, t);
  END LOOP;
END $$;
DROP FUNCTION public.my_workspace_access(), public.list_workspace_people(uuid), public.list_workspace_invitations(uuid),
  public.invite_to_workspace(uuid, text, text), public.cancel_invitation(uuid), public.preview_invitation(text), public.accept_invitation(text),
  public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid), public.is_guest(), public.is_direct_member(uuid),
  public.can_read_workspace(uuid), public.can_write_workspace(uuid), public.workspace_role(uuid), public.path_workspace(text),
  public.keep_workspace_place(), public.keep_row_in_workspace();
DROP TABLE public.workspace_invitations, public.workspace_members;

COMMIT;
