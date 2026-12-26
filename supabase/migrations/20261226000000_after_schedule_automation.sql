begin;

create table public.attendance_automation_settings (
  id smallint primary key check (id = 1),
  auto_assign boolean not null default true,
  review_minutes integer not null default 240 check (review_minutes between 1 and 1440),
  protect_overnight boolean not null default true,
  show_alerts boolean not null default true
);
insert into public.attendance_automation_settings (id) values (1);
alter table public.attendance_automation_settings enable row level security;
revoke all on public.attendance_automation_settings from public, anon, authenticated;
grant select, update (auto_assign, review_minutes, protect_overnight, show_alerts)
  on public.attendance_automation_settings to authenticated;

-- Kiosk accounts also need the current rule at clock out.
create policy read_automation on public.attendance_automation_settings
  for select to authenticated using (true);
create policy manage_automation on public.attendance_automation_settings
  for update to authenticated using (
    exists (select 1 from public.profiles
            where id = auth.uid() and role = 'admin' and is_active)
  );

-- Null means the session predates automation or automatic allocation was off.
alter table public.participant_clock_sessions
  add column after_shift_minutes integer check (after_shift_minutes between 1 and 1440),
  add column automation_review text check (automation_review in ('overnight','overdue','settings_unavailable'));

-- Only the final attendance of an eligible clock session receives a limit.
alter table public.attendance_records
  add column after_shift_minutes integer check (after_shift_minutes between 1 and 1440);

alter table public.attendance_service_hours
  add column auto_after_shift boolean not null default false;
create unique index one_automatic_tail_per_start
  on public.attendance_service_hours (attendance_record_id, start_at)
  where auto_after_shift;

-- Recalculate the scheduled blocks, automatic tail and pending gaps together.
-- Use the caller's existing table privileges and RLS, including for kiosk use.
create function public.replace_after_shift_hours(
  p_record uuid, p_version timestamptz, p_services jsonb, p_gaps jsonb
) returns void language plpgsql security invoker set search_path = public
as $$
declare
  att public.attendance_records%rowtype;
begin
  select * into att from public.attendance_records where id = p_record for update;
  if not found or att.after_shift_minutes is null or att.service_hours_overridden
     or att.updated_at is distinct from p_version then
    raise exception 'Attendance changed. Refresh before recalculating.' using errcode = 'PT409';
  end if;
  if jsonb_typeof(p_services) is distinct from 'array'
     or jsonb_typeof(p_gaps) is distinct from 'array' then
    raise exception 'Invalid allocation data';
  end if;

  perform 1 from public.unassigned_service_hours where attendance_record_id = p_record for update;
  delete from public.attendance_service_hours
    where attendance_record_id = p_record and (scheduled_service_block_id is not null or auto_after_shift);
  delete from public.unassigned_service_hours
    where attendance_record_id = p_record and status <> 'assigned';

  if exists (select 1 from public.attendance_service_hours
             where attendance_record_id = p_record
               and (scheduled_service_block_id is not null or auto_after_shift))
     or exists (select 1 from public.unassigned_service_hours
                where attendance_record_id = p_record and status <> 'assigned') then
    raise exception 'Could not replace previous calculation';
  end if;

  -- Reject a stale calculation if staff assigned a gap during the request.
  if exists (
    with spans as (
      select (v->>'start_at')::timestamptz as a, (v->>'end_at')::timestamptz as b
      from jsonb_array_elements(p_services || p_gaps) as v
      union all
      select start_at, end_at from public.unassigned_service_hours
        where attendance_record_id = p_record and status = 'assigned'
    ), checked as (
      select a, b, lag(b, 1, att.clock_in_at) over (order by a) as prev,
        lead(a, 1, att.clock_out_at) over (order by a) as following from spans
    )
    select 1 from checked where a is null or b is null or a >= b
      or a < att.clock_in_at or b > att.clock_out_at or a < prev
      -- Normal service hours are rounded to hundredths (18s minimum).
      or a - prev >= interval '18 seconds' or following - b >= interval '18 seconds'
  ) then
    raise exception 'Invalid or overlapping allocation. Refresh and review.' using errcode = 'PT409';
  end if;

  if p_services = '[]' and p_gaps = '[]'
     and att.clock_out_at - att.clock_in_at >= interval '18 seconds'
     and not exists (select 1 from public.unassigned_service_hours
                     where attendance_record_id = p_record and status = 'assigned') then
    raise exception 'Missing allocations';
  end if;

  insert into public.attendance_service_hours (
    attendance_record_id, scheduled_service_block_id, service_category_id,
    lesson_topic_id, staff_member_id, service_date, start_at, end_at, hours,
    notes, clock_session_id, approval_status, approval_source, approved_at,
    approved_by, auto_after_shift
  )
  select att.id, s.scheduled_service_block_id, s.service_category_id,
    s.lesson_topic_id, s.staff_member_id, s.service_date, s.start_at, s.end_at, s.hours,
    s.notes, att.clock_session_id, 'approved', s.approval_source, now(),
    auth.uid(), s.auto_after_shift
  from jsonb_populate_recordset(null::public.attendance_service_hours, p_services) s;

  insert into public.unassigned_service_hours (
    attendance_record_id, participant_id, scheduled_shift_id, clock_session_id,
    service_date, start_at, end_at, hours, reason, status
  )
  select att.id, att.participant_id, att.scheduled_shift_id, att.clock_session_id,
    g.service_date, g.start_at, g.end_at, g.hours, g.reason, 'pending'
  from jsonb_populate_recordset(null::public.unassigned_service_hours, p_gaps) g;
end;
$$;
revoke all on function public.replace_after_shift_hours(uuid,timestamptz,jsonb,jsonb) from public, anon;
grant execute on function public.replace_after_shift_hours(uuid,timestamptz,jsonb,jsonb) to authenticated;

commit;
