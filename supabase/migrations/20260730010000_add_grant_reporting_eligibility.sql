alter table public.participants
add column if not exists include_in_grant_reporting boolean not null default true;

comment on column public.participants.include_in_grant_reporting is
  'Controls whether the participant is included in grant-specific reports and exports.';
