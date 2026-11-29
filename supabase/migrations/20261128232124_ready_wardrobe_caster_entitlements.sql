begin;
set local lock_timeout = '2s';
set local statement_timeout = '60s';

-- Membership is necessary but never grants Wardrobe access by itself. Tie
-- each explicit grant to the existing Caster application identity so it
-- does not depend on a competitive Player row or legacy pilot coverage.
create table ironclad_private.ready_wardrobe_caster_entitlements (
  application_id uuid primary key references ironclad_private.caster_memberships(application_id),
  granted boolean not null,
  updated_at timestamptz not null
);

create table ironclad_private.ready_wardrobe_caster_entitlement_audit (
  id bigint generated always as identity primary key,
  application_id uuid not null references ironclad_private.ready_wardrobe_caster_entitlements(application_id),
  actor_digest bytea not null check (octet_length(actor_digest) = 32),
  granted boolean not null,
  created_at timestamptz not null
);
create index ready_wardrobe_caster_entitlement_audit_history
  on ironclad_private.ready_wardrobe_caster_entitlement_audit(application_id,id desc);

alter table ironclad_private.ready_wardrobe_caster_entitlements enable row level security;
alter table ironclad_private.ready_wardrobe_caster_entitlement_audit enable row level security;
revoke all on ironclad_private.ready_wardrobe_caster_entitlements,ironclad_private.ready_wardrobe_caster_entitlement_audit,
  ironclad_private.ready_wardrobe_caster_entitlement_audit_id_seq from public,anon,authenticated,service_role;

create function ironclad_private.ready_wardrobe_actor_access(p_actor text,p_is_admin boolean)
returns text language plpgsql set search_path = pg_catalog as $$
declare v_application uuid;
begin
  perform ironclad_private.caster_phase1_require_server();
  -- The canonical account lock is held until transaction commit and excludes
  -- account closure and staff grant changes during admission or a save.
  if not ironclad_private.caster_phase1_open_account(p_actor)
    or ironclad_private.caster_phase1_legal_state(p_actor) <> 'accepted' then return 'locked'; end if;

  -- Only a trusted server that refreshed the Clerk role may request this
  -- policy branch. The database separately rechecks verified staff status.
  if p_is_admin is true and public.get_patch2_admin_account_state(p_actor) in ('verified-staff','verified-active-player')
    then return 'admin'; end if;

  select a.id into v_application from ironclad_private.caster_applications a
    where a.owner_clerk_user_id = p_actor and a.status = 'approved' for share;
  if not found then return 'locked'; end if;
  perform from ironclad_private.caster_memberships m where m.application_id = v_application and m.status = 'active' for share;
  if not found then return 'locked'; end if;
  perform from ironclad_private.ready_wardrobe_caster_entitlements e
    where e.application_id = v_application and e.granted for share;
  return case when found then 'caster' else 'locked' end;
end;
$$;

create function public.ready_wardrobe_access(p_actor text,p_is_admin boolean)
returns text language sql security definer set search_path = pg_catalog as $$
  select ironclad_private.ready_wardrobe_actor_access(p_actor,p_is_admin);
$$;

