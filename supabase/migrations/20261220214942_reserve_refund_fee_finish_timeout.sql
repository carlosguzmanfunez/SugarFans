-- PostgREST's authenticated timeout is shorter than two full hold assessments
-- on a populated QA ledger. Finish the evidence/attribution transaction first;
-- release its hold through the EXISTING case action, in a separate supervised
-- request. No timeout setting, permission or release blocker is weakened.
begin;
do $patch$
declare d text;start_at int;end_at int;replacement text:=$a$
 select coalesce(jsonb_agg(incident.id),'[]'::jsonb) into closed_ids
 from public.finance_payout_holds held
 join public.finance_incidents incident on incident.code='PAYOUT_HOLD' and incident.reference=held.id::text
 join public.profiles owner_profile on owner_profile.id=held.user_id and owner_profile.creator_profile_id=t.creator_profile_id
 where held.reference='partial-refund/'||t.paypal_ref and held.kind='safety' and held.payout_id is null
  and not exists(select 1 from public.finance_hold_releases released where released.hold_id=held.id);
$a$;
begin
 d:=replace(pg_get_functiondef('public.reserve_refund_fee_finish(uuid,text,uuid,text)'::regprocedure),chr(13),'');
 start_at:=position(' -- Existing blockers and unrelated holds remain effective.' in d);
 end_at:=position(' result:=jsonb_build_object' in d);
 if start_at=0 or end_at<=start_at or position('''releasedHolds'',closed_ids' in d)=0 then raise exception 'reserve_refund_fee_finish changed';end if;
 d:=overlay(d placing replacement from start_at for end_at-start_at);
 execute replace(d,'''releasedHolds'',closed_ids','''holdCases'',closed_ids,''holdsReleased'',false');
end $patch$;
select pg_notify('pgrst','reload schema');
commit;
