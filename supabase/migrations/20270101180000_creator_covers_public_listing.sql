-- Keep the batch cover endpoint on the same visibility contract as discovery.
-- QA restoration first applied on 2027-01-01; this source migration has not been
-- deployed to production. The original dual-account migration is unchanged.
create or replace function public.creator_covers()
returns table (id text, cover text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, p.cover
  from public.public_creators() c
  join public.profiles p on p.creator_profile_id = c.id
  where p.role = 'creator' and p.cover <> '';
$$;

revoke all on function public.creator_covers() from public;
grant execute on function public.creator_covers() to anon, authenticated;