create function public.ready_wardrobe_get_outfit(p_actor text,p_is_admin boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_access text := ironclad_private.ready_wardrobe_actor_access(p_actor,p_is_admin); v_outfit jsonb;
begin
  if v_access = 'locked' then return jsonb_build_object('access',v_access,'outfit',null); end if;
  select jsonb_build_object('item_ids',p.item_ids,'catalogue_item_ids',p.catalogue_item_ids,'dynamite_restore',p.dynamite_restore)
    into v_outfit from public.ready_wardrobe_pilot_profiles p where p.clerk_user_id = p_actor;
  return jsonb_build_object('access',v_access,'outfit',v_outfit);
end;
$$;

create function public.ready_wardrobe_save_outfit(p_actor text,p_is_admin boolean,
  p_item_ids text[],p_catalogue_item_ids text[],p_dynamite_restore text[])
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_access text := ironclad_private.ready_wardrobe_actor_access(p_actor,p_is_admin); v_projection text[];
begin
  if v_access = 'locked' then return jsonb_build_object('status','locked','access',v_access); end if;

  if public.ready_wardrobe_catalogue_ids_valid(p_catalogue_item_ids) is distinct from true then
    return jsonb_build_object('status','invalid','access',v_access);
  end if;
  v_projection := array(select item from unnest(p_catalogue_item_ids) x(item)
    where item = any(array['eyewear_smoked_aviators','mouth_cigarette','face_clown_makeup']::text[]));
  if p_item_ids is distinct from v_projection or (
    p_dynamite_restore is not null and (
      public.ready_wardrobe_catalogue_ids_valid(p_dynamite_restore) is distinct from true
      or not p_catalogue_item_ids @> array['helmet_trim_dynamite_helmet_band','mouth_sparking_dynamite_stick']::text[]
    )
  ) then return jsonb_build_object('status','invalid','access',v_access); end if;

  -- Preserve the old three-item projection for the existing rollback path.
  insert into public.ready_wardrobe_pilot_profiles(clerk_user_id,item_ids,catalogue_item_ids,dynamite_restore,updated_at)
    values(p_actor,p_item_ids,p_catalogue_item_ids,p_dynamite_restore,clock_timestamp())
  on conflict (clerk_user_id) do update set item_ids = excluded.item_ids,catalogue_item_ids = excluded.catalogue_item_ids,
    dynamite_restore = excluded.dynamite_restore,updated_at = excluded.updated_at;
  return jsonb_build_object('status','ok','access',v_access);
end;
$$;

create function ironclad_private.ready_wardrobe_require_entitlement_admin(p_actor text)
returns void language plpgsql set search_path = pg_catalog as $$
begin
  perform ironclad_private.caster_phase1_require_staff(p_actor);
  if ironclad_private.caster_phase1_legal_state(p_actor) <> 'accepted' then
    raise exception 'Current legal acceptance required for Wardrobe grants' using errcode = '42501';
  end if;
end;
$$;

create function public.ready_wardrobe_caster_entitlement(p_actor text,p_application_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_application ironclad_private.caster_applications%rowtype;
declare v_membership text;
declare v_granted boolean;
begin
  perform ironclad_private.ready_wardrobe_require_entitlement_admin(p_actor);
  select * into v_application from ironclad_private.caster_applications where id = p_application_id for share;
  if not found then return jsonb_build_object('status','not_found'); end if;
  select m.status into v_membership from ironclad_private.caster_memberships m where m.application_id = p_application_id for share;
  select g.granted into v_granted from ironclad_private.ready_wardrobe_caster_entitlements g
    where g.application_id = p_application_id for share;
  return jsonb_build_object('status','ok','granted',coalesce(v_granted,false),'eligible',coalesce(
    v_application.status = 'approved' and v_membership = 'active'
    and ironclad_private.caster_phase1_open_account(v_application.owner_clerk_user_id)
    and ironclad_private.caster_phase1_legal_state(v_application.owner_clerk_user_id) = 'accepted',false));
end;
$$;

create function public.ready_wardrobe_set_caster_entitlement(p_actor text,p_application_id uuid,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_application ironclad_private.caster_applications%rowtype;
declare v_membership text;
declare v_granted boolean;
declare v_now timestamptz := clock_timestamp();
begin
  perform ironclad_private.ready_wardrobe_require_entitlement_admin(p_actor);
  if p_application_id is null or p_enabled is null then return jsonb_build_object('status','invalid'); end if;
  select * into v_application from ironclad_private.caster_applications where id = p_application_id for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  select m.status into v_membership from ironclad_private.caster_memberships m where m.application_id = p_application_id for update;
  select g.granted into v_granted from ironclad_private.ready_wardrobe_caster_entitlements g
    where g.application_id = p_application_id for update;

  -- Both decisions require an independent administrator. A different verified
  -- staff member can still revoke a suspended or closed account's grant.
  if p_actor = v_application.owner_clerk_user_id or (p_enabled and (
    v_application.status <> 'approved' or v_membership is distinct from 'active'
    or not ironclad_private.caster_phase1_open_account(v_application.owner_clerk_user_id)
    or ironclad_private.caster_phase1_legal_state(v_application.owner_clerk_user_id) <> 'accepted')) then
    return jsonb_build_object('status','ineligible','granted',coalesce(v_granted,false));
  end if;
  if p_enabled = coalesce(v_granted,false) then return jsonb_build_object('status','ok','granted',p_enabled); end if;

  insert into ironclad_private.ready_wardrobe_caster_entitlements(application_id,granted,updated_at)
    values(p_application_id,p_enabled,v_now)
  on conflict (application_id) do update set granted = excluded.granted,updated_at = excluded.updated_at;
  insert into ironclad_private.ready_wardrobe_caster_entitlement_audit(application_id,actor_digest,granted,created_at)
    values(p_application_id,sha256(convert_to(p_actor,'UTF8')),p_enabled,v_now);
  return jsonb_build_object('status','ok','granted',p_enabled);
end;
$$;

revoke all on function ironclad_private.ready_wardrobe_actor_access(text,boolean),
  ironclad_private.ready_wardrobe_require_entitlement_admin(text) from public,anon,authenticated,service_role;
revoke all on function public.ready_wardrobe_access(text,boolean),public.ready_wardrobe_get_outfit(text,boolean),
  public.ready_wardrobe_save_outfit(text,boolean,text[],text[],text[]),public.ready_wardrobe_caster_entitlement(text,uuid),
  public.ready_wardrobe_set_caster_entitlement(text,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.ready_wardrobe_access(text,boolean),public.ready_wardrobe_get_outfit(text,boolean),
  public.ready_wardrobe_save_outfit(text,boolean,text[],text[],text[]),public.ready_wardrobe_caster_entitlement(text,uuid),
  public.ready_wardrobe_set_caster_entitlement(text,uuid,boolean) to service_role;

notify pgrst,'reload schema';
commit;
