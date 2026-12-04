alter table public.viae_promo_codes add column if not exists test_only boolean not null default false;
alter table public.viae_web_orders add column if not exists promo_id uuid references public.viae_promo_codes(id),add column if not exists promo_code text,add column if not exists promo_discount numeric not null default 0,add column if not exists subtotal numeric,add column if not exists quantity_discount numeric not null default 0,add column if not exists promo_expires_at timestamptz;
create or replace function public.create_viae_promoted_web_order(p_order jsonb,p_code text default null) returns public.viae_web_orders language plpgsql set search_path=public as $$
declare p public.viae_promo_codes%rowtype;o public.viae_web_orders%rowtype;sub numeric:=(p_order->>'subtotal')::numeric;q numeric:=(p_order->>'quantity_discount')::numeric;discount numeric:=0;php numeric:=0;uses int;personal int;fx numeric:=case when p_order->>'currency'='USD' then (p_order->>'php_per_usd')::numeric else 1 end;
begin
 if nullif(trim(p_code),'') is not null then
 if p_order->>'status'='quote_required' then raise exception 'Promo codes apply to digital checkout. Printed orders and reseller packages need a confirmed quote.';end if;
 select * into p from public.viae_promo_codes where code=upper(trim(p_code)) for update;
 if not found or not p.active or now()<p.starts_at or (p.ends_at is not null and now()>p.ends_at) or not('digital'=any(p.scopes)) or (p.test_only and not (p_order->>'test_mode')::boolean) then raise exception 'This promo code is invalid or expired.';end if;
 select coalesce(sum((v->>'pricePhp')::numeric*(v->>'quantity')::int),0) into php from jsonb_array_elements(p_order->'items') v;
 if php<p.minimum_spend_php then raise exception 'This code requires a minimum spend of PHP %.',p.minimum_spend_php;end if;
 select count(*),count(*) filter(where lower(email)=lower(p_order->>'email')) into uses,personal from public.viae_web_orders where promo_id=p.id and test_mode=(p_order->>'test_mode')::boolean and status not in ('cancelled','connection_check_unpaid') and (payment_accepted_at is not null or promo_expires_at>now());
 if (p.maximum_uses is not null and uses>=p.maximum_uses) or personal>=p.per_customer_limit then raise exception 'This promo code has reached its usage limit.';end if;
 discount:=case when p.discount_type='percent' then round(sub*p.discount_value/100,2) else round(p.discount_value/fx,2) end;
 if p.maximum_discount_php is not null then discount:=least(discount,round(p.maximum_discount_php/fx,2));end if;
 discount:=least(sub,discount);
 if discount<=q then p.id:=null;p.code:=null;discount:=0;end if;
 if sub-greatest(discount,q)<=0 then raise exception 'This promotion needs manual confirmation. Contact VIAE.';end if;
 end if;
 insert into public.viae_web_orders(id,business_id,buyer_key_hash,name,email,phone,market,currency,amount,php_per_usd,items,method,test_mode,status,checkout_consent,promo_id,promo_code,promo_discount,subtotal,quantity_discount,promo_expires_at)
 values((p_order->>'id')::uuid,(p_order->>'business_id')::uuid,p_order->>'buyer_key_hash',p_order->>'name',p_order->>'email',p_order->>'phone',p_order->>'market',p_order->>'currency',round(sub-greatest(discount,q),2),(p_order->>'php_per_usd')::numeric,p_order->'items',p_order->>'method',(p_order->>'test_mode')::boolean,p_order->>'status',p_order->'checkout_consent',p.id,p.code,discount,sub,q,case when p.id is not null then now()+interval '72 hours' end) returning * into o;
 return o;
end;$$;
revoke all on function public.create_viae_promoted_web_order(jsonb,text) from public,anon,authenticated;grant execute on function public.create_viae_promoted_web_order(jsonb,text) to service_role;
