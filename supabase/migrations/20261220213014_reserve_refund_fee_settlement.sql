-- Supervised return of verified fee credits to the fan, on the ORIGINAL capture.
-- Sandbox only. No migration-time financial writes; each case must be enrolled
-- with a current preview and explicit administrative approval.
begin;
insert into public.finance_accounts(code,label) values('fan_refund_payable','Devoluciones pendientes a fans');

create table finance_private.reserve_refund_settlements(
 request_id uuid primary key references public.reserve_refund_requests(id),
 approved_by uuid not null references public.profiles(id),note text not null,
 basis jsonb not null,created_at timestamptz not null default now(),
 pending_amount numeric(12,2) not null default 0 check(pending_amount>=0),
 revision bigint not null default 0,last_snapshot jsonb not null default '{}'
);
create table finance_private.reserve_refund_parts(
 id uuid primary key,request_id uuid not null references finance_private.reserve_refund_settlements(request_id),
 amount numeric(12,2) not null check(amount>0),expected_hash text not null,basis jsonb not null,
 approved_by uuid not null references public.profiles(id),note text not null,
 created_at timestamptz not null default now(),started_at timestamptz,refund_id text unique,completed_at timestamptz
);
create index reserve_refund_parts_request on finance_private.reserve_refund_parts(request_id,created_at,id);
create unique index reserve_refund_one_pending_part on finance_private.reserve_refund_parts(request_id) where completed_at is null;
alter table finance_private.reserve_refund_settlements enable row level security;
alter table finance_private.reserve_refund_parts enable row level security;
revoke all on finance_private.reserve_refund_settlements,finance_private.reserve_refund_parts from public,anon,authenticated,service_role;

