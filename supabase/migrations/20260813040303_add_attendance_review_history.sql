alter table public.attendance_records
add column if not exists entry_source text;

do $$
begin
  if exists (
    select 1
    from pg_trigger
    where tgname = 'set_attendance_records_updated_at'
      and tgrelid = 'public.attendance_records'::regclass
      and not tgisinternal
  ) then
    alter table public.attendance_records
    disable trigger set_attendance_records_updated_at;
  end if;
end;
$$;

update public.attendance_records
set entry_source = case
  when clock_session_id is not null then 'clock'
  when manually_adjusted
    and clock_in_at is not null
    and clock_out_at is not null then 'manual'
  else 'system'
end
where entry_source is null;

alter table public.attendance_records
alter column entry_source set default 'system',
alter column entry_source set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attendance_records_entry_source_check'
  ) then
    alter table public.attendance_records
    add constraint attendance_records_entry_source_check
    check (entry_source in ('clock', 'manual', 'system'));
  end if;
end;
$$;

alter table public.attendance_records
add column if not exists reviewed_at timestamptz,
add column if not exists reviewed_by uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attendance_records_reviewed_by_fkey'
  ) then
    alter table public.attendance_records
    add constraint attendance_records_reviewed_by_fkey
    foreign key (reviewed_by)
    references public.profiles(id)
    on delete set null;
  end if;
end;
$$;

comment on column public.attendance_records.entry_source is
  'Origin of the attendance row: clock, manual, or system.';

comment on column public.attendance_records.reviewed_at is
  'Most recent time staff reviewed this attendance or its service-hour classification.';

comment on column public.attendance_records.reviewed_by is
  'Staff user who most recently reviewed this attendance or its service-hour classification.';

create or replace function public.prevent_overlapping_manual_attendance()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.entry_source <> 'manual'
     or new.clock_in_at is null
     or new.clock_out_at is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.participant_id is not distinct from old.participant_id
     and new.clock_in_at is not distinct from old.clock_in_at
     and new.clock_out_at is not distinct from old.clock_out_at
     and new.entry_source is not distinct from old.entry_source then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.participant_id::text, 0));

  if exists (
    select 1
    from public.attendance_records as existing
    where existing.participant_id = new.participant_id
      and existing.id is distinct from new.id
      and existing.clock_in_at is not null
      and existing.clock_out_at is not null
      and existing.clock_in_at < new.clock_out_at
      and existing.clock_out_at > new.clock_in_at
  ) then
    raise exception 'Attendance overlaps an existing attendance record. Review the existing record instead.'
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_overlapping_attendance
on public.attendance_records;

drop trigger if exists prevent_overlapping_manual_attendance
on public.attendance_records;

create trigger prevent_overlapping_manual_attendance
before insert or update of participant_id, clock_in_at, clock_out_at, entry_source
on public.attendance_records
for each row
execute function public.prevent_overlapping_manual_attendance();

revoke all on function public.prevent_overlapping_manual_attendance()
from public, anon, authenticated;

create table if not exists public.attendance_time_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid references public.attendance_records(id) on delete set null,
  clock_session_id uuid references public.participant_clock_sessions(id) on delete set null,
  participant_id uuid references public.participants(id) on delete set null,
  attendance_date date,
  previous_clock_in_at timestamptz,
  new_clock_in_at timestamptz,
  previous_clock_out_at timestamptz,
  new_clock_out_at timestamptz,
  reason text not null,
  corrected_by uuid references public.profiles(id) on delete set null,
  is_legacy boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists attendance_time_corrections_attendance_record_idx
on public.attendance_time_corrections(attendance_record_id, created_at desc);

create index if not exists attendance_time_corrections_clock_session_idx
on public.attendance_time_corrections(clock_session_id, created_at desc);

alter table public.attendance_time_corrections enable row level security;

revoke all on table public.attendance_time_corrections from public, anon;
grant select, insert on table public.attendance_time_corrections to authenticated;

drop policy if exists "Staff can view attendance time corrections"
on public.attendance_time_corrections;

