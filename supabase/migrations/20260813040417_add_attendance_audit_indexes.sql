create index if not exists attendance_records_reviewed_by_idx
on public.attendance_records(reviewed_by);

create index if not exists attendance_time_corrections_participant_idx
on public.attendance_time_corrections(participant_id);

create index if not exists attendance_time_corrections_corrected_by_idx
on public.attendance_time_corrections(corrected_by);

create index if not exists attendance_audit_events_participant_idx
on public.attendance_audit_events(participant_id);

create index if not exists attendance_audit_events_performed_by_idx
on public.attendance_audit_events(performed_by);
