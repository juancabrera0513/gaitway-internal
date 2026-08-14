const GRANT_SERVICE_HOURS_SELECT = `
  id,
  attendance_record_id,
  scheduled_service_block_id,
  unassigned_service_hour_id,
  clock_session_id,
  service_date,
  start_at,
  end_at,
  hours,
  notes,
  approval_status,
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
  ),
  attendance_records (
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
    manually_adjusted,
    entry_source,
    reviewed_at,
    manual_schedule_name,
    participants (
      participant_code,
      first_name,
      last_name,
      age,
      date_of_birth,
      zip_code,
      include_in_grant_reporting,
      programs (
        id,
        name
      )
    ),
    scheduled_shifts (
      title,
      shift_date,
      start_time,
      end_time
    )
  )
`;

export const GRANT_SERVICE_HOURS_PAGE_SIZE = 1000;

export async function fetchApprovedGrantServiceHours({
  client,
  startDate = "",
  endDate = "",
  pageSize = GRANT_SERVICE_HOURS_PAGE_SIZE,
}) {
  if (!client) {
    throw new Error("A Supabase client is required to load grant service hours.");
  }

  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new RangeError("Grant report page size must be a positive integer.");
  }

  if (startDate && endDate && startDate > endDate) {
    throw new RangeError("Grant report start date cannot be after the end date.");
  }

  const rows = [];
  let offset = 0;
  let totalCount = null;

  while (totalCount === null || rows.length < totalCount) {
    let query = client
      .from("attendance_service_hours")
      .select(
        GRANT_SERVICE_HOURS_SELECT,
        totalCount === null ? { count: "exact" } : undefined
      )
      .eq("approval_status", "approved");

    if (startDate) {
      query = query.gte("service_date", startDate);
    }

    if (endDate) {
      query = query.lte("service_date", endDate);
    }

    const { data, error, count } = await query
      .order("service_date", { ascending: false })
      .order("start_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw new Error(`Unable to load complete grant data: ${error.message}`);
    }

    const pageRows = Array.isArray(data) ? data : [];

    if (totalCount === null && typeof count === "number") {
      totalCount = count;
    }

    rows.push(...pageRows);

    if (pageRows.length === 0) {
      break;
    }

    offset += pageRows.length;

    if (totalCount === null && pageRows.length < pageSize) {
      break;
    }
  }

  return rows;
}