create function finance_private.reserve_refund_fee_basis(p_id uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare r public.reserve_refund_requests;t public.transactions;c finance_private.collection_receipts;
 original_ref text;v jsonb;receipts jsonb;v_total numeric;v_fees numeric;v_pending numeric;v_parts jsonb;
begin
 select * into r from public.reserve_refund_requests where id=p_id;
 select * into t from public.transactions where id=r.transaction_id;
 if r.id is null or r.state<>'completed' or r.reason<>'voluntary' or r.creator_fault or r.service_fee<=0
  or t.kind<>'vip' or t.status<>'paid' or t.platform_covers or t.collection_fee_status<>'verified'
  or t.gateway_fee is null or r.amount<>round(t.amount-t.gateway_fee-r.service_fee,2)
  or exists(select 1 from public.credit_grants where booking_id=r.booking_id) then
  raise exception 'Este caso no permite devolver una comisión por cancelación anticipada';end if;
 if (select count(*) from finance_private.collection_receipts where reference=t.paypal_ref and kind='capture')<>1 then
  raise exception 'Falta el comprobante único del cobro original';end if;
 select * into c from finance_private.collection_receipts where reference=t.paypal_ref and kind='capture';
 if c.environment<>'sandbox' or c.id is distinct from t.collection_fee_receipt or c.gross<>t.amount or c.fee<>t.gateway_fee then
  raise exception 'Solo se permite un cobro Sandbox con costo comprobado';end if;
 select refund_id into original_ref from public.reserve_refund_attempts where request_id=r.id;
 if original_ref is null or not exists(select 1 from finance_private.refund_receipts x where x.payment_ref=t.paypal_ref
  and x.environment=c.environment and x.sender=c.sender and x.refund_id=original_ref and x.amount=r.amount) then
  raise exception 'Falta el comprobante de la devolución inicial';end if;
 if exists(select 1 from finance_private.refund_receipts x where x.payment_ref=t.paypal_ref
  and ((x.environment,x.sender) is distinct from (c.environment,c.sender) or
   (x.refund_id<>original_ref and not exists(select 1 from finance_private.reserve_refund_parts part where part.request_id=r.id
     and part.amount=x.amount and (part.refund_id=x.refund_id or
      (part.started_at is not null and x.proof#>>'{refund,custom_id}'='reserve-fee-'||part.id::text)))))) then
  raise exception 'Hay un comprobante ajeno al ajuste aprobado; conserva la revisión';end if;
 select sum(amount),sum(fee_returned),jsonb_agg(jsonb_build_object('id',refund_id,'amount',amount,'fee',fee_returned) order by refund_id)
  into v_total,v_fees,receipts from finance_private.refund_receipts where payment_ref=t.paypal_ref and environment=c.environment and sender=c.sender;
 if v_total is distinct from t.refunded_amount or v_fees is distinct from t.refunded_gateway_fee
  or v_total>t.amount or v_fees>t.gateway_fee then raise exception 'Los comprobantes y la reserva todavía no coinciden';end if;
 v_pending:=round(t.amount-r.service_fee-(t.gateway_fee-v_fees)-v_total,2);
 if v_pending<0 then raise exception 'Hay una devolución superior a lo debido; requiere revisión';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount,'refundId',refund_id,'started',started_at is not null,
  'completed',completed_at is not null) order by created_at,id),'[]') into v_parts from finance_private.reserve_refund_parts where request_id=r.id;
 v:=jsonb_build_object('requestId',r.id,'bookingId',r.booking_id,'transactionId',t.id,'capture',t.paypal_ref,
  'environment',c.environment,'sender',c.sender,'paid',t.amount,'originalFee',t.gateway_fee,'serviceFee',r.service_fee,
  'refunded',v_total,'feeReturned',v_fees,'feeRetained',t.gateway_fee-v_fees,'pending',v_pending,'receipts',receipts);
 return v||jsonb_build_object('hash',md5(v::text),'parts',v_parts,
  'enrolled',exists(select 1 from finance_private.reserve_refund_settlements where request_id=r.id));
end $$;
revoke all on function finance_private.reserve_refund_fee_basis(uuid) from public,anon,authenticated,service_role;

-- Records only the CHANGE in the remaining liability, once per revision.
-- Creator gains from this cancelled service are zero: returned fees belong to
-- the fan, never to a new creator sale or a silently changed original share.
create function finance_private.reserve_refund_fee_sync(p_id uuid) returns void
language plpgsql set search_path='' as $$
declare s finance_private.reserve_refund_settlements;r public.reserve_refund_requests;t public.transactions;
 v jsonb;delta numeric;x record;rev bigint;
begin
 perform finance_private.lock_book();
 select * into s from finance_private.reserve_refund_settlements where request_id=p_id for update;
 if s.request_id is null then return;end if;
 v:=finance_private.reserve_refund_fee_basis(p_id);
 select * into r from public.reserve_refund_requests where id=p_id;
 select * into t from public.transactions where id=r.transaction_id;
 for x in select part.id,receipt.refund_id from finance_private.reserve_refund_parts part
  join finance_private.refund_receipts receipt on receipt.payment_ref=t.paypal_ref and receipt.amount=part.amount
   and receipt.environment=v->>'environment' and receipt.sender=v->>'sender'
   and (part.refund_id=receipt.refund_id or (part.started_at is not null and receipt.proof#>>'{refund,custom_id}'='reserve-fee-'||part.id::text))
  where part.request_id=r.id and part.completed_at is null loop
  update finance_private.reserve_refund_parts set refund_id=x.refund_id,completed_at=now() where id=x.id;
 end loop;
 update public.transactions set creator_refund_loss=round(amount*creator_share,8) where id=t.id
  and creator_refund_loss<>round(amount*creator_share,8);
 update public.transactions set creator_refund_loss=round(amount*creator_share,8),refunded_amount=amount
  where kind='referral' and key='bonus:'||t.id::text and creator_refund_loss<>round(amount*creator_share,8);
 perform finance_private.sync_creator(t.creator_profile_id);
 perform finance_private.review_changed(t.creator_profile_id);
 delta:=(v->>'pending')::numeric-s.pending_amount;
 if delta<>0 then
  rev:=s.revision+1;
  perform finance_private.post('reserve-fee/'||r.id||'/'||rev,t.creator_profile_id,
   case when delta>0 then 'operating_clearing' else 'fan_refund_payable' end,
   case when delta>0 then 'fan_refund_payable' else 'operating_clearing' end,
   abs(delta),'reserve_refund_fee_balance',t.id::text,v);
  update finance_private.reserve_refund_settlements set pending_amount=(v->>'pending')::numeric,revision=rev,last_snapshot=v where request_id=r.id;
 end if;
 update public.vip_bookings set details=jsonb_set(details,'{refundRequest}',coalesce(details->'refundRequest','{}'::jsonb)||
  jsonb_build_object('id',r.id,'state','completed','reason',r.reason,'refundedTotal',(v->>'refunded')::numeric,
   'feeBalancePending',(v->>'pending')::numeric,'feeReturned',(v->>'feeReturned')::numeric,
   'feeRetained',(v->>'feeRetained')::numeric,'serviceFee',r.service_fee),true) where id=r.booking_id;
end $$;
revoke all on function finance_private.reserve_refund_fee_sync(uuid) from public,anon,authenticated,service_role;
create function finance_private.reserve_refund_fee_on_tx() returns trigger language plpgsql security definer set search_path='' as $$
declare x record;begin
 for x in select s.request_id from finance_private.reserve_refund_settlements s join public.reserve_refund_requests r on r.id=s.request_id
  where r.transaction_id=new.id loop perform finance_private.reserve_refund_fee_sync(x.request_id);end loop;
 return new;end $$;
revoke all on function finance_private.reserve_refund_fee_on_tx() from public,anon,authenticated,service_role;
create trigger reserve_refund_fee_on_tx after update of refunded_amount,refunded_gateway_fee on public.transactions
 for each row execute function finance_private.reserve_refund_fee_on_tx();

create function public.reserve_refund_fee_preview(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform finance_private.assert_admin();return finance_private.reserve_refund_fee_basis(p_id);end $$;
create function public.reserve_refund_fee_approve(p_id uuid,p_expected text,p_key uuid,p_note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb;part finance_private.reserve_refund_parts;
begin
 perform finance_private.assert_admin();perform finance_private.lock_book();
 if p_key is null or length(trim(coalesce(p_note,''))) not between 20 and 1000 then raise exception 'Explica el ajuste al fan antes de aprobarlo';end if;
 select * into part from finance_private.reserve_refund_parts where id=p_key;
 if part.id is not null then
  if (part.request_id,part.expected_hash,part.note,part.approved_by) is distinct from (p_id,p_expected,trim(p_note),auth.uid()) then raise exception 'Referencia de aprobación reutilizada';end if;
  return jsonb_build_object('partId',part.id,'amount',part.amount);
 end if;
 v:=finance_private.reserve_refund_fee_basis(p_id);
 if p_expected is distinct from v->>'hash' then raise exception 'La devolución cambió; consulta sus comprobantes otra vez';end if;
 if (v->>'pending')::numeric<=0 then raise exception 'No hay saldo pendiente para el fan';end if;
 if exists(select 1 from finance_private.reserve_refund_parts where request_id=p_id and completed_at is null) then
  raise exception 'Ya hay un complemento pendiente. Comprueba su resultado antes de preparar otro';end if;
 if (select count(*) from finance_private.reserve_refund_parts where request_id=p_id)>=8 then raise exception 'El ajuste agotó su límite seguro; requiere revisión';end if;
 insert into finance_private.reserve_refund_settlements(request_id,approved_by,note,basis)
  values(p_id,auth.uid(),trim(p_note),v) on conflict do nothing;
 perform finance_private.reserve_refund_fee_sync(p_id);
 insert into finance_private.reserve_refund_parts(id,request_id,amount,expected_hash,basis,approved_by,note)
  values(p_key,p_id,(v->>'pending')::numeric,p_expected,v,auth.uid(),trim(p_note));
 return jsonb_build_object('partId',p_key,'amount',(v->>'pending')::numeric);
end $$;

create function public.reserve_refund_fee_send_prepare(p_part uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare part finance_private.reserve_refund_parts;v jsonb;
begin
 perform finance_private.assert_admin();select * into part from finance_private.reserve_refund_parts where id=p_part;
 if part.id is null then raise exception 'Primero revisa y aprueba el complemento';end if;
 v:=finance_private.reserve_refund_fee_basis(part.request_id);
 if part.started_at is null and part.expected_hash is distinct from v->>'hash' then raise exception 'El importe aprobado cambió; conserva la revisión';end if;
 return jsonb_build_object('capture',v->>'capture','environment',v->>'environment','sender',v->>'sender','amount',part.amount,'state',case when part.completed_at is not null then 'completed' else 'approved' end,
  'refundId',part.refund_id,'requestKey','reserve-fee-'||part.id::text,'customId','reserve-fee-'||part.id::text);
end $$;
create function public.reserve_refund_fee_claim(p_part uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare part finance_private.reserve_refund_parts;v jsonb;
begin
 perform finance_private.assert_admin();perform finance_private.lock_book();
 select * into part from finance_private.reserve_refund_parts where id=p_part for update;
 if part.id is null then raise exception 'Complemento no aprobado';end if;
 v:=finance_private.reserve_refund_fee_basis(part.request_id);
 if part.started_at is null then
  if part.expected_hash is distinct from v->>'hash' or part.amount<>(v->>'pending')::numeric then
   raise exception 'El saldo cambió antes de enviar; conserva la revisión';end if;
  update finance_private.reserve_refund_parts set started_at=now() where id=part.id;
  return jsonb_build_object('send',true);
 end if;
 return jsonb_build_object('send',false,'refundId',part.refund_id);
end $$;
create function public.reserve_refund_fee_sent(p_part uuid,p_ref text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform finance_private.lock_book();
 if coalesce(p_ref,'') !~ '^[A-Za-z0-9-]{1,255}$' then raise exception 'Referencia de devolución inválida';end if;
 update finance_private.reserve_refund_parts set refund_id=p_ref where id=p_part and started_at is not null
  and (refund_id is null or refund_id=p_ref);
 if not found then raise exception 'El complemento no corresponde al envío guardado';end if;
end $$;

revoke all on function public.reserve_refund_fee_preview(uuid),public.reserve_refund_fee_approve(uuid,text,uuid,text),
 public.reserve_refund_fee_send_prepare(uuid),public.reserve_refund_fee_claim(uuid),public.reserve_refund_fee_sent(uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.reserve_refund_fee_preview(uuid),public.reserve_refund_fee_approve(uuid,text,uuid,text),
 public.reserve_refund_fee_send_prepare(uuid),public.reserve_refund_fee_claim(uuid) to authenticated;
grant execute on function public.reserve_refund_fee_sent(uuid,text) to service_role;

-- Neither a case closure nor a payout hold release may bypass the unpaid fan.
do $patch$
declare d text;anchor text:='return v;';
begin
 d:=pg_get_functiondef('finance_private.hold_blockers(uuid,uuid)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'hold_blockers changed; patch not applied';end if;
 execute replace(d,anchor,$a$
 if exists(select 1 from finance_private.reserve_refund_settlements fee_settlement join public.reserve_refund_requests fee_request on fee_request.id=fee_settlement.request_id
  join public.transactions fee_tx on fee_tx.id=fee_request.transaction_id join public.profiles fee_profile on fee_profile.creator_profile_id=fee_tx.creator_profile_id
  where fee_profile.id=p_user and (fee_settlement.pending_amount>0 or exists(select 1 from finance_private.reserve_refund_parts fee_part where fee_part.request_id=fee_request.id and fee_part.completed_at is null))) then
  v:=v||'"REFUND_FEE_PENDING"'::jsonb;end if;
 return v;$a$);
 d:=pg_get_functiondef('finance_private.case_basis(uuid)'::regprocedure);
 anchor:=$a$ v:=jsonb_build_object('incident',i.id$a$;
 if position(anchor in d)=0 then raise exception 'case_basis changed; patch not applied';end if;
 execute replace(d,anchor,$a$
 if i.code='DISPUTE_CASE' and exists(select 1 from finance_private.reserve_refund_settlements fee_settlement
  join public.reserve_refund_requests fee_request on fee_request.id=fee_settlement.request_id where fee_request.transaction_id::text=i.reference and
   (fee_settlement.pending_amount>0 or exists(select 1 from finance_private.reserve_refund_parts fee_part where fee_part.request_id=fee_request.id and fee_part.completed_at is null))) then
  v_actions:=v_actions-'close_review';v_blockers:=v_blockers||'"REFUND_FEE_PENDING"'::jsonb;end if;
 v:=jsonb_build_object('incident',i.id$a$);
end $patch$;

-- A single case summary for admin, creator and owning fan; no additional sale.
do $patch$
declare d text;old text:=$a$'feePending',r.creator_fault and r.state='completed' and t.collection_fee_status<>'verified'$a$;
begin
 d:=pg_get_functiondef('public.reserve_refund_list()'::regprocedure);
 if position(old in d)=0 then raise exception 'reserve_refund_list changed; patch not applied';end if;
 execute replace(d,old,old||$a$,'refundedTotal',t.refunded_amount,'feeReturned',t.refunded_gateway_fee,
 'feeRetained',greatest(0,coalesce(t.gateway_fee,0)-t.refunded_gateway_fee),'serviceFee',r.service_fee,
 'feeBalancePending',(select s.pending_amount from finance_private.reserve_refund_settlements s where s.request_id=r.id),
 'feeParts',coalesce((select jsonb_agg(jsonb_build_object('id',part.id,'amount',part.amount,'refundId',part.refund_id,
  'completed',part.completed_at is not null) order by part.created_at,part.id) from finance_private.reserve_refund_parts part where part.request_id=r.id),'[]'::jsonb)$a$);
end $patch$;
commit;
