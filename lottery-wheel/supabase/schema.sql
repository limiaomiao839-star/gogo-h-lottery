create extension if not exists pgcrypto;

create table if not exists public.prizes (
  id text primary key,
  name text not null,
  stock integer not null default 0 check (stock >= 0),
  probability numeric not null default 0 check (probability >= 0),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  address text not null,
  ip text,
  user_agent text,
  device_fingerprint text,
  created_at timestamptz not null default now(),
  drawn boolean not null default true,
  prize_name text,
  shipped_status text not null default '未发放' check (shipped_status in ('未发放', '已发放'))
);

create table if not exists public.activity_settings (
  id text primary key default 'main',
  enabled boolean not null default true,
  draw_mode text not null default 'auto' check (draw_mode in ('auto', 'designated')),
  updated_at timestamptz not null default now()
);

create table if not exists public.designated_prizes (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  prize_id text not null references public.prizes(id),
  note text,
  created_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists prizes_set_updated_at on public.prizes;
create trigger prizes_set_updated_at
before update on public.prizes
for each row execute function public.set_updated_at();

drop trigger if exists activity_settings_set_updated_at on public.activity_settings;
create trigger activity_settings_set_updated_at
before update on public.activity_settings
for each row execute function public.set_updated_at();

insert into public.activity_settings (id, enabled, draw_mode)
values ('main', true, 'auto')
on conflict (id) do nothing;

insert into public.prizes (id, name, stock, probability, enabled)
values
  ('jd_99', '99京豆', 50, 35, true),
  ('jd_199', '199京豆', 30, 20, true),
  ('coupon_200', '200元优惠券', 20, 15, true),
  ('coupon_500', '500元优惠券', 10, 8, true),
  ('battery', '原装电池一块', 5, 3, true),
  ('feedback_300', '体验反馈礼300元', 6, 5, true),
  ('gift_3000', '3000元大礼包', 2, 1, true),
  ('again', '再来一次', 20, 13, true)
on conflict (id) do update set
  name = excluded.name,
  stock = excluded.stock,
  probability = excluded.probability,
  enabled = excluded.enabled,
  updated_at = now();

create or replace function public.lottery_take_prize(p_prize_id text)
returns public.prizes
language plpgsql
security definer
set search_path = public
as $$
declare
  prize_row public.prizes%rowtype;
begin
  select *
    into prize_row
  from public.prizes
  where id = p_prize_id
    and enabled = true
    and stock > 0
  for update;

  if not found then
    raise exception 'PRIZE_UNAVAILABLE';
  end if;

  update public.prizes
  set stock = stock - 1
  where id = prize_row.id and stock > 0;

  return prize_row;
end;
$$;

create or replace function public.lottery_pick_prize(p_exclude_again boolean default false)
returns public.prizes
language plpgsql
security definer
set search_path = public
as $$
declare
  total_weight numeric;
  cursor_weight numeric;
  running_weight numeric := 0;
  prize_row public.prizes%rowtype;
begin
  select coalesce(sum(probability), 0)
    into total_weight
  from public.prizes
  where enabled = true
    and stock > 0
    and probability > 0
    and (p_exclude_again = false or id <> 'again');

  if total_weight <= 0 then
    raise exception 'NO_PRIZE_AVAILABLE';
  end if;

  cursor_weight := random() * total_weight;

  for prize_row in
    select *
    from public.prizes
    where enabled = true
      and stock > 0
      and probability > 0
      and (p_exclude_again = false or id <> 'again')
    order by created_at asc, id asc
  loop
    running_weight := running_weight + prize_row.probability;
    if cursor_weight <= running_weight then
      return public.lottery_take_prize(prize_row.id);
    end if;
  end loop;

  raise exception 'NO_PRIZE_SELECTED';
end;
$$;

create or replace function public.lottery_participate(
  p_name text,
  p_phone text,
  p_address text,
  p_ip text,
  p_user_agent text,
  p_device_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_phone text := regexp_replace(coalesce(p_phone, ''), '\s+', '', 'g');
  existing_row public.participants%rowtype;
  setting_row public.activity_settings%rowtype;
  designated_row public.designated_prizes%rowtype;
  first_prize public.prizes%rowtype;
  second_prize public.prizes%rowtype;
  final_prize_name text;
  ip_recent_count integer;
  new_row public.participants%rowtype;
begin
  if char_length(trim(coalesce(p_name, ''))) < 1 then
    raise exception 'NAME_REQUIRED';
  end if;

  if normalized_phone !~ '^1[3-9][0-9]{9}$' then
    raise exception 'PHONE_INVALID';
  end if;

  if char_length(trim(coalesce(p_address, ''))) < 4 then
    raise exception 'ADDRESS_REQUIRED';
  end if;

  select *
    into existing_row
  from public.participants
  where phone = normalized_phone;

  if found then
    return jsonb_build_object(
      'alreadyParticipated', true,
      'participant', jsonb_build_object(
        'id', existing_row.id,
        'name', existing_row.name,
        'phone', existing_row.phone,
        'address', existing_row.address,
        'created_at', existing_row.created_at,
        'prize_name', existing_row.prize_name,
        'shipped_status', existing_row.shipped_status
      )
    );
  end if;

  select *
    into setting_row
  from public.activity_settings
  where id = 'main';

  if not found or setting_row.enabled = false then
    raise exception 'ACTIVITY_CLOSED';
  end if;

  if coalesce(p_device_fingerprint, '') <> '' and exists (
    select 1
    from public.participants
    where device_fingerprint = p_device_fingerprint
      and created_at > now() - interval '24 hours'
  ) then
    raise exception 'DEVICE_24H_LIMIT';
  end if;

  if coalesce(p_ip, '') <> '' then
    select count(*)
      into ip_recent_count
    from public.participants
    where ip = p_ip
      and created_at > now() - interval '10 minutes';

    if ip_recent_count >= 3 then
      raise exception 'IP_RATE_LIMIT';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('gogo_h_lottery_draw_lock'));

  if setting_row.draw_mode = 'designated' then
    select *
      into designated_row
    from public.designated_prizes
    where phone = normalized_phone;

    if not found then
      raise exception 'NEED_DESIGNATED_PRIZE';
    end if;

    first_prize := public.lottery_take_prize(designated_row.prize_id);
    final_prize_name := first_prize.name;
  else
    first_prize := public.lottery_pick_prize(false);
    final_prize_name := first_prize.name;

    if first_prize.id = 'again' then
      begin
        second_prize := public.lottery_pick_prize(true);
        final_prize_name := '再来一次 + ' || second_prize.name;
      exception
        when others then
          final_prize_name := first_prize.name;
      end;
    end if;
  end if;

  insert into public.participants (
    name,
    phone,
    address,
    ip,
    user_agent,
    device_fingerprint,
    drawn,
    prize_name,
    shipped_status
  )
  values (
    trim(p_name),
    normalized_phone,
    trim(p_address),
    p_ip,
    p_user_agent,
    p_device_fingerprint,
    true,
    final_prize_name,
    '未发放'
  )
  returning * into new_row;

  return jsonb_build_object(
    'alreadyParticipated', false,
    'participant', jsonb_build_object(
      'id', new_row.id,
      'name', new_row.name,
      'phone', new_row.phone,
      'address', new_row.address,
      'created_at', new_row.created_at,
      'prize_name', new_row.prize_name,
      'shipped_status', new_row.shipped_status
    )
  );
end;
$$;

alter table public.participants enable row level security;
alter table public.prizes enable row level security;
alter table public.activity_settings enable row level security;
alter table public.designated_prizes enable row level security;
