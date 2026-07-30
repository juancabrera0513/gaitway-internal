alter table public.attendance_records
add column if not exists manual_schedule_name text;

comment on column public.attendance_records.manual_schedule_name is
  'User-defined attendance type or schedule name for attendance records without a scheduled shift.';
