alter table public.attendance_records
add column if not exists service_hours_overridden boolean not null default false;

comment on column public.attendance_records.service_hours_overridden is
  'True when staff saved attendance-specific service allocations that schedule recalculation must preserve.';

create table if not exists public.attendance_service_hour_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid references public.attendance_records(id) on delete set null,
  participant_id uuid references public.participants(id) on delete set null,
  attendance_date date,
  previous_clock_in_at timestamptz,
  new_clock_in_at timestamptz,
  previous_clock_out_at timestamptz,
  new_clock_out_at timestamptz,
  previous_allocations jsonb not null,
  new_allocations jsonb not null,
  reason text not null,
  corrected_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists attendance_service_hour_corrections_record_idx
on public.attendance_service_hour_corrections(attendance_record_id, created_at desc);

create index if not exists attendance_service_hour_corrections_participant_idx
on public.attendance_service_hour_corrections(participant_id, created_at desc);

create index if not exists attendance_service_hour_corrections_corrected_by_idx
on public.attendance_service_hour_corrections(corrected_by);

alter table public.attendance_service_hour_corrections enable row level security;

revoke all on table public.attendance_service_hour_corrections
from public, anon, authenticated;

grant select, insert on table public.attendance_service_hour_corrections
to authenticated;

drop policy if exists "Staff can view attendance service corrections"
on public.attendance_service_hour_corrections;

create policy "Staff can view attendance service corrections"
on public.attendance_service_hour_corrections
for select
to authenticated
using (public.is_staff_or_admin());

drop policy if exists "Staff can create attendance service corrections"
on public.attendance_service_hour_corrections;

create policy "Staff can create attendance service corrections"
on public.attendance_service_hour_corrections
for insert
to authenticated
with check (public.is_staff_or_admin());

comment on table public.attendance_service_hour_corrections is
  'Immutable before-and-after history for attendance-specific time and service allocation edits.';

