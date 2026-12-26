import { supabase } from "./supabaseClient";
import { recalculateAttendanceServiceHours } from "./serviceHours";

import { automaticLimit, loadAutomationSettings, reviewReason, scheduleRange } from "./afterSchedule.js";

const LATE_GRACE_PERIOD_MINUTES = 15;

function toLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function addDaysToDateString(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  date.setDate(date.getDate() + days);

  return toLocalDateString(date);
}

function calculateMinutesDifference(laterDate, earlierDate) {
  return Math.round(
    (laterDate.getTime() - earlierDate.getTime()) / 1000 / 60
  );
}

function rangesOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function roundHours(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function calculateHours(startAt, endAt) {
  const diffMs = endAt.getTime() - startAt.getTime();

  if (diffMs <= 0) return 0;

  return roundHours(diffMs / 1000 / 60 / 60);
}

function hasScheduleOverlapConflict(schedules) {
  const sorted = [...schedules].sort(
    (a, b) => a.startAt.getTime() - b.startAt.getTime()
  );

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];

    if (current.startAt < previous.endAt) {
      return true;
    }
  }

  return false;
}

function getAttendanceStatusForSchedule(sessionStartAt, scheduleStartAt) {
  const arrivalDeltaMinutes = calculateMinutesDifference(
    sessionStartAt,
    scheduleStartAt
  );

  if (arrivalDeltaMinutes > LATE_GRACE_PERIOD_MINUTES) {
    return {
      status: "late",
      arrivalDeltaMinutes,
    };
  }

  return {
    status: "present",
    arrivalDeltaMinutes,
  };
}

function getAttendanceClockRange({
  sessionStartAt,
  sessionEndAt,
  coveredSchedules,
  currentIndex,
}) {
  const current = coveredSchedules[currentIndex];
  const previous = coveredSchedules[currentIndex - 1] || null;
  const next = coveredSchedules[currentIndex + 1] || null;

  let clockInAt = current.startAt;
  let clockOutAt = current.endAt;

  if (!previous) {
    clockInAt =
      sessionStartAt < current.startAt ? sessionStartAt : current.startAt;
  }

  if (previous && sessionStartAt > current.startAt) {
    clockInAt = sessionStartAt;
  }

  if (!next) {
    clockOutAt = sessionEndAt > current.endAt ? sessionEndAt : current.endAt;
  }

  if (next && next.startAt > current.endAt) {
    clockOutAt = next.startAt;
  }

  if (clockInAt < sessionStartAt) {
    clockInAt = sessionStartAt;
  }

  if (clockOutAt > sessionEndAt) {
    clockOutAt = sessionEndAt;
  }

  if (clockOutAt <= clockInAt) {
    return null;
  }

  return {
    clockInAt,
    clockOutAt,
  };
}

