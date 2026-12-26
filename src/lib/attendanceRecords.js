const ATTENDANCE_RECORD_SELECT = `
  id,
  participant_id,
  scheduled_shift_id,
  clock_session_id,
  attendance_date,
  clock_in_at,
  clock_out_at,
  happy_score_in,
  happy_score_out,
  status,
  clock_status,
  manually_adjusted,
  entry_source,
  reviewed_at,
  reviewed_by,
  manual_schedule_name,
  adjustment_reason,
  created_at,
  updated_at,
  participants (
    participant_code,
    first_name,
    last_name,
    programs (
      name
    )
  ),
  scheduled_shifts (
    title,
    shift_date,
    start_time,
    end_time
  ),
  attendance_service_hours (
    id,
    scheduled_service_block_id,
    auto_after_shift,
    unassigned_service_hour_id,
    service_category_id,
    lesson_topic_id,
    staff_member_id,
    service_date,
    start_at,
    end_at,
    hours,
    notes,
    approval_source,
    service_categories (
      id,
      name
    ),
    lesson_topics (
      id,
      name
    ),
    staff_members (
      id,
      full_name
    )
  )
`;

export function getMatchingAttendanceParticipantIds(participantRows, search) {
  const searchValue = search?.trim().toLowerCase();

  if (!searchValue) return null;

  return (participantRows || [])
    .filter((participant) => {
      const fullName = `${participant?.first_name || ""} ${
        participant?.last_name || ""
      }`.toLowerCase();

      return (
        participant?.participant_code?.toLowerCase().includes(searchValue) ||
        fullName.includes(searchValue) ||
        participant?.programs?.name?.toLowerCase().includes(searchValue)
      );
    })
    .map((participant) => participant.id);
}

export function attendanceFiltersHaveNoMatches({
  matchingParticipantIds,
  participantFilter,
}) {
  return Boolean(
    matchingParticipantIds &&
      (matchingParticipantIds.length === 0 ||
        (participantFilter &&
          !matchingParticipantIds.includes(participantFilter)))
  );
}

export async function fetchAttendanceRecordsPage({
  client,
  from,
  to,
  participantFilter = "",
  matchingParticipantIds = null,
  statusFilter = "",
  dateFilter = "",
}) {
  let query = client
    .from("attendance_records")
    .select(ATTENDANCE_RECORD_SELECT, { count: "exact" });

  if (participantFilter) {
    query = query.eq("participant_id", participantFilter);
  } else if (matchingParticipantIds) {
    query = query.in("participant_id", matchingParticipantIds);
  }

  if (statusFilter) {
    query = query.eq("status", statusFilter);
  }

  if (dateFilter) {
    query = query.eq("attendance_date", dateFilter);
  }

  return query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
}