create or replace function public.update_attendance_and_service_hours_atomic(
  p_attendance_record_id uuid,
  p_expected_updated_at timestamptz,
  p_clock_in_at timestamptz,
  p_clock_out_at timestamptz,
  p_allocations jsonb,
  p_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  record_before public.attendance_records%rowtype;
  allocation jsonb;
  allocation_cursor timestamptz;
  allocation_start timestamptz;
  allocation_end timestamptz;
  previous_allocation_end timestamptz;
  category_id uuid;
  topic_id uuid;
  mentor_id uuid;
  actor_id uuid := auth.uid();
  previous_snapshot jsonb;
  new_snapshot jsonb;
begin
  if not coalesce(public.is_staff_or_admin(), false) then
    raise exception 'Only staff may edit attendance service hours.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A review or correction reason is required.'
      using errcode = '22023';
  end if;

  if p_clock_in_at is null
     or p_clock_out_at is null
     or p_clock_out_at <= p_clock_in_at then
    raise exception 'Clock out must be after clock in.'
      using errcode = '22023';
  end if;

  if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' then
    raise exception 'Service allocations must be an array.'
      using errcode = '22023';
  end if;

  select *
  into record_before
  from public.attendance_records
  where id = p_attendance_record_id
  for update;

  if not found then
    raise exception 'Attendance record was not found.'
      using errcode = 'P0002';
  end if;

  if p_expected_updated_at is not null
     and record_before.updated_at is distinct from p_expected_updated_at then
    raise exception 'This attendance record changed after it was opened. Refresh and try again.'
      using errcode = '40001';
  end if;

  for allocation in
    select value from jsonb_array_elements(p_allocations)
  loop
    if jsonb_typeof(allocation) <> 'object' then
      raise exception 'Each service allocation must be an object.'
        using errcode = '22023';
    end if;

    category_id := nullif(allocation ->> 'service_category_id', '')::uuid;
    topic_id := nullif(allocation ->> 'lesson_topic_id', '')::uuid;
    mentor_id := nullif(allocation ->> 'staff_member_id', '')::uuid;
    allocation_start := nullif(allocation ->> 'start_at', '')::timestamptz;
    allocation_end := nullif(allocation ->> 'end_at', '')::timestamptz;

    if allocation_start is null
       or allocation_end is null
       or allocation_end <= allocation_start then
      raise exception 'Each service requires a valid time range.'
        using errcode = '22023';
    end if;

    if allocation_start < p_clock_in_at or allocation_end > p_clock_out_at then
      raise exception 'Each service must stay within the attendance time.'
        using errcode = '22023';
    end if;

    if category_id is null
       or not exists (
         select 1 from public.service_categories where id = category_id
       ) then
      raise exception 'Each service requires a valid category.'
        using errcode = '22023';
    end if;

    if topic_id is not null
       and not exists (
         select 1 from public.lesson_topics where id = topic_id
       ) then
      raise exception 'The selected lesson detail is no longer available.'
        using errcode = '22023';
    end if;

    if mentor_id is not null
       and not exists (
         select 1 from public.staff_members where id = mentor_id
       ) then
      raise exception 'The selected GaitWay Mentor/Coach is no longer available.'
        using errcode = '22023';
    end if;
  end loop;

  previous_allocation_end := null;

  for allocation in
    select value
    from jsonb_array_elements(p_allocations)
    order by (value ->> 'start_at')::timestamptz
  loop
    allocation_start := (allocation ->> 'start_at')::timestamptz;
    allocation_end := (allocation ->> 'end_at')::timestamptz;

    if previous_allocation_end is not null
       and allocation_start < previous_allocation_end then
      raise exception 'Service allocations cannot overlap.'
        using errcode = '22023';
    end if;

    previous_allocation_end := allocation_end;
  end loop;

  previous_snapshot := jsonb_build_object(
    'attendance', to_jsonb(record_before),
    'attendance_service_hours', coalesce(
      (
        select jsonb_agg(to_jsonb(service_row) order by service_row.start_at, service_row.id)
        from public.attendance_service_hours as service_row
        where service_row.attendance_record_id = record_before.id
      ),
      '[]'::jsonb
    ),
    'unassigned_service_hours', coalesce(
      (
        select jsonb_agg(to_jsonb(unassigned_row) order by unassigned_row.start_at, unassigned_row.id)
        from public.unassigned_service_hours as unassigned_row
        where unassigned_row.attendance_record_id = record_before.id
      ),
      '[]'::jsonb
    )
  );

  perform public.update_attendance_record_with_audit(
    p_attendance_record_id => record_before.id,
    p_clock_in_at => p_clock_in_at,
    p_clock_out_at => p_clock_out_at,
    p_happy_score_in => record_before.happy_score_in,
    p_happy_score_out => record_before.happy_score_out,
    p_status => record_before.status::text,
    p_manual_schedule_name => record_before.manual_schedule_name,
    p_reason => trim(p_reason),
    p_mark_manual_entry => false,
    p_update_schedule_metadata => false,
    p_scheduled_start_at => null,
    p_scheduled_end_at => null,
    p_arrival_delta_minutes => null,
    p_grace_period_minutes => null
  );

  delete from public.attendance_service_hours
  where attendance_record_id = record_before.id;

  delete from public.unassigned_service_hours
  where attendance_record_id = record_before.id;

  allocation_cursor := p_clock_in_at;

  for allocation in
    select value
    from jsonb_array_elements(p_allocations)
    order by (value ->> 'start_at')::timestamptz
  loop
    category_id := (allocation ->> 'service_category_id')::uuid;
    topic_id := nullif(allocation ->> 'lesson_topic_id', '')::uuid;
    mentor_id := nullif(allocation ->> 'staff_member_id', '')::uuid;
    allocation_start := (allocation ->> 'start_at')::timestamptz;
    allocation_end := (allocation ->> 'end_at')::timestamptz;

    if allocation_cursor < allocation_start then
      insert into public.unassigned_service_hours (
        attendance_record_id,
        participant_id,
        scheduled_shift_id,
        service_date,
        start_at,
        end_at,
        hours,
        reason,
        status,
        notes,
        clock_session_id
      )
      values (
        record_before.id,
        record_before.participant_id,
        record_before.scheduled_shift_id,
        record_before.attendance_date,
        allocation_cursor,
        allocation_start,
        round(
          (extract(epoch from (allocation_start - allocation_cursor)) / 3600)::numeric,
          4
        ),
        'outside_service_blocks',
        'pending',
        null,
        record_before.clock_session_id
      );
    end if;

    insert into public.attendance_service_hours (
      attendance_record_id,
      scheduled_service_block_id,
      service_category_id,
      lesson_topic_id,
      staff_member_id,
      service_date,
      start_at,
      end_at,
      hours,
      notes,
      unassigned_service_hour_id,
      clock_session_id,
      approval_status,
      approval_source,
      approved_at,
      approved_by,
      review_notes
    )
    values (
      record_before.id,
      null,
      category_id,
      topic_id,
      mentor_id,
      record_before.attendance_date,
      allocation_start,
      allocation_end,
      round(
        (extract(epoch from (allocation_end - allocation_start)) / 3600)::numeric,
        4
      ),
      nullif(trim(allocation ->> 'notes'), ''),
      null,
      record_before.clock_session_id,
      'approved',
      'manual_adjustment',
      now(),
      actor_id,
      trim(p_reason)
    );

    allocation_cursor := greatest(allocation_cursor, allocation_end);
  end loop;

  if allocation_cursor < p_clock_out_at then
    insert into public.unassigned_service_hours (
      attendance_record_id,
      participant_id,
      scheduled_shift_id,
      service_date,
      start_at,
      end_at,
      hours,
      reason,
      status,
      notes,
      clock_session_id
    )
    values (
      record_before.id,
      record_before.participant_id,
      record_before.scheduled_shift_id,
      record_before.attendance_date,
      allocation_cursor,
      p_clock_out_at,
      round(
        (extract(epoch from (p_clock_out_at - allocation_cursor)) / 3600)::numeric,
        4
      ),
      'outside_service_blocks',
      'pending',
      null,
      record_before.clock_session_id
    );
  end if;

  update public.attendance_records
  set
    service_hours_overridden = true,
    reviewed_at = now(),
    reviewed_by = actor_id,
    adjustment_reason = trim(p_reason),
    updated_by = actor_id
  where id = record_before.id;

  new_snapshot := jsonb_build_object(
    'attendance', (
      select to_jsonb(attendance_row)
      from public.attendance_records as attendance_row
      where attendance_row.id = record_before.id
    ),
    'attendance_service_hours', coalesce(
      (
        select jsonb_agg(to_jsonb(service_row) order by service_row.start_at, service_row.id)
        from public.attendance_service_hours as service_row
        where service_row.attendance_record_id = record_before.id
      ),
      '[]'::jsonb
    ),
    'unassigned_service_hours', coalesce(
      (
        select jsonb_agg(to_jsonb(unassigned_row) order by unassigned_row.start_at, unassigned_row.id)
        from public.unassigned_service_hours as unassigned_row
        where unassigned_row.attendance_record_id = record_before.id
      ),
      '[]'::jsonb
    )
  );

  insert into public.attendance_service_hour_corrections (
    attendance_record_id,
    participant_id,
    attendance_date,
    previous_clock_in_at,
    new_clock_in_at,
    previous_clock_out_at,
    new_clock_out_at,
    previous_allocations,
    new_allocations,
    reason,
    corrected_by
  )
  values (
    record_before.id,
    record_before.participant_id,
    record_before.attendance_date,
    record_before.clock_in_at,
    p_clock_in_at,
    record_before.clock_out_at,
    p_clock_out_at,
    previous_snapshot,
    new_snapshot,
    trim(p_reason),
    actor_id
  );

  return record_before.id;
end;
$$;

revoke all on function public.update_attendance_and_service_hours_atomic(
  uuid,
  timestamptz,
  timestamptz,
  timestamptz,
  jsonb,
  text
) from public, anon, authenticated;

grant execute on function public.update_attendance_and_service_hours_atomic(
  uuid,
  timestamptz,
  timestamptz,
  timestamptz,
  jsonb,
  text
) to authenticated;