create policy "Staff can view attendance time corrections"
on public.attendance_time_corrections
for select
to authenticated
using (public.is_staff_or_admin());

drop policy if exists "Staff can create attendance time corrections"
on public.attendance_time_corrections;

create policy "Staff can create attendance time corrections"
on public.attendance_time_corrections
for insert
to authenticated
with check (public.is_staff_or_admin());

comment on table public.attendance_time_corrections is
  'Immutable audit history for every confirmed clock-in or clock-out correction.';

create table if not exists public.attendance_audit_events (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid not null,
  participant_id uuid references public.participants(id) on delete set null,
  attendance_date date,
  event_type text not null,
  reason text not null,
  performed_by uuid references public.profiles(id) on delete set null,
  record_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  constraint attendance_audit_events_type_check
    check (event_type in ('record_removed', 'legacy_cleanup'))
);

create index if not exists attendance_audit_events_record_idx
on public.attendance_audit_events(attendance_record_id, created_at desc);

alter table public.attendance_audit_events enable row level security;

revoke all on table public.attendance_audit_events from public, anon;
grant select, insert on table public.attendance_audit_events to authenticated;

drop policy if exists "Staff can view attendance audit events"
on public.attendance_audit_events;

create policy "Staff can view attendance audit events"
on public.attendance_audit_events
for select
to authenticated
using (public.is_staff_or_admin());

drop policy if exists "Staff can create attendance audit events"
on public.attendance_audit_events;

create policy "Staff can create attendance audit events"
on public.attendance_audit_events
for insert
to authenticated
with check (public.is_staff_or_admin());

comment on table public.attendance_audit_events is
  'Immutable snapshots and reasons for attendance removals and one-time data corrections.';

