-- Wardrobe capability checks after the complete combined migration rehearsal.
-- All application, legal, loadout and staff fixtures are disposable.
begin;
set local request.jwt.claims = '{"role":"service_role"}';

create function pg_temp.wardrobe_assert(p_ok boolean,p_label text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Wardrobe entitlement: %',p_label; end if;
end;
$$;

insert into public.legal_documents (id,document_kind,version,immutable_url,status,published_at,effective_at,sha256)
select gen_random_uuid(),kind,'wardrobe-entitlement-fixture','https://wardrobe.invalid/' || kind || '.pdf','effective',
  now()-interval '2 days',now()-interval '1 day',repeat('a',64)
from (values ('terms'),('privacy')) scope(kind)
where not exists(select from public.legal_documents where document_kind = kind and status = 'effective');

do $fixture$
declare
  c_staff constant text := 'user_WardrobeEntitlementStaff';
  c_independent_staff constant text := 'user_WardrobeIndependentStaff';
  c_no_legal_admin constant text := 'user_WardrobeUnacceptedStaff';
  c_caster constant text := 'user_WardrobeEntitlementCaster';
  c_other constant text := 'user_WardrobeOtherCaster';
  c_legacy constant text := 'user_WardrobeLegacyCovered';
  c_unaccepted constant text := 'user_WardrobeUnacceptedCaster';
  c_candidate constant text := 'user_WardrobePendingCaster';
  v_terms uuid := (select id from public.legal_documents where document_kind = 'terms' and status = 'effective');
  v_privacy uuid := (select id from public.legal_documents where document_kind = 'privacy' and status = 'effective');
  v_selected uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_unaccepted uuid := gen_random_uuid();
  v_candidate uuid := gen_random_uuid();
  v_staff_caster uuid := gen_random_uuid();
  v_invitation uuid := gen_random_uuid();
  v_result jsonb;
  v_actor text;
begin
  perform pg_temp.wardrobe_assert((select count(*) = 5
    and bool_and(has_function_privilege('service_role',p.oid,'EXECUTE'))
    and bool_and(not has_function_privilege('anon',p.oid,'EXECUTE'))
    and bool_and(not has_function_privilege('authenticated',p.oid,'EXECUTE'))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in (
      'ready_wardrobe_access','ready_wardrobe_get_outfit','ready_wardrobe_save_outfit',
      'ready_wardrobe_caster_entitlement','ready_wardrobe_set_caster_entitlement'
    )), 'capability RPCs execute for the trusted server role only');
  perform pg_temp.wardrobe_assert((select count(*) = 2 and bool_and(c.relrowsecurity)
    and bool_and(not has_table_privilege('anon',c.oid,'SELECT'))
    and bool_and(not has_table_privilege('authenticated',c.oid,'SELECT'))
    and bool_and(not has_table_privilege('service_role',c.oid,'SELECT'))
    and bool_and(not has_table_privilege('service_role',c.oid,'INSERT'))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'ironclad_private'
      and c.relname in ('ready_wardrobe_caster_entitlements','ready_wardrobe_caster_entitlement_audit')),
    'entitlement and audit remain private even from direct service-role queries');

  insert into ironclad_private.patch2_staff_authorizations(subject_digest,verification_reference)
    select sha256(convert_to(id,'UTF8')),'disposable Wardrobe entitlement staff'
    from unnest(array[c_staff,c_independent_staff,c_no_legal_admin]) s(id);
  foreach v_actor in array array[c_staff,c_independent_staff,c_caster,c_other,c_legacy,c_candidate] loop
    perform public.caster_phase1_accept_legal(v_actor,v_terms,v_privacy);
  end loop;
  insert into ironclad_private.caster_phase1_invitations(id,token_digest,created_by,created_at,expires_at)
    values(v_invitation,sha256(convert_to(v_invitation::text,'UTF8')),c_staff,now(),now()+interval '7 days');
  insert into ironclad_private.caster_applications(id,owner_clerk_user_id,invitation_id,status,created_at)
    values(v_selected,c_caster,null,'approved',now()),(v_other,c_other,null,'approved',now()),
      (v_unaccepted,c_unaccepted,null,'approved',now()),(v_candidate,c_candidate,v_invitation,'draft',now()),
      (v_staff_caster,c_staff,null,'approved',now());
  insert into ironclad_private.caster_memberships(application_id,status,granted_by,granted_at)
    select id,'active',c_staff,now() from unnest(array[v_selected,v_other,v_unaccepted]) a(id);
  insert into ironclad_private.caster_memberships(application_id,status,granted_by,granted_at)
    values(v_staff_caster,'active',c_independent_staff,now());

  insert into public.ready_wardrobe_pilot_coverage(clerk_user_id,starts_at,ends_at)
    values(c_legacy,now()-interval '1 hour',now()+interval '1 hour');
  insert into public.ready_wardrobe_pilot_profiles(clerk_user_id,item_ids,catalogue_item_ids)
    values(c_legacy,'{}',array['headwear_tanker_beret']);

  perform pg_temp.wardrobe_assert(public.ready_wardrobe_access(null,false) = 'locked'
    and public.ready_wardrobe_access(c_staff,true) = 'admin'
    and public.ready_wardrobe_access(c_staff,false) = 'locked'
    and public.ready_wardrobe_access(c_no_legal_admin,true) = 'locked'
    and public.ready_wardrobe_access(c_caster,true) = 'locked'
    and public.ready_wardrobe_access(c_caster,false) = 'locked'
    and public.ready_wardrobe_access(c_legacy,false) = 'locked'
    and public.ready_wardrobe_get_outfit(c_legacy,false)->'outfit' = 'null',
    'anonymous, unaccepted, unverified, ordinary caster and legacy covered identities are locked');

  begin
    perform public.ready_wardrobe_set_caster_entitlement(c_other,v_selected,true);
    raise exception 'ordinary caster was able to grant an entitlement';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ready_wardrobe_caster_entitlement(c_no_legal_admin,v_selected);
    raise exception 'unaccepted administrator was able to read an entitlement';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.wardrobe_assert(public.ready_wardrobe_set_caster_entitlement(c_staff,v_candidate,true)->>'status' = 'ineligible'
    and public.ready_wardrobe_set_caster_entitlement(c_staff,v_unaccepted,true)->>'status' = 'ineligible',
    'pending and legally ineligible recipients cannot be granted access');

  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_staff_caster,true);
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ineligible'
    and not exists(select from ironclad_private.ready_wardrobe_caster_entitlement_audit where application_id = v_staff_caster),
    'a verified staff member with an approved and active caster application cannot self-grant');
  v_result := public.ready_wardrobe_set_caster_entitlement(c_independent_staff,v_staff_caster,true);
  perform pg_temp.wardrobe_assert(v_result->>'granted' = 'true', 'independent verified administrator can grant eligible staff caster');
  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_staff_caster,false);
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ineligible'
    and (select granted from ironclad_private.ready_wardrobe_caster_entitlements where application_id = v_staff_caster)
    and (select count(*) = 1 from ironclad_private.ready_wardrobe_caster_entitlement_audit where application_id = v_staff_caster),
    'staff caster cannot self-revoke or create a false audit entry');

  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,true);
  perform pg_temp.wardrobe_assert(v_result->>'granted' = 'true' and public.ready_wardrobe_access(c_caster,false) = 'caster'
    and public.ready_wardrobe_access(c_other,false) = 'locked'
    and public.get_patch2_admin_account_state(c_caster) = 'denied'
    and not exists (select from public.players where clerk_user_id = c_caster),
    'selected caster gains only Wardrobe access with no Player row or staff grant');
  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,true);
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ok' and (select count(*) = 1 and bool_and(granted)
    and bool_and(actor_digest = sha256(convert_to(c_staff,'UTF8')))
    from ironclad_private.ready_wardrobe_caster_entitlement_audit where application_id = v_selected),
    'confirmed transitions write one attributable audit event, including on retry');

  perform pg_temp.wardrobe_assert(public.ready_wardrobe_save_outfit(c_other,false,'{}',array['headwear_tanker_beret'],null)->>'status' = 'locked'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}',array['headwear_tanker_beret','headwear_tanker_beret'],null)->>'status' = 'invalid'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}',array['unpublished'],null)->>'status' = 'invalid'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}',array['eyewear_smoked_aviators'],null)->>'status' = 'invalid'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}',array['headwear_tanker_beret'],array['mouth_cigarette'])->>'status' = 'invalid',
    'ordinary and malformed selections are blocked');
  v_result := public.ready_wardrobe_save_outfit(c_caster,false,array['eyewear_smoked_aviators'],
    array['headwear_tanker_beret','eyewear_smoked_aviators'],null);
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ok' and public.ready_wardrobe_get_outfit(c_caster,false)#>'{outfit,catalogue_item_ids}'
    = '["headwear_tanker_beret","eyewear_smoked_aviators"]' and public.ready_wardrobe_get_outfit(c_staff,true)->'outfit' = 'null',
    'the authorised no-Player caster saves and reloads only their own selection');

  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,false);
  perform pg_temp.wardrobe_assert(v_result->>'granted' = 'false' and public.ready_wardrobe_access(c_caster,false) = 'locked'
    and public.ready_wardrobe_get_outfit(c_caster,false)->'outfit' = 'null'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}','{}',null)->>'status' = 'locked'
    and exists(select from public.ready_wardrobe_pilot_profiles where clerk_user_id = c_caster),
    'explicit revocation immediately shuts all application access while preserving preferences');
  perform public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,true);
  v_result := public.caster_phase3_moderate(c_staff,v_selected,0,'suspend','Disposable Wardrobe entitlement isolation');
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ok' and public.ready_wardrobe_access(c_caster,false) = 'locked'
    and public.ready_wardrobe_caster_entitlement(c_staff,v_selected)->>'eligible' = 'false'
    and public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,true)->>'status' = 'ineligible',
    'suspension blocks entitled caster and prevents staff granting during suspension');
  v_result := public.caster_phase3_moderate(c_staff,v_selected,1,'reinstate','Disposable Wardrobe entitlement isolation');
  perform pg_temp.wardrobe_assert(v_result->>'status' = 'ok' and public.ready_wardrobe_access(c_caster,false) = 'caster',
    'reinstatement restores the separately retained grant');
  perform public.close_ironclad_player_account(c_caster);
  perform pg_temp.wardrobe_assert(public.ready_wardrobe_access(c_caster,false) = 'locked'
    and public.ready_wardrobe_get_outfit(c_caster,false)->'outfit' = 'null'
    and public.ready_wardrobe_save_outfit(c_caster,false,'{}','{}',null)->>'status' = 'locked'
    and public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,true)->>'status' = 'ineligible',
    'durable account closure blocks protected reads, writes and subsequent grants');
  v_result := public.ready_wardrobe_set_caster_entitlement(c_staff,v_selected,false);
  perform pg_temp.wardrobe_assert(v_result->>'granted' = 'false' and (select count(*) = 4 and count(*) filter(where granted) = 2
    from ironclad_private.ready_wardrobe_caster_entitlement_audit where application_id = v_selected),
    'administrators can still revoke a closed account entitlement with durable audit');
end;
$fixture$;

rollback;
