import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  fetchAllReadOnlyPages,
  fetchAllReadOnlyPagesResult,
  fetchCompleteReadOnlyTable,
} from "./supabaseReadPagination.js";

test("loads every read-only page using inclusive Supabase ranges", async () => {
  const sourceRows = Array.from({ length: 2505 }, (_, index) => ({
    id: index + 1,
  }));
  const requestedRanges = [];

  const rows = await fetchAllReadOnlyPages({
    pageSize: 1000,
    async fetchPage({ from, to }) {
      requestedRanges.push([from, to]);
      return {
        data: sourceRows.slice(from, to + 1),
        count: sourceRows.length,
        error: null,
      };
    },
  });

  assert.deepEqual(requestedRanges, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
  assert.deepEqual(rows, sourceRows);
});

test("stops after a short page when an exact count is unavailable", async () => {
  const requestedRanges = [];

  const rows = await fetchAllReadOnlyPages({
    pageSize: 2,
    async fetchPage({ from, to }) {
      requestedRanges.push([from, to]);
      return {
        data: from === 0 ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }],
        error: null,
      };
    },
  });

  assert.deepEqual(requestedRanges, [
    [0, 1],
    [2, 3],
  ]);
  assert.deepEqual(rows, [{ id: 1 }, { id: 2 }, { id: 3 }]);
});

test("rejects the complete load instead of returning partial data", async () => {
  await assert.rejects(
    fetchAllReadOnlyPages({
      pageSize: 2,
      async fetchPage({ from }) {
        if (from === 0) {
          return { data: [{ id: 1 }, { id: 2 }], error: null };
        }

        return { data: null, error: { message: "Page failed" } };
      },
    }),
    /Page failed/
  );
});

test("requires a bounded positive page size", async () => {
  await assert.rejects(
    fetchAllReadOnlyPages({ fetchPage: async () => ({}), pageSize: 0 }),
    /positive integer/
  );
});

test("result wrapper never exposes rows from a partial load", async () => {
  const result = await fetchAllReadOnlyPagesResult({
    pageSize: 1,
    async fetchPage({ from }) {
      return from === 0
        ? { data: [{ id: 1 }], count: 2, error: null }
        : { data: null, count: 2, error: { message: "Second page failed" } };
    },
  });

  assert.equal(result.data, null);
  assert.match(result.error.message, /Second page failed/);
});

test("complete table loader exposes only bounded read operations", async () => {
  const calls = [];
  const query = {};

  for (const method of ["select", "eq", "order"]) {
    query[method] = (...args) => {
      calls.push([method, ...args]);
      return query;
    };
  }

  query.range = async (...args) => {
    calls.push(["range", ...args]);
    return { data: [{ id: "row-1" }], count: 1, error: null };
  };

  const result = await fetchCompleteReadOnlyTable({
    client: {
      from(table) {
        calls.push(["from", table]);
        return query;
      },
    },
    table: "participants",
    columns: "id, name",
    filters: [{ method: "eq", column: "status", value: "active" }],
    orderBy: [
      { column: "name", ascending: true },
      { column: "id", ascending: true },
    ],
  });

  assert.deepEqual(result, { data: [{ id: "row-1" }], error: null });
  assert.deepEqual(
    calls.map(([method]) => method),
    ["from", "select", "eq", "order", "order", "range"]
  );
});

test("complete table loader rejects unstable order and write-like filters", async () => {
  const client = { from: () => assert.fail("Query should not be created.") };
  const missingOrder = await fetchCompleteReadOnlyTable({
    client,
    table: "attendance_records",
    columns: "id",
    orderBy: [],
  });
  const unsafeFilter = await fetchCompleteReadOnlyTable({
    client,
    table: "attendance_records",
    columns: "id",
    filters: [{ method: "delete", column: "id", value: "row-1" }],
    orderBy: [{ column: "id", ascending: true }],
  });

  assert.match(missingOrder.error.message, /stable order/);
  assert.match(unsafeFilter.error.message, /Unsupported read-only/);
});

test("pagination query helpers contain no database write operations", () => {
  const helperSources = [
    new URL("./supabaseReadPagination.js", import.meta.url),
    new URL("./attendanceRecords.js", import.meta.url),
  ].map((url) => readFileSync(url, "utf8"));

  for (const source of helperSources) {
    assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\s*\(/);
  }
});
