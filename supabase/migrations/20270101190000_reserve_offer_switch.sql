-- Reversible product scope. Defaults OFF: applying this migration alone does not
-- change the current offer. QA may enable it explicitly; production is unchanged.
create schema if not exists reserve_private;
revoke all on schema reserve_private from public, anon, authenticated;
create table reserve_private.offer_policy (
  singleton boolean primary key default true check (singleton),
  calls_only boolean not null default false
);
alter table reserve_private.offer_policy enable row level security;
revoke all on reserve_private.offer_policy from public, anon, authenticated;
insert into reserve_private.offer_policy(singleton,calls_only) values(true,false);

create function reserve_private.is_call_offer(p_type text,p_duration integer,p_details jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_type='video-call' and p_duration>0
    and coalesce(p_details->>'modality','virtual')='virtual'
    and coalesce(p_details->>'format','private')='private'
    and coalesce(p_details->'maxParticipants','1'::jsonb)='1'::jsonb
    and coalesce(p_details->'locationTypes','["online"]'::jsonb)='["online"]'::jsonb,false);
$$;
revoke all on function reserve_private.is_call_offer(text,integer,jsonb) from public,anon,authenticated;

create function reserve_private.guard_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not (select calls_only from reserve_private.offer_policy where singleton) then return new; end if;
  if tg_table_name='vip_experiences' then
    if new.active and not reserve_private.is_call_offer(new.type,new.duration_minutes,new.details) then
      raise exception 'Por ahora solo están disponibles las videollamadas 1:1.';
    end if;
  else
    if coalesce(new.details->>'modality','virtual')<>'virtual'
      or coalesce(new.details->'participants','1'::jsonb)<>'1'::jsonb
      or coalesce(new.details->>'kind','')='event'
      or coalesce(new.duration_minutes,0)<=0 then
      raise exception 'Por ahora solo están disponibles las videollamadas 1:1.';
    end if;
    if new.experience_id='custom' then
      if coalesce(new.details->>'kind','')<>'custom'
        or coalesce(new.details->>'locationType','online')<>'online' then
        raise exception 'La propuesta debe ser una videollamada 1:1.';
      end if;
    elsif not exists(select 1 from public.vip_experiences e where e.id=new.experience_id
      and e.creator_profile_id=new.creator_profile_id
      and reserve_private.is_call_offer(e.type,e.duration_minutes,e.details)) then
      raise exception 'Este formato de Reserve está apagado por ahora.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function reserve_private.guard_offer() from public,anon,authenticated;
create trigger a00_reserve_offer_policy before insert or update on public.vip_experiences
  for each row execute function reserve_private.guard_offer();
-- Existing bookings remain payable/cancellable/refundable under their original
-- terms; the switch only prevents creation of additional disabled-format bookings.
create trigger a00_reserve_offer_policy before insert on public.vip_bookings
  for each row execute function reserve_private.guard_offer();

-- Snapshot the installed catalogue before adding the switch. QA and production
-- may have different migration histories; OFF must restore each one's own rules.
do $$
declare original_definition text;
begin
  select pg_get_functiondef('public.reserve_experience_category_types(text)'::regprocedure)
    into original_definition;
  if position('FUNCTION public.reserve_experience_category_types(' in original_definition)=0 then
    raise exception 'No se pudo conservar el catálogo actual';
  end if;
  execute replace(original_definition,'FUNCTION public.reserve_experience_category_types(',
    'FUNCTION reserve_private.category_types_catalog(');
end;
$$;
revoke all on function reserve_private.category_types_catalog(text) from public,anon,authenticated;

-- All creator categories can offer the single call product during the pilot.
create or replace function public.reserve_experience_category_types(p_category text)
returns text[] language sql stable security definer set search_path = '' as $$
  select case when (select calls_only from reserve_private.offer_policy where singleton)
    and p_category in ('modelaje-glamour','fitness','cocina','musica','gaming','arte','belleza','lifestyle','educacion')
    then array['video-call'] else reserve_private.category_types_catalog(p_category) end;
$$;
revoke all on function public.reserve_experience_category_types(text) from public;
grant execute on function public.reserve_experience_category_types(text) to anon,authenticated;
