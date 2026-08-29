create or replace function public.update_attendance_service_metadata_atomic(
  p_attendance_record_id uuid,
  p_expected_updated_at timestamptz,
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
  service_id uuid;
  category_id uuid;
  topic_id uuid;
  mentor_id uuid;
  actor_id uuid := auth.uid();
  previous_snapshot jsonb;
  new_snapshot jsonb;
begin
  if not coalesce(public.is_staff_or_admin(), false) then
    raise exception 'Only staff may edit attendance service details.'
      using errcode = '42501';
  end if;

  if nullif(trim(p_reason), '') is null then
    raise exception 'A review or correction reason is required.'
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

  if exists (
    select 1
    from jsonb_array_elements(p_allocations) as requested(value)
    group by requested.value ->> 'id'
    having count(*) > 1
  ) then
    raise exception 'Each service may only be updated once.'
      using errcode = '22023';
  end if;

  for allocation in
    select value from jsonb_array_elements(p_allocations)
  loop
    if jsonb_typeof(allocation) <> 'object' then
      raise exception 'Each service allocation must be an object.'
        using errcode = '22023';
    end if;

    service_id := nullif(allocation ->> 'id', '')::uuid;
    category_id := nullif(allocation ->> 'service_category_id', '')::uuid;
    topic_id := nullif(allocation ->> 'lesson_topic_id', '')::uuid;
    mentor_id := nullif(allocation ->> 'staff_member_id', '')::uuid;

    if service_id is null
       or not exists (
         select 1
         from public.attendance_service_hours as service_row
         where service_row.id = service_id
           and service_row.attendance_record_id = record_before.id
       ) then
      raise exception 'Each service must belong to this attendance record.'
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

  for allocation in
    select value from jsonb_array_elements(p_allocations)
  loop
    service_id := (allocation ->> 'id')::uuid;
    category_id := (allocation ->> 'service_category_id')::uuid;
    topic_id := nullif(allocation ->> 'lesson_topic_id', '')::uuid;
    mentor_id := nullif(allocation ->> 'staff_member_id', '')::uuid;

    update public.attendance_service_hours
    set
      service_category_id = category_id,
      lesson_topic_id = topic_id,
      staff_member_id = mentor_id,
      notes = nullif(trim(allocation ->> 'notes'), '')
    where id = service_id
      and attendance_record_id = record_before.id;
  end loop;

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
    record_before.clock_in_at,
    record_before.clock_out_at,
    record_before.clock_out_at,
    previous_snapshot,
    new_snapshot,
    trim(p_reason),
    actor_id
  );

  return record_before.id;
end;
$$;

comment on function public.update_attendance_service_metadata_atomic(
  uuid,
  timestamptz,
  jsonb,
  text
) is
  'Atomically reviews service metadata without changing attendance or service timestamps, durations, or unassigned rows.';

revoke all on function public.update_attendance_service_metadata_atomic(
  uuid,
  timestamptz,
  jsonb,
  text
) from public, anon, authenticated;

grant execute on function public.update_attendance_service_metadata_atomic(
  uuid,
  timestamptz,
  jsonb,
  text
) to authenticated;