async function loadCoveredSchedulesForSession(session) {
  const sessionStartAt = new Date(session.clock_in_at);
  const sessionEndAt = new Date(session.clock_out_at);

  const sessionDate = toLocalDateString(sessionStartAt);
  const dateStart = addDaysToDateString(sessionDate, -1);
  const dateEnd = addDaysToDateString(sessionDate, 1);

  const { data, error } = await supabase
    .from("scheduled_shift_participants")
    .select(
      `
      id,
      participant_id,
      scheduled_shift_id,
      status,
      scheduled_shifts!inner (
        id,
        title,
        shift_date,
        start_time,
        end_time,
        is_cancelled
      )
    `
    )
    .eq("participant_id", session.participant_id)
    .gte("scheduled_shifts.shift_date", dateStart)
    .lte("scheduled_shifts.shift_date", dateEnd)
    .eq("scheduled_shifts.is_cancelled", false);

  if (error) {
    return {
      success: false,
      schedules: [],
      error,
    };
  }

  const schedules = (data || [])
    .map((row) => {
      const shift = row.scheduled_shifts;

      const range = scheduleRange(shift);

      if (!range.startAt || !range.endAt) return null;

      if (
        !rangesOverlap(sessionStartAt, sessionEndAt, range.startAt, range.endAt)
      ) {
        return null;
      }

      return {
        ...row,
        startAt: range.startAt,
        endAt: range.endAt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  return {
    success: true,
    schedules,
    error: null,
  };
}

async function approveServiceRowsForAttendance({
  attendanceRecordId,
  clockSessionId,
  approvalSource,
  approvedBy,
}) {
  const { error } = await supabase
    .from("attendance_service_hours")
    .update({
      clock_session_id: clockSessionId || null,
      approval_status: "approved",
      approval_source: approvalSource,
      approved_at: new Date().toISOString(),
      approved_by: approvedBy || null,
    })
    .eq("attendance_record_id", attendanceRecordId);

  return {
    success: !error,
    error,
  };
}

async function cleanupClockSessionResults(
  clockSessionId,
  { scheduleStatus = "scheduled" } = {}
) {
  const { data: attendanceRows, error: loadError } = await supabase
    .from("attendance_records")
    .select("id, participant_id, scheduled_shift_id")
    .eq("clock_session_id", clockSessionId);

  if (loadError) return { success: false, error: loadError };

  const attendanceIds = (attendanceRows || []).map((row) => row.id);

  if (attendanceIds.length > 0) {
    const { error: unassignedError } = await supabase
      .from("unassigned_service_hours")
      .delete()
      .in("attendance_record_id", attendanceIds);

    if (unassignedError) return { success: false, error: unassignedError };

    const { error: serviceHoursError } = await supabase
      .from("attendance_service_hours")
      .delete()
      .in("attendance_record_id", attendanceIds);

    if (serviceHoursError) return { success: false, error: serviceHoursError };

    const { error: attendanceError } = await supabase
      .from("attendance_records")
      .delete()
      .in("id", attendanceIds);

    if (attendanceError) return { success: false, error: attendanceError };
  }

  const scheduledRows = (attendanceRows || []).filter(
    (row) => row.scheduled_shift_id
  );

  for (const row of scheduledRows) {
    const { error } = await supabase
      .from("scheduled_shift_participants")
      .update({ status: scheduleStatus })
      .eq("participant_id", row.participant_id)
      .eq("scheduled_shift_id", row.scheduled_shift_id);

    if (error) return { success: false, error };
  }

  return { success: true, error: null };
}

async function markSessionForReview(sessionId, closeReason, notes = null) {
  await supabase
    .from("participant_clock_sessions")
    .update({
      status: "needs_review",
      close_reason: closeReason,
      notes,
    })
    .eq("id", sessionId);
}

async function createOrUpdateUnscheduledAttendance({ session, reviewedBy = null }) {
  const sessionStartAt = new Date(session.clock_in_at);
  const sessionEndAt = new Date(session.clock_out_at);

  const payload = {
    participant_id: session.participant_id,
    scheduled_shift_id: null,
    clock_session_id: session.id,
    attendance_date: toLocalDateString(sessionStartAt),
    clock_in_at: sessionStartAt.toISOString(),
    clock_out_at: sessionEndAt.toISOString(),
    happy_score_in: session.happy_score_in,
    happy_score_out: session.happy_score_out,
    status: "make_up",
    clock_status: "clocked_out",
    scheduled_start_at: null,
    scheduled_end_at: null,
    arrival_delta_minutes: null,
    grace_period_minutes: LATE_GRACE_PERIOD_MINUTES,
    entry_source: "clock",
    ...(reviewedBy
      ? {
          reviewed_at: new Date().toISOString(),
          reviewed_by: reviewedBy,
        }
      : {}),
    manually_adjusted: false,
    adjustment_reason: session.notes || null,
  };

  const { data: existingRecord, error: existingError } = await supabase
    .from("attendance_records")
    .select("id")
    .eq("clock_session_id", session.id)
    .is("scheduled_shift_id", null)
    .maybeSingle();

  if (existingError) {
    return {
      success: false,
      attendanceRecordId: null,
      error: existingError,
    };
  }

  let attendanceRecordId = existingRecord?.id || null;

  if (attendanceRecordId) {
    const { error: updateError } = await supabase
      .from("attendance_records")
      .update(payload)
      .eq("id", attendanceRecordId);

    if (updateError) {
      return {
        success: false,
        attendanceRecordId: null,
        error: updateError,
      };
    }
  } else {
    const { data: insertedRecord, error: insertError } = await supabase
      .from("attendance_records")
      .insert(payload)
      .select("id")
      .single();

    if (insertError) {
      return {
        success: false,
        attendanceRecordId: null,
        error: insertError,
      };
    }

    attendanceRecordId = insertedRecord.id;
  }

  const { error: clearError } = await supabase
    .from("unassigned_service_hours")
    .delete()
    .eq("clock_session_id", session.id)
    .is("scheduled_shift_id", null);

  if (clearError) {
    return {
      success: false,
      attendanceRecordId,
      error: clearError,
    };
  }

  const hours = calculateHours(sessionStartAt, sessionEndAt);

  if (hours > 0) {
    const { error: unassignedError } = await supabase
      .from("unassigned_service_hours")
      .insert({
        attendance_record_id: attendanceRecordId,
        participant_id: session.participant_id,
        scheduled_shift_id: null,
        clock_session_id: session.id,
        service_date: toLocalDateString(sessionStartAt),
        start_at: sessionStartAt.toISOString(),
        end_at: sessionEndAt.toISOString(),
        hours,
        reason: "outside_service_blocks",
        status: "pending",
      });

    if (unassignedError) {
      return {
        success: false,
        attendanceRecordId,
        error: unassignedError,
      };
    }
  }

  return {
    success: true,
    attendanceRecordId,
    error: null,
  };
}

async function createOrUpdateAttendanceForSchedule({
  session,
  schedule,
  coveredSchedules,
  currentIndex,
  approvalSource,
  approvedBy,
}) {
  const sessionStartAt = new Date(session.clock_in_at);
  const sessionEndAt = new Date(session.clock_out_at);

  const clockRange = getAttendanceClockRange({
    sessionStartAt,
    sessionEndAt,
    coveredSchedules,
    currentIndex,
  });

  if (!clockRange) {
    return {
      success: true,
      attendanceRecordId: null,
      error: null,
    };
  }

  const arrival = getAttendanceStatusForSchedule(sessionStartAt, schedule.startAt);

  const payload = {
    participant_id: session.participant_id,
    scheduled_shift_id: schedule.scheduled_shift_id,
    after_shift_minutes: automaticLimit(session, coveredSchedules, currentIndex),
    clock_session_id: session.id,
    attendance_date: schedule.scheduled_shifts.shift_date,
    clock_in_at: clockRange.clockInAt.toISOString(),
    clock_out_at: clockRange.clockOutAt.toISOString(),
    happy_score_in: session.happy_score_in,
    happy_score_out: session.happy_score_out,
    status: arrival.status,
    clock_status: "clocked_out",
    scheduled_start_at: schedule.startAt.toISOString(),
    scheduled_end_at: schedule.endAt.toISOString(),
    arrival_delta_minutes: arrival.arrivalDeltaMinutes,
    grace_period_minutes: LATE_GRACE_PERIOD_MINUTES,
    entry_source: "clock",
    ...(approvalSource === "staff_manual_correction"
      ? {
          reviewed_at: new Date().toISOString(),
          reviewed_by: approvedBy || null,
        }
      : {}),
    manually_adjusted: approvalSource === "staff_manual_correction",
    adjustment_reason:
      approvalSource === "staff_manual_correction"
        ? session.notes || null
        : null,
  };

  const { data: existingRecord, error: existingError } = await supabase
    .from("attendance_records")
    .select("id, updated_at, service_hours_overridden, manually_adjusted, clock_session_id, clock_in_at")
    .eq("participant_id", session.participant_id)
    .eq("scheduled_shift_id", schedule.scheduled_shift_id)
    .maybeSingle();

  if (existingError) {
    return {
      success: false,
      attendanceRecordId: null,
      error: existingError,
    };
  }

  if (existingRecord?.service_hours_overridden || existingRecord?.manually_adjusted ||
      (existingRecord?.clock_in_at && existingRecord.clock_session_id !== session.id)) {
    return { success: false, attendanceRecordId: null,
      error: new Error("This schedule already has attendance. Review it before applying another session.") };
  }

  let attendanceRecordId = existingRecord?.id || null;

  if (attendanceRecordId) {
    const { error: updateError } = await supabase
      .from("attendance_records")
      .update(payload)
      .eq("id", attendanceRecordId)
      .eq("service_hours_overridden", false)
      .eq("updated_at", existingRecord.updated_at)
      .select("id").single();

    if (updateError) {
      return {
        success: false,
        attendanceRecordId: null,
        error: updateError,
      };
    }
  } else {
    const { data: insertedRecord, error: insertError } = await supabase
      .from("attendance_records")
      .insert(payload)
      .select("id")
      .single();

    if (insertError) {
      return {
        success: false,
        attendanceRecordId: null,
        error: insertError,
      };
    }

    attendanceRecordId = insertedRecord.id;
  }

  const { error: participantStatusError } = await supabase
    .from("scheduled_shift_participants")
    .update({ status: arrival.status })
    .eq("id", schedule.id);

  if (participantStatusError) {
    return {
      success: false,
      attendanceRecordId,
      error: participantStatusError,
    };
  }

  const recalculationResult = await recalculateAttendanceServiceHours(
    attendanceRecordId
  );

  if (!recalculationResult.success) {
    return {
      success: false,
      attendanceRecordId,
      error: recalculationResult.error,
    };
  }

  // The transactional calculation already approved the generated rows.
  // Do not stamp staff-assigned rows with the automatic approval source.
  if (payload.after_shift_minutes || recalculationResult.preservedManualAllocation) {
    return { success: true, attendanceRecordId, error: null };
  }

  const approvalResult = await approveServiceRowsForAttendance({
    attendanceRecordId,
    clockSessionId: session.id,
    approvalSource,
    approvedBy,
  });

  if (!approvalResult.success) {
    return {
      success: false,
      attendanceRecordId,
      error: approvalResult.error,
    };
  }

  return {
    success: true,
    attendanceRecordId,
    error: null,
  };
}

export async function openClockSession({ participantId, happyScoreIn }) {
  if (!participantId) {
    return {
      success: false,
      session: null,
      error: new Error("Missing participant id."),
      code: "missing_participant",
    };
  }

  const { data: existingOpenSession, error: existingError } = await supabase
    .from("participant_clock_sessions")
    .select("id, clock_in_at, status")
    .eq("participant_id", participantId)
    .eq("status", "open")
    .maybeSingle();

  if (existingError) {
    return {
      success: false,
      session: null,
      error: existingError,
      code: "load_failed",
    };
  }

  if (existingOpenSession) {
    return {
      success: false,
      session: existingOpenSession,
      error: null,
      code: "already_open",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const now = new Date();

  const { data: session, error } = await supabase
    .from("participant_clock_sessions")
    .insert({
      participant_id: participantId,
      session_date: toLocalDateString(now),
      clock_in_at: now.toISOString(),
      happy_score_in: Number(happyScoreIn),
      status: "open",
      opened_by: user?.id || null,
    })
    .select(
      `
      id,
      participant_id,
      session_date,
      clock_in_at,
      clock_out_at,
      happy_score_in,
      happy_score_out,
      status
    `
    )
    .single();

  if (error) {
    return {
      success: false,
      session: null,
      error,
      code: "insert_failed",
    };
  }

  return {
    success: true,
    session,
    error: null,
    code: "opened",
  };
}

export async function loadClockSessionReviewOptions(
  sessionId,
  { clockInAtOverride = null, clockOutAtOverride = null } = {}
) {
  if (!sessionId) {
    return {
      success: false,
      session: null,
      schedules: [],
      error: new Error("Missing session id."),
    };
  }

  const { data: session, error: sessionError } = await supabase
    .from("participant_clock_sessions")
    .select(
      `
      id,
      participant_id,
      session_date,
      clock_in_at,
      clock_out_at,
      happy_score_in,
      happy_score_out,
      status,
      close_reason,
      notes,
      participants (
        participant_code,
        first_name,
        last_name,
        programs (
          name
        )
      )
    `
    )
    .eq("id", sessionId)
    .single();

  if (sessionError) {
    return {
      success: false,
      session: null,
      schedules: [],
      error: sessionError,
    };
  }

  const reviewSession = {
    ...session,
    clock_in_at: clockInAtOverride || session.clock_in_at,
    clock_out_at: clockOutAtOverride || session.clock_out_at,
  };

  if (!reviewSession.clock_out_at) {
    return {
      success: true,
      session: reviewSession,
      schedules: [],
      error: null,
    };
  }

  const schedulesResult = await loadCoveredSchedulesForSession(reviewSession);

  if (!schedulesResult.success) {
    return {
      success: false,
      session: reviewSession,
      schedules: [],
      error: schedulesResult.error,
    };
  }

  return {
    success: true,
    session: reviewSession,
    schedules: schedulesResult.schedules,
    error: null,
  };
}

export async function resolveReviewedClockSession({
  sessionId,
  mode,
  selectedScheduleIds = [],
  notes = "",
  clockInAtOverride = null,
  clockOutAtOverride = null,
  happyScoreOutOverride = null,
}) {
  if (!sessionId) {
    return {
      success: false,
      session: null,
      attendanceCount: 0,
      error: new Error("Missing session id."),
      code: "missing_session",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: currentSession, error: sessionError } = await supabase
    .from("participant_clock_sessions")
    .select(
      `
      id,
      participant_id,
      session_date,
      clock_in_at,
      clock_out_at,
      happy_score_in,
      happy_score_out,
      status,
      notes
    `
    )
    .eq("id", sessionId)
    .single();

  if (sessionError) {
    return {
      success: false,
      session: null,
      attendanceCount: 0,
      error: sessionError,
      code: "session_load_failed",
    };
  }

  if (currentSession.status !== "needs_review") {
    return { success: false, session: currentSession, attendanceCount: 0,
      error: new Error("This session is no longer awaiting review. Refresh the list."),
      code: "already_reviewed" };
  }

  if (!currentSession.clock_out_at) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error("This session does not have a clock out time yet."),
      code: "missing_clock_out",
    };
  }

  const clockInAt = clockInAtOverride
    ? new Date(clockInAtOverride)
    : new Date(currentSession.clock_in_at);
  const clockOutAt = clockOutAtOverride
    ? new Date(clockOutAtOverride)
    : new Date(currentSession.clock_out_at);

  if (
    Number.isNaN(clockInAt.getTime()) ||
    Number.isNaN(clockOutAt.getTime()) ||
    clockOutAt <= clockInAt
  ) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error("Clock out time must be after clock in time."),
      code: "invalid_clock_range",
    };
  }

  const reviewedNotes = notes.trim() || currentSession.notes || null;
  const reviewedHappyScoreOut =
    happyScoreOutOverride === null || happyScoreOutOverride === ""
      ? currentSession.happy_score_out
      : Number(happyScoreOutOverride);

  if (mode === "void") {
    const { data: updatedSession, error: updateError } = await supabase
      .from("participant_clock_sessions")
      .update({
        clock_in_at: clockInAt.toISOString(),
        clock_out_at: clockOutAt.toISOString(),
        happy_score_out: reviewedHappyScoreOut,
        status: "closed",
        close_reason: "voided",
        notes: reviewedNotes,
        closed_by: user?.id || null,
      })
      .eq("id", sessionId)
      .select("*")
      .single();

    if (updateError) {
      return {
        success: false,
        session: currentSession,
        attendanceCount: 0,
        error: updateError,
        code: "void_failed",
      };
    }

    const cleanupResult = await cleanupClockSessionResults(sessionId, {
      scheduleStatus: "excused",
    });

    if (!cleanupResult.success) {
      await markSessionForReview(
        sessionId,
        "void_cleanup_failed",
        reviewedNotes
      );

      return {
        success: false,
        session: updatedSession,
        attendanceCount: 0,
        error: cleanupResult.error,
        code: "void_cleanup_failed",
      };
    }

    return {
      success: true,
      session: updatedSession,
      attendanceCount: 0,
      error: null,
      code: "voided",
    };
  }

  const sessionToProcess = {
    ...currentSession,
    clock_in_at: clockInAt.toISOString(),
    clock_out_at: clockOutAt.toISOString(),
    happy_score_out: reviewedHappyScoreOut,
    notes: reviewedNotes,
  };

  if (mode === "unassigned") {
    const cleanupResult = await cleanupClockSessionResults(sessionId);

    if (!cleanupResult.success) {
      return {
        success: false,
        session: currentSession,
        attendanceCount: 0,
        error: cleanupResult.error,
        code: "cleanup_failed",
      };
    }

    const { data: updatedSession, error: updateError } = await supabase
      .from("participant_clock_sessions")
      .update({
        clock_in_at: clockInAt.toISOString(),
        clock_out_at: clockOutAt.toISOString(),
        happy_score_out: reviewedHappyScoreOut,
        status: "closed",
        close_reason: "reviewed_as_unassigned",
        notes: reviewedNotes,
        closed_by: user?.id || null,
      })
      .eq("id", sessionId)
      .select("*")
      .single();

    if (updateError) {
      return {
        success: false,
        session: currentSession,
        attendanceCount: 0,
        error: updateError,
        code: "session_update_failed",
      };
    }

    const result = await createOrUpdateUnscheduledAttendance({
      session: {
        ...updatedSession,
        notes: reviewedNotes,
      },
      reviewedBy: user?.id || null,
    });

    if (!result.success) {
      await markSessionForReview(
        sessionId,
        "unassigned_processing_failed",
        reviewedNotes
      );
    }

    return {
      success: result.success,
      session: updatedSession,
      attendanceCount: result.success ? 1 : 0,
      error: result.error,
      code: result.success ? "reviewed_unassigned" : "unassigned_failed",
    };
  }

  if (mode !== "selected_schedules") {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error("Invalid review mode."),
      code: "invalid_mode",
    };
  }

  if (!selectedScheduleIds.length) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error("Please select at least one schedule to process."),
      code: "missing_schedules",
    };
  }

  const schedulesResult = await loadCoveredSchedulesForSession(sessionToProcess);

  if (!schedulesResult.success) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: schedulesResult.error,
      code: "schedule_load_failed",
    };
  }

  const selectedSet = new Set(selectedScheduleIds);
  const selectedSchedules = schedulesResult.schedules.filter((schedule) =>
    selectedSet.has(schedule.scheduled_shift_id)
  );

  if (!selectedSchedules.length) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error("The selected schedules could not be found."),
      code: "selected_schedules_not_found",
    };
  }

  if (hasScheduleOverlapConflict(selectedSchedules)) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: new Error(
        "Selected schedules still overlap. Choose only the correct schedule or send the time to Unassigned Hours."
      ),
      code: "selected_schedules_overlap",
    };
  }

  const cleanupResult = await cleanupClockSessionResults(sessionId);

  if (!cleanupResult.success) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: cleanupResult.error,
      code: "cleanup_failed",
    };
  }

  const { data: updatedSession, error: updateError } = await supabase
    .from("participant_clock_sessions")
    .update({
      clock_in_at: clockInAt.toISOString(),
      clock_out_at: clockOutAt.toISOString(),
      happy_score_out: reviewedHappyScoreOut,
      status: "closed",
      close_reason: "reviewed_selected_schedules",
      notes: reviewedNotes,
      closed_by: user?.id || null,
    })
    .eq("id", sessionId)
    .select("*")
    .single();

  if (updateError) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      error: updateError,
      code: "session_update_failed",
    };
  }

  let attendanceCount = 0;

  for (let index = 0; index < selectedSchedules.length; index += 1) {
    const result = await createOrUpdateAttendanceForSchedule({
      session: {
        ...updatedSession,
        notes: reviewedNotes,
      },
      schedule: selectedSchedules[index],
      coveredSchedules: selectedSchedules,
      currentIndex: index,
      approvalSource: "staff_manual_correction",
      approvedBy: user?.id || null,
    });

    if (!result.success) {
      await supabase
        .from("participant_clock_sessions")
        .update({
          status: "needs_review",
          close_reason: "review_processing_failed",
          notes: reviewedNotes,
        })
        .eq("id", sessionId);

      return {
        success: false,
        session: updatedSession,
        attendanceCount,
        error: result.error,
        code: "attendance_processing_failed",
      };
    }

    if (result.attendanceRecordId) {
      attendanceCount += 1;
    }
  }

  return {
    success: true,
    session: updatedSession,
    attendanceCount,
    error: null,
    code: "reviewed_selected_schedules",
  };
}

