-- Close only the settled cancellation case. A fan fee credit does not reinstate
-- payment for an unperformed creator service or make Fans Reserve cover it.
begin;
create function finance_private.reserve_refund_no_coverage() returns trigger language plpgsql set search_path='' as $$
begin
 if new.platform_covers and exists(select 1 from finance_private.reserve_refund_settlements s
  join public.reserve_refund_requests r on r.id=s.request_id where r.transaction_id=new.id or new.key='bonus:'||r.transaction_id::text) then
  raise exception 'Esta reserva cancelada no genera ganancias al creador. Cierra el ajuste de comisión sin asumir otra cobertura';end if;
 return new;end $$;
revoke all on function finance_private.reserve_refund_no_coverage() from public,anon,authenticated,service_role;
create trigger reserve_refund_no_coverage before update of platform_covers on public.transactions
 for each row execute function finance_private.reserve_refund_no_coverage();

-- Ensure any original referral source follows the cancellation too.
do $patch$
declare d text;anchor text:=' perform finance_private.sync_creator(t.creator_profile_id);';
begin
 d:=pg_get_functiondef('finance_private.reserve_refund_fee_sync(uuid)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'reserve_refund_fee_sync changed';end if;
 execute replace(d,anchor,$a$
 for x in select distinct creator_profile_id from public.transactions where kind='referral' and key='bonus:'||t.id::text loop
  perform finance_private.sync_creator(x.creator_profile_id);perform finance_private.review_changed(x.creator_profile_id);
 end loop;
 perform finance_private.sync_creator(t.creator_profile_id);$a$);
end $patch$;

create function public.reserve_refund_fee_finish(p_id uuid,p_expected text,p_key uuid,p_note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb;r public.reserve_refund_requests;t public.transactions;i public.finance_incidents;
 a public.finance_case_actions;h record;b jsonb;decision uuid;result jsonb;closed_ids jsonb:='[]';evidence text;
begin
 perform finance_private.assert_admin();perform finance_private.lock_book();
 if p_key is null or length(trim(coalesce(p_note,''))) not between 20 and 1000 then raise exception 'Explica el cierre del ajuste';end if;
 select * into a from public.finance_case_actions where request_key=p_key;
 if a.id is not null then
  if a.action<>'coverage' or a.result->>'fee_request' is distinct from p_id::text or a.expected_hash is distinct from p_expected or a.reason is distinct from trim(p_note) then
   raise exception 'Referencia de cierre reutilizada';end if;
  return jsonb_build_object('completed',true,'requestId',p_id,'decision',a.id);
 end if;
 v:=finance_private.reserve_refund_fee_basis(p_id);
 if p_expected is distinct from v->>'hash' then raise exception 'Los comprobantes cambiaron; consulta el ajuste otra vez';end if;
 if (v->>'pending')::numeric<>0 or not (v->>'enrolled')::boolean
  or exists(select 1 from finance_private.reserve_refund_parts where request_id=p_id and completed_at is null) then
  raise exception 'Todavía queda saldo o un envío por comprobar. Mantén la revisión';end if;
 select * into r from public.reserve_refund_requests where id=p_id;
 select * into t from public.transactions where id=r.transaction_id;
 evidence:='Reserva '||r.booking_id||'; cobro '||t.paypal_ref||'; comprobantes verificados en el resumen '||(v->>'hash')||'; total devuelto USD '||(v->>'refunded')||'; comisión retenida USD '||(v->>'feeRetained')||'.';
 if t.platform_covers or t.creator_refund_loss<>round(t.amount*t.creator_share,8)
  or (select pending_amount from finance_private.reserve_refund_settlements where request_id=r.id)<>0 then raise exception 'Falta cuadrar el saldo del creador y del fan';end if;
 select * into i from public.finance_incidents where code='DISPUTE_CASE' and reference=t.id::text order by first_seen_at desc limit 1;
 if i.id is null then raise exception 'Falta el expediente original de la devolución';end if;
 decision:=gen_random_uuid();
 -- Document attribution without calling the older binary coverage rule, which
 -- would restore creator gains whenever the responsible party is the fan.
 insert into public.finance_case_actions(id,request_key,incident_id,episode,action,party,category,evidence,reason,expected_hash,before_snapshot,result,created_by)
 values(decision,p_key,i.id,i.episode,'coverage','fan','human_input',v::text,trim(p_note),p_expected,
  finance_private.case_basis(i.id)||jsonb_build_object('settlement',v),jsonb_build_object('platform_covers',false,'assessment_hash',md5(finance_private.dispute_snapshot(t.id::text)::text),
   'fee_request',r.id,'policy','cancelled-service-no-creator-gain','external_charge',false),auth.uid());
 if i.state='open' then
  b:=finance_private.case_basis(i.id);
  perform public.finance_case_act(i.id,gen_random_uuid(),b->>'hash','close_review','fan','human_input',evidence,trim(p_note),null,null);
 end if;
 -- Existing blockers and unrelated holds remain effective. Failure rolls back
 -- the entire closure rather than releasing one part of an unresolved case.
 for h in select held.id,held.user_id,incident.id as incident_id from public.finance_payout_holds held
  join public.finance_incidents incident on incident.code='PAYOUT_HOLD' and incident.reference=held.id::text
  join public.profiles owner_profile on owner_profile.id=held.user_id and owner_profile.creator_profile_id=t.creator_profile_id
  where held.reference='partial-refund/'||t.paypal_ref and held.kind='safety' and held.payout_id is null
   and not exists(select 1 from public.finance_hold_releases released where released.hold_id=held.id) loop
  b:=finance_private.case_basis(h.incident_id);
  if not (b->'actions' ? 'release_hold') then raise exception 'El bloqueo tiene otra revisión pendiente: %',b->'source'->'blockers';end if;
  perform public.finance_case_act(h.incident_id,gen_random_uuid(),b->>'hash','release_hold','provider','provider_processing',evidence,trim(p_note),null,null);
  closed_ids:=closed_ids||to_jsonb(h.id);
 end loop;
 result:=jsonb_build_object('completed',true,'requestId',r.id,'refunded',v->'refunded','pending',0,'decision',decision,'releasedHolds',closed_ids);
 return result;
end $$;
revoke all on function public.reserve_refund_fee_finish(uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_refund_fee_finish(uuid,text,uuid,text) to authenticated;
do $patch$
declare d text;anchor text:=$a$'enrolled',exists(select 1 from finance_private.reserve_refund_settlements where request_id=r.id)$a$;
begin
 d:=pg_get_functiondef('finance_private.reserve_refund_fee_basis(uuid)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'reserve_refund_fee_basis changed';end if;
 execute replace(d,anchor,anchor||$a$,'closed',exists(select 1 from public.finance_case_actions a where a.result->>'fee_request'=r.id::text)$a$);
end $patch$;
select pg_notify('pgrst','reload schema');
commit;
