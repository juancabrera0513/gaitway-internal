do $$
declare
  original_record public.attendance_records%rowtype;
  manual_duplicate public.attendance_records%rowtype;
  service_row_count integer;
  overlapping_attendance_count integer;
  duplicate_service_hour_id uuid;
  duplicate_unassigned_hour_id uuid;
  duplicate_service_snapshot jsonb;
  duplicate_unassigned_snapshot jsonb;
  remaining_service_hours numeric;
begin
  select *
  into original_record
  from public.attendance_records
  where id = '7713fd1a-f875-4ab3-bba1-8922b7a6ebfd'
    and participant_id = '30337e87-c32b-462b-81cf-4b5df9f3ba87'
    and attendance_date = date '2026-07-24'
  for update;

  if not found then
    raise notice 'Lily Murphy July 24 original attendance is no longer present; cleanup skipped.';
    return;
  end if;

  select count(*)
  into overlapping_attendance_count
  from public.attendance_records
  where participant_id = original_record.participant_id
    and attendance_date = original_record.attendance_date
    and clock_in_at is not null
    and clock_out_at is not null
    and clock_in_at < original_record.clock_out_at
    and clock_out_at > original_record.clock_in_at;

  if overlapping_attendance_count not in (1, 2) then
    raise exception
      'Lily cleanup stopped: expected one or two overlapping attendance rows, found %.',
      overlapping_attendance_count;
  end if;

  select *
  into manual_duplicate
  from public.attendance_records
  where id = '0b990443-0c46-4929-a802-4a1156a8b47f'
  for update;

  if found and (
    manual_duplicate.participant_id <> original_record.participant_id
    or manual_duplicate.attendance_date <> original_record.attendance_date
    or manual_duplicate.clock_session_id is not null
    or manual_duplicate.clock_in_at >= original_record.clock_out_at
    or manual_duplicate.clock_out_at <= original_record.clock_in_at
  ) then
    raise exception 'Lily cleanup stopped: the expected manual duplicate no longer matches the reviewed record.';
  end if;

  select count(*)
  into service_row_count
  from public.attendance_service_hours
  where attendance_record_id = original_record.id
    and approval_status = 'approved';

  if service_row_count not in (1, 2) then
    raise exception
      'Lily cleanup stopped: expected one or two approved service rows on the original attendance, found %.',
      service_row_count;
  end if;

  if service_row_count = 2 then
    if exists (
      select 1
      from public.attendance_service_hours
      where attendance_record_id = original_record.id
        and approval_status = 'approved'
        and (hours < 1.82 or hours > 1.84)
    ) then
      raise exception 'Lily cleanup stopped: the duplicate service rows no longer have the expected duration.';
    end if;

    select service_row.id,
      service_row.unassigned_service_hour_id,
      to_jsonb(service_row)
    into duplicate_service_hour_id,
      duplicate_unassigned_hour_id,
      duplicate_service_snapshot
    from public.attendance_service_hours as service_row
    where service_row.attendance_record_id = original_record.id
      and service_row.approval_status = 'approved'
    order by service_row.created_at desc, service_row.id desc
    limit 1;

    if duplicate_unassigned_hour_id is not null then
      select to_jsonb(unassigned_row)
      into duplicate_unassigned_snapshot
      from public.unassigned_service_hours as unassigned_row
      where unassigned_row.id = duplicate_unassigned_hour_id;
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
      original_record.id,
      original_record.participant_id,
      original_record.attendance_date,
      'legacy_cleanup',
      'Removed the second full-duration service allocation created by the pre-patch duplication.',
      null,
      jsonb_build_object(
        'removed_service_hour', duplicate_service_snapshot,
        'removed_unassigned_service_hour', duplicate_unassigned_snapshot
      )
    );

    delete from public.attendance_service_hours
    where id = duplicate_service_hour_id;

    if duplicate_unassigned_hour_id is not null then
      delete from public.unassigned_service_hours
      where id = duplicate_unassigned_hour_id
        and attendance_record_id = original_record.id;
    end if;
  end if;

  if manual_duplicate.id is not null then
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
      manual_duplicate.id,
      manual_duplicate.participant_id,
      manual_duplicate.attendance_date,
      'record_removed',
      'Removed the duplicate manual entry created while correcting the pre-patch service-hour duplication.',
      null,
      to_jsonb(manual_duplicate) || jsonb_build_object(
        'attendance_service_hours',
        coalesce(
          (
            select jsonb_agg(to_jsonb(service_row))
            from public.attendance_service_hours as service_row
            where service_row.attendance_record_id = manual_duplicate.id
          ),
          '[]'::jsonb
        ),
        'unassigned_service_hours',
        coalesce(
          (
            select jsonb_agg(to_jsonb(unassigned_row))
            from public.unassigned_service_hours as unassigned_row
            where unassigned_row.attendance_record_id = manual_duplicate.id
          ),
          '[]'::jsonb
        )
      )
    );

    delete from public.attendance_service_hours
    where attendance_record_id = manual_duplicate.id;

    delete from public.unassigned_service_hours
    where attendance_record_id = manual_duplicate.id;

    delete from public.attendance_records
    where id = manual_duplicate.id;
  end if;

  select count(*)
  into overlapping_attendance_count
  from public.attendance_records
  where participant_id = original_record.participant_id
    and attendance_date = original_record.attendance_date
    and clock_in_at is not null
    and clock_out_at is not null
    and clock_in_at < original_record.clock_out_at
    and clock_out_at > original_record.clock_in_at;

  select coalesce(sum(hours), 0)
  into remaining_service_hours
  from public.attendance_service_hours
  where attendance_record_id = original_record.id
    and approval_status = 'approved';

  if overlapping_attendance_count <> 1
     or remaining_service_hours < 1.82
     or remaining_service_hours > 1.84 then
    raise exception
      'Lily cleanup verification failed: attendance rows %, approved service hours %.',
      overlapping_attendance_count,
      remaining_service_hours;
  end if;
end;
$$;
