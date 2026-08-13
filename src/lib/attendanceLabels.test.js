import test from "node:test";
import assert from "node:assert/strict";
import {
  getAttendanceCorrections,
  getAttendanceLabels,
  getAttendanceLabelSummary,
  getCorrectionChanges,
} from "./attendanceLabels.js";

test("builds independent reviewed, manual entry, and correction labels", () => {
  const record = {
    id: "attendance-1",
    clock_session_id: null,
    entry_source: "manual",
    reviewed_at: "2026-08-12T20:00:00Z",
  };
  const corrections = [{ id: "correction-1", is_legacy: false }];

  assert.deepEqual(
    getAttendanceLabels(record, corrections).map((item) => item.label),
    ["Reviewed", "Manual Entry", "Time Corrected"]
  );
  assert.equal(
    getAttendanceLabelSummary(record, corrections),
    "Reviewed; Manual Entry; Time Corrected"
  );
});

test("shows a correction count and preserves legacy labeling", () => {
  const record = { id: "attendance-1", entry_source: "clock" };

  assert.equal(
    getAttendanceLabels(record, [
      { id: "1", is_legacy: false },
      { id: "2", is_legacy: true },
    ])[0].label,
    "Time Corrected (2)"
  );
  assert.equal(
    getAttendanceLabels(record, [{ id: "1", is_legacy: true }])[0].label,
    "Time Corrected (Legacy)"
  );
});

test("matches corrections by attendance record or clock session", () => {
  const record = { id: "attendance-1", clock_session_id: "session-1" };
  const corrections = [
    {
      id: "older",
      attendance_record_id: "attendance-1",
      clock_session_id: null,
      created_at: "2026-08-10T12:00:00Z",
    },
    {
      id: "newer",
      attendance_record_id: null,
      clock_session_id: "session-1",
      created_at: "2026-08-11T12:00:00Z",
    },
    {
      id: "unrelated",
      attendance_record_id: "attendance-2",
      clock_session_id: "session-2",
      created_at: "2026-08-12T12:00:00Z",
    },
  ];

  assert.deepEqual(
    getAttendanceCorrections(record, corrections).map((item) => item.id),
    ["newer", "older"]
  );
});

test("describes only clock values that changed", () => {
  const correction = {
    previous_clock_in_at: "in-1",
    new_clock_in_at: "in-1",
    previous_clock_out_at: null,
    new_clock_out_at: "out-2",
  };

  assert.deepEqual(getCorrectionChanges(correction, (value) => value || "Missing"), [
    "Clock out: Missing → out-2",
  ]);
});
