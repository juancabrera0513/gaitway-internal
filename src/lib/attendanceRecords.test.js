import test from "node:test";
import assert from "node:assert/strict";
import {
  attendanceFiltersHaveNoMatches,
  fetchAttendanceRecordsPage,
  getMatchingAttendanceParticipantIds,
} from "./attendanceRecords.js";

function createReadOnlyClient(result) {
  const calls = [];
  const query = {};

  for (const method of ["select", "eq", "in", "order"]) {
    query[method] = (...args) => {
      calls.push([method, ...args]);
      return query;
    };
  }

  query.range = async (...args) => {
    calls.push(["range", ...args]);
    return result;
  };

  return {
    calls,
    client: {
      from(table) {
        calls.push(["from", table]);
        return query;
      },
    },
  };
}

test("attendance page query uses only read operations and stable ordering", async () => {
  const expectedResult = { data: [{ id: "record-1" }], count: 1, error: null };
  const { client, calls } = createReadOnlyClient(expectedResult);

  const result = await fetchAttendanceRecordsPage({
    client,
    from: 20,
    to: 39,
    matchingParticipantIds: ["participant-1", "participant-2"],
    statusFilter: "present",
    dateFilter: "2026-08-28",
  });

  assert.equal(result, expectedResult);
  assert.deepEqual(
    calls.map(([method]) => method),
    ["from", "select", "in", "eq", "eq", "order", "order", "range"]
  );
  assert.deepEqual(calls.at(-3), [
    "order",
    "created_at",
    { ascending: false },
  ]);
  assert.deepEqual(calls.at(-2), ["order", "id", { ascending: false }]);
  assert.deepEqual(calls.at(-1), ["range", 20, 39]);
});

test("explicit participant filter takes precedence over search matches", async () => {
  const { client, calls } = createReadOnlyClient({
    data: [],
    count: 0,
    error: null,
  });

  await fetchAttendanceRecordsPage({
    client,
    from: 0,
    to: 19,
    participantFilter: "participant-2",
    matchingParticipantIds: ["participant-1", "participant-2"],
  });

  assert.ok(
    calls.some(
      (call) =>
        call[0] === "eq" &&
        call[1] === "participant_id" &&
        call[2] === "participant-2"
    )
  );
  assert.equal(calls.some(([method]) => method === "in"), false);
});

test("participant search includes client ID, full name, and program", () => {
  const participants = [
    {
      id: "participant-1",
      participant_code: "DM4",
      first_name: "Lily",
      last_name: "Werk",
      programs: { name: "Ranch Session" },
    },
    {
      id: "participant-2",
      participant_code: "DCA1",
      first_name: "Alex",
      last_name: "Smith",
      programs: { name: "Community" },
    },
  ];

  assert.deepEqual(
    getMatchingAttendanceParticipantIds(participants, "lily werk"),
    ["participant-1"]
  );
  assert.deepEqual(getMatchingAttendanceParticipantIds(participants, "dm4"), [
    "participant-1",
  ]);
  assert.deepEqual(
    getMatchingAttendanceParticipantIds(participants, "ranch"),
    ["participant-1"]
  );
  assert.equal(getMatchingAttendanceParticipantIds(participants, "  "), null);
});

test("detects filter combinations that cannot return attendance", () => {
  assert.equal(
    attendanceFiltersHaveNoMatches({
      matchingParticipantIds: [],
      participantFilter: "",
    }),
    true
  );
  assert.equal(
    attendanceFiltersHaveNoMatches({
      matchingParticipantIds: ["participant-1"],
      participantFilter: "participant-2",
    }),
    true
  );
  assert.equal(
    attendanceFiltersHaveNoMatches({
      matchingParticipantIds: null,
      participantFilter: "participant-2",
    }),
    false
  );
});
