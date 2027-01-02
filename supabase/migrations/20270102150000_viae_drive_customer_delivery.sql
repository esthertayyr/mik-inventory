-- Customer links point at a Drive file. Existing links keep their stored copy (drive_file_id stays null).
alter table public.viae_customer_downloads add column if not exists drive_file_id text;
comment on column public.viae_customer_downloads.drive_file_id is
  'Private Google Drive file served through viae-customer-download. Null for links created before the Drive move.';

alter table public.viae_web_orders
  add column if not exists delivery_revision integer not null default 0,
  add column if not exists delivery_log jsonb not null default '[]'::jsonb;

-- Cancels an order's old links and queues one new delivery email. All or nothing, one caller at a time.
create or replace function public.restart_viae_delivery(p_order uuid, p_user uuid, p_revision integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order public.viae_web_orders%rowtype;
begin
  select * into v_order from public.viae_web_orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.payment_accepted_at is null or v_order.status not in ('paid', 'receipt_accepted', 'delivered') then
    raise exception 'Payment has not been accepted';
  end if;
  if v_order.delivery_revision <> p_revision then raise exception 'This order was already resent. Refresh and check again.'; end if;
  if v_order.email_id is null and not exists (select 1 from public.viae_email_jobs where kind = 'customer_order' and reference_id = p_order and status = 'failed') then
    raise exception 'The files have not been emailed yet. Delivery is still in progress.';
  end if;

  if exists (select 1 from public.viae_email_jobs where kind = 'customer_order' and reference_id = p_order and status = 'processing' and locked_until > now()) then
    raise exception 'An email for this order is being sent. Try again in a few minutes.';
  end if;

  update public.viae_customer_downloads set revoked_at = now() where web_order_id = p_order and revoked_at is null;
  update public.viae_web_orders set delivery = null, email_id = null, delivery_revision = delivery_revision + 1,
    delivery_log = delivery_log || jsonb_build_array(jsonb_build_object('action', 'resend', 'by', p_user, 'at', now(), 'revision', p_revision + 1))
    where id = p_order;
  update public.viae_email_jobs set status = 'retry', attempts = 0, last_error = null, locked_until = null,
    next_attempt_at = now(), updated_at = now() where kind = 'customer_order' and reference_id = p_order;
  if not found then
    insert into public.viae_email_jobs (business_id, kind, reference_id) values (v_order.business_id, 'customer_order', p_order);
  end if;
  return p_revision + 1;
end $$;
revoke all on function public.restart_viae_delivery(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.restart_viae_delivery(uuid, uuid, integer) to service_role;