export async function closeClockSession({
  sessionId,
  happyScoreOut,
  closeReason = "normal",
  notes = "",
  clockOutAtOverride = null,
}) {
  if (!sessionId) {
    return {
      success: false,
      session: null,
      attendanceCount: 0,
      needsReview: false,
      error: new Error("Missing session id."),
      code: "missing_session",
    };
  }

  const { data: currentSession, error: sessionError } = await supabase
    .from("participant_clock_sessions")
    .select(
      `
      id,
      participant_id,
      session_date,
      clock_in_at,
      clock_out_at,
      happy_score_in,
      happy_score_out,
      status
    `
    )
    .eq("id", sessionId)
    .single();

  if (sessionError) {
    return {
      success: false,
      session: null,
      attendanceCount: 0,
      needsReview: false,
      error: sessionError,
      code: "session_load_failed",
    };
  }

  if (currentSession.status !== "open") {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      needsReview: false,
      error: null,
      code: "not_open",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const clockOutAt = clockOutAtOverride
    ? new Date(clockOutAtOverride)
    : new Date();

  const clockInAt = new Date(currentSession.clock_in_at);

  if (Number.isNaN(clockOutAt.getTime()) || clockOutAt <= clockInAt) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      needsReview: false,
      error: new Error("Clock out time must be after clock in time."),
      code: "invalid_clock_out",
    };
  }

  const approvalSource =
    closeReason === "manual_staff_close"
      ? "staff_manual_correction"
      : "system_scheduled_block";

  const sessionToProcess = {
    ...currentSession,
    clock_out_at: clockOutAt.toISOString(),
    happy_score_out: Number(happyScoreOut),
    notes: notes.trim() || null,
  };

  const schedulesResult = await loadCoveredSchedulesForSession(sessionToProcess);

  if (!schedulesResult.success) {
    return {
      success: false,
      session: currentSession,
      attendanceCount: 0,
      needsReview: false,
      error: schedulesResult.error,
      code: "schedule_load_failed",
    };
  }

  const coveredSchedules = schedulesResult.schedules;

  const { data: settings, error: settingsError } = await loadAutomationSettings(supabase);
  if (settingsError) console.error("Could not load attendance rules", settingsError);
  const reason = reviewReason(clockInAt, clockOutAt, coveredSchedules, settings);
  const conflict = hasScheduleOverlapConflict(coveredSchedules);
  const needsReview = Boolean(reason || conflict);

  // Claim the open session once. No attendance or service hours are written
  // for a flagged clock out until staff resolve it.
  const { data: updatedSession, error: updateError } = await supabase
    .from("participant_clock_sessions")
    .update({
      clock_out_at: clockOutAt.toISOString(),
      happy_score_out: Number(happyScoreOut),
      status: needsReview ? "needs_review" : "closed",
      close_reason: conflict ? "schedule_conflict" : closeReason,
      automation_review: reason,
      after_shift_minutes: settings?.auto_assign ? settings.review_minutes : null,
      notes: notes.trim() || null,
      closed_by: user?.id || null,
    })
    .eq("id", sessionId)
    .eq("status", "open")
    .select("*")
    .single();

  if (updateError || needsReview) {
    return {
      success: !updateError,
      session: updatedSession || currentSession,
      attendanceCount: 0,
      needsReview: !updateError && needsReview,
      error: updateError,
      code: updateError ? "session_update_failed" : reason || "schedule_conflict",
    };
  }

  if (coveredSchedules.length === 0) {
    const unscheduledResult = await createOrUpdateUnscheduledAttendance({
      session: updatedSession,
      reviewedBy:
        approvalSource === "staff_manual_correction" ? user?.id || null : null,
    });

    if (!unscheduledResult.success) {
      await markSessionForReview(
        sessionId,
        "unscheduled_processing_failed",
        notes.trim() || null
      );
    }

    return {
      success: unscheduledResult.success,
      session: updatedSession,
      attendanceCount: unscheduledResult.success ? 1 : 0,
      needsReview: !unscheduledResult.success,
      error: unscheduledResult.error,
      code: unscheduledResult.success
        ? "closed_unscheduled"
        : "unscheduled_failed",
    };
  }

  let attendanceCount = 0;

  for (let index = 0; index < coveredSchedules.length; index += 1) {
    const result = await createOrUpdateAttendanceForSchedule({
      session: updatedSession,
      schedule: coveredSchedules[index],
      coveredSchedules,
      currentIndex: index,
      approvalSource,
      approvedBy: user?.id || null,
    });

    if (!result.success) {
      await supabase
        .from("participant_clock_sessions")
        .update({
          status: "needs_review",
          close_reason: "processing_failed",
          notes: notes.trim() || null,
        })
        .eq("id", sessionId);

      return {
        success: false,
        session: updatedSession,
        attendanceCount,
        needsReview: true,
        error: result.error,
        code: "attendance_processing_failed",
      };
    }

    if (result.attendanceRecordId) {
      attendanceCount += 1;
    }
  }

  return {
    success: true,
    session: updatedSession,
    attendanceCount,
    needsReview: false,
    error: null,
    code: "closed",
  };
}

