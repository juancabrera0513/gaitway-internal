export function getAttendanceCorrections(record, corrections) {
  if (!record) return [];

  return (corrections || [])
    .filter(
      (correction) =>
        correction.attendance_record_id === record.id ||
        (record.clock_session_id &&
          correction.clock_session_id === record.clock_session_id)
    )
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

export function getAttendanceLabels(record, corrections = []) {
  if (!record) return [];

  const labels = [];

  if (record.reviewed_at) {
    labels.push({ key: "reviewed", label: "Reviewed", variant: "success" });
  }

  if (record.entry_source === "manual") {
    labels.push({ key: "manual", label: "Manual Entry", variant: "default" });
  }

  if (corrections.length > 0) {
    const legacyOnly = corrections.every((correction) => correction.is_legacy);
    const countLabel = corrections.length > 1 ? ` (${corrections.length})` : "";

    labels.push({
      key: "time-corrected",
      label: `Time Corrected${legacyOnly ? " (Legacy)" : countLabel}`,
      variant: "warning",
    });
  }

  return labels;
}

export function getAttendanceLabelSummary(record, corrections = []) {
  const labels = getAttendanceLabels(record, corrections);
  return labels.length > 0 ? labels.map((item) => item.label).join("; ") : "";
}

export function getCorrectionChanges(correction, formatTime) {
  const changes = [];

  if (correction.previous_clock_in_at !== correction.new_clock_in_at) {
    changes.push(
      `Clock in: ${formatTime(correction.previous_clock_in_at)} → ${formatTime(
        correction.new_clock_in_at
      )}`
    );
  }

  if (correction.previous_clock_out_at !== correction.new_clock_out_at) {
    changes.push(
      `Clock out: ${formatTime(correction.previous_clock_out_at)} → ${formatTime(
        correction.new_clock_out_at
      )}`
    );
  }

  return changes;
}