create or replace function public.update_attendance_record_with_audit(
  p_attendance_record_id uuid,
  p_clock_in_at timestamptz,
  p_clock_out_at timestamptz,
  p_happy_score_in integer,
  p_happy_score_out integer,
  p_status text,
  p_manual_schedule_name text,
  p_reason text,
  p_mark_manual_entry boolean default false,
  p_update_schedule_metadata boolean default false,
  p_scheduled_start_at timestamptz default null,
  p_scheduled_end_at timestamptz default null,
  p_arrival_delta_minutes integer default null,
  p_grace_period_minutes integer default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  previous_record public.attendance_records%rowtype;
  time_changed boolean;
  actor_id uuid := auth.uid();
begin
  if not coalesce(public.is_staff_or_admin(), false) then
    raise exception 'Only staff may update attendance records.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A review or correction reason is required.'
      using errcode = '22023';
  end if;

  if p_clock_out_at is not null and p_clock_in_at is null then
    raise exception 'Clock in is required when clock out is present.'
      using errcode = '22023';
  end if;

  if p_clock_in_at is not null
     and p_clock_out_at is not null
     and p_clock_out_at <= p_clock_in_at then
    raise exception 'Clock out must be after clock in.'
      using errcode = '22023';
  end if;

  select *
  into previous_record
  from public.attendance_records
  where id = p_attendance_record_id
  for update;

  if not found then
    raise exception 'Attendance record was not found.'
      using errcode = 'P0002';
  end if;

  time_changed :=
    previous_record.clock_in_at is distinct from p_clock_in_at
    or previous_record.clock_out_at is distinct from p_clock_out_at;

  update public.attendance_records
  set
    clock_in_at = p_clock_in_at,
    clock_out_at = p_clock_out_at,
    happy_score_in = p_happy_score_in,
    happy_score_out = p_happy_score_out,
    status = p_status::public.attendance_status,
    manual_schedule_name = p_manual_schedule_name,
    clock_status = (
      case
        when p_clock_in_at is null then 'not_started'
        when p_clock_out_at is null then 'clocked_in'
        else 'clocked_out'
      end
    )::public.clock_status,
    scheduled_start_at = case
      when p_update_schedule_metadata then p_scheduled_start_at
      else scheduled_start_at
    end,
    scheduled_end_at = case
      when p_update_schedule_metadata then p_scheduled_end_at
      else scheduled_end_at
    end,
    arrival_delta_minutes = case
      when p_update_schedule_metadata then p_arrival_delta_minutes
      else arrival_delta_minutes
    end,
    grace_period_minutes = case
      when p_update_schedule_metadata then p_grace_period_minutes
      else grace_period_minutes
    end,
    entry_source = case
      when p_mark_manual_entry then 'manual'
      else entry_source
    end,
    reviewed_at = now(),
    reviewed_by = actor_id,
    updated_by = actor_id,
    manually_adjusted =
      coalesce(manually_adjusted, false) or time_changed or p_mark_manual_entry,
    adjustment_reason = trim(p_reason)
  where id = p_attendance_record_id;

  if time_changed and not (
    p_mark_manual_entry
    and previous_record.clock_in_at is null
    and previous_record.clock_out_at is null
  ) then
    insert into public.attendance_time_corrections (
      attendance_record_id,
      clock_session_id,
      participant_id,
      attendance_date,
      previous_clock_in_at,
      new_clock_in_at,
      previous_clock_out_at,
      new_clock_out_at,
      reason,
      corrected_by
    )
    values (
      previous_record.id,
      previous_record.clock_session_id,
      previous_record.participant_id,
      previous_record.attendance_date,
      previous_record.clock_in_at,
      p_clock_in_at,
      previous_record.clock_out_at,
      p_clock_out_at,
      trim(p_reason),
      actor_id
    );
  end if;

  return previous_record.id;
end;
$$;

revoke all on function public.update_attendance_record_with_audit(
  uuid,
  timestamptz,
  timestamptz,
  integer,
  integer,
  text,
  text,
  text,
  boolean,
  boolean,
  timestamptz,
  timestamptz,
  integer,
  integer
) from public, anon;

grant execute on function public.update_attendance_record_with_audit(
  uuid,
  timestamptz,
  timestamptz,
  integer,
  integer,
  text,
  text,
  text,
  boolean,
  boolean,
  timestamptz,
  timestamptz,
  integer,
  integer
) to authenticated;

create or replace function public.remove_attendance_record_with_audit(
  p_attendance_record_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  record_to_remove public.attendance_records%rowtype;
  deleted_record_id uuid;
begin
  if not coalesce(public.is_staff_or_admin(), false) then
    raise exception 'Only staff may remove attendance records.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A removal reason is required.'
      using errcode = '22023';
  end if;

  select *
  into record_to_remove
  from public.attendance_records
  where id = p_attendance_record_id
  for update;

  if not found then
    raise exception 'Attendance record was not found or was already removed.'
      using errcode = 'P0002';
  end if;

  insert into public.attendance_audit_events (
    attendance_record_id,
    participant_id,
    attendance_date,
    event_type,
    reason,
    performed_by,
    record_snapshot
  )
  values (
    record_to_remove.id,
    record_to_remove.participant_id,
    record_to_remove.attendance_date,
    'record_removed',
    trim(p_reason),
    auth.uid(),
    to_jsonb(record_to_remove) || jsonb_build_object(
      'attendance_service_hours',
      coalesce(
        (
          select jsonb_agg(to_jsonb(service_row))
          from public.attendance_service_hours as service_row
          where service_row.attendance_record_id = record_to_remove.id
        ),
        '[]'::jsonb
      ),
      'unassigned_service_hours',
      coalesce(
        (
          select jsonb_agg(to_jsonb(unassigned_row))
          from public.unassigned_service_hours as unassigned_row
          where unassigned_row.attendance_record_id = record_to_remove.id
        ),
        '[]'::jsonb
      )
    )
  );

  delete from public.attendance_service_hours
  where attendance_record_id = record_to_remove.id;

  delete from public.unassigned_service_hours
  where attendance_record_id = record_to_remove.id;

  delete from public.attendance_records
  where id = record_to_remove.id
  returning id into deleted_record_id;

  if deleted_record_id is null then
    raise exception 'Attendance record could not be removed.';
  end if;

  if record_to_remove.scheduled_shift_id is not null then
    update public.scheduled_shift_participants
    set status = 'excused'
    where scheduled_shift_id = record_to_remove.scheduled_shift_id
      and participant_id = record_to_remove.participant_id;
  end if;

  return deleted_record_id;
end;
$$;

revoke all on function public.remove_attendance_record_with_audit(uuid, text)
from public, anon;

grant execute on function public.remove_attendance_record_with_audit(uuid, text)
to authenticated;

create or replace function public.log_clock_session_time_correction()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (
    old.clock_in_at is distinct from new.clock_in_at
    or old.clock_out_at is distinct from new.clock_out_at
  ) and new.close_reason in (
    'manual_staff_close',
    'reviewed_as_unassigned',
    'reviewed_selected_schedules'
  ) then
    insert into public.attendance_time_corrections (
      clock_session_id,
      participant_id,
      attendance_date,
      previous_clock_in_at,
      new_clock_in_at,
      previous_clock_out_at,
      new_clock_out_at,
      reason,
      corrected_by
    )
    values (
      new.id,
      new.participant_id,
      new.session_date,
      old.clock_in_at,
      new.clock_in_at,
      old.clock_out_at,
      new.clock_out_at,
      coalesce(nullif(trim(new.notes), ''), 'Staff confirmed the corrected time.'),
      coalesce(new.closed_by, auth.uid())
    );
  end if;

  return new;
end;
$$;

drop trigger if exists log_clock_session_time_correction
on public.participant_clock_sessions;

create trigger log_clock_session_time_correction
after update of clock_in_at, clock_out_at, close_reason
on public.participant_clock_sessions
for each row
execute function public.log_clock_session_time_correction();

revoke all on function public.log_clock_session_time_correction()
from public, anon, authenticated;

with latest_assignment_review as (
  select distinct on (attendance_record_id)
    attendance_record_id,
    reviewed_at,
    reviewed_by
  from public.unassigned_service_hours
  where status = 'assigned'
    and reviewed_at is not null
  order by attendance_record_id, reviewed_at desc
)
update public.attendance_records as attendance
set
  reviewed_at = review.reviewed_at,
  reviewed_by = review.reviewed_by
from latest_assignment_review as review
where attendance.id = review.attendance_record_id
  and (
    attendance.reviewed_at is null
    or attendance.reviewed_at < review.reviewed_at
  );

update public.attendance_records as attendance
set
  reviewed_at = coalesce(attendance.reviewed_at, attendance.updated_at, attendance.created_at),
  reviewed_by = coalesce(attendance.reviewed_by, session.closed_by)
from public.participant_clock_sessions as session
where attendance.clock_session_id = session.id
  and session.close_reason in (
    'manual_staff_close',
    'reviewed_as_unassigned',
    'reviewed_selected_schedules'
  );

insert into public.attendance_time_corrections (
  attendance_record_id,
  clock_session_id,
  participant_id,
  attendance_date,
  previous_clock_in_at,
  new_clock_in_at,
  previous_clock_out_at,
  new_clock_out_at,
  reason,
  corrected_by,
  is_legacy,
  created_at
)
select
  attendance.id,
  attendance.clock_session_id,
  attendance.participant_id,
  attendance.attendance_date,
  attendance.clock_in_at,
  attendance.clock_in_at,
  null,
  attendance.clock_out_at,
  coalesce(
    nullif(trim(attendance.adjustment_reason), ''),
    nullif(trim(session.notes), ''),
    'Staff completed a missing clock out.'
  ),
  session.closed_by,
  true,
  coalesce(attendance.updated_at, attendance.created_at, now())
from public.attendance_records as attendance
join public.participant_clock_sessions as session
  on session.id = attendance.clock_session_id
where session.close_reason = 'manual_staff_close'
  and attendance.clock_out_at is not null
  and not exists (
    select 1
    from public.attendance_time_corrections as correction
    where correction.attendance_record_id = attendance.id
      and correction.is_legacy = true
  );

do $$
begin
  if exists (
    select 1
    from pg_trigger
    where tgname = 'set_attendance_records_updated_at'
      and tgrelid = 'public.attendance_records'::regclass
      and not tgisinternal
  ) then
    alter table public.attendance_records
    enable trigger set_attendance_records_updated_at;
  end if;
end;
$$;
