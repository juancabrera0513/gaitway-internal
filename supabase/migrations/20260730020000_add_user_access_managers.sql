alter table public.profiles
add column if not exists can_manage_user_access boolean not null default false;

update public.profiles
set can_manage_user_access = true
where id in (
  'c1f27655-3796-4313-9236-5b7819cb24b0',
  'a9ebed00-ad15-47e3-aa27-aa4f6b8f91b6',
  'b7216b40-fa21-41b4-9cd5-35215f708413'
);

comment on column public.profiles.can_manage_user_access is
  'Allows the user to invite, revoke, and restore system login accounts through the protected Edge Function.';

create table if not exists public.user_access_managers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.user_access_managers enable row level security;

insert into public.user_access_managers (user_id)
values
  ('c1f27655-3796-4313-9236-5b7819cb24b0'),
  ('a9ebed00-ad15-47e3-aa27-aa4f6b8f91b6'),
  ('b7216b40-fa21-41b4-9cd5-35215f708413')
on conflict (user_id) do nothing;

comment on table public.user_access_managers is
  'Service-role-only allowlist for users permitted to administer Supabase Auth accounts.';

create or replace function public.protect_user_access_manager_flag()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.can_manage_user_access is distinct from old.can_manage_user_access
     and current_user not in ('postgres', 'service_role') then
    raise exception 'Only the system service may change user access manager permissions.';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_user_access_manager_flag on public.profiles;

create trigger protect_user_access_manager_flag
before update on public.profiles
for each row
execute function public.protect_user_access_manager_flag();
