import test from "node:test";
import assert from "node:assert/strict";
import { fetchApprovedGrantServiceHours } from "./grantReport.js";

function createSupabaseClient({ pages, totalCount, errorPage = -1 }) {
  const calls = [];

  return {
    calls,
    from(table) {
      const call = {
        table,
        filters: [],
        orders: [],
        range: null,
        selectOptions: null,
      };
      const builder = {
        select(_columns, options) {
          call.selectOptions = options;
          return builder;
        },
        eq(column, value) {
          call.filters.push(["eq", column, value]);
          return builder;
        },
        gte(column, value) {
          call.filters.push(["gte", column, value]);
          return builder;
        },
        lte(column, value) {
          call.filters.push(["lte", column, value]);
          return builder;
        },
        order(column, options) {
          call.orders.push([column, options]);
          return builder;
        },
        range(from, to) {
          call.range = [from, to];
          const pageIndex = calls.length;
          calls.push(call);

          if (pageIndex === errorPage) {
            return Promise.resolve({
              data: null,
              error: { message: "simulated request failure" },
              count: totalCount,
            });
          }

          return Promise.resolve({
            data: pages[pageIndex] || [],
            error: null,
            count: pageIndex === 0 ? totalCount : null,
          });
        },
      };

      return builder;
    },
  };
}

test("loads every page with date filters and a stable order", async () => {
  const client = createSupabaseClient({
    pages: [
      [{ id: "5" }, { id: "4" }],
      [{ id: "3" }, { id: "2" }],
      [{ id: "1" }],
    ],
    totalCount: 5,
  });

  const rows = await fetchApprovedGrantServiceHours({
    client,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    pageSize: 2,
  });

  assert.deepEqual(
    rows.map((row) => row.id),
    ["5", "4", "3", "2", "1"]
  );
  assert.deepEqual(
    client.calls.map((call) => call.range),
    [
      [0, 1],
      [2, 3],
      [4, 5],
    ]
  );
  assert.deepEqual(client.calls[0].filters, [
    ["eq", "approval_status", "approved"],
    ["gte", "service_date", "2026-01-01"],
    ["lte", "service_date", "2026-12-31"],
  ]);
  assert.deepEqual(
    client.calls[0].orders.map(([column]) => column),
    ["service_date", "start_at", "id"]
  );
  assert.deepEqual(client.calls[0].selectOptions, { count: "exact" });
});

test("stops after a short page when an exact count is unavailable", async () => {
  const client = createSupabaseClient({
    pages: [[{ id: "2" }, { id: "1" }]],
    totalCount: null,
  });

  const rows = await fetchApprovedGrantServiceHours({
    client,
    pageSize: 3,
  });

  assert.equal(rows.length, 2);
  assert.equal(client.calls.length, 1);
});

test("rejects the complete load if any page fails", async () => {
  const client = createSupabaseClient({
    pages: [[{ id: "4" }, { id: "3" }]],
    totalCount: 4,
    errorPage: 1,
  });

  await assert.rejects(
    fetchApprovedGrantServiceHours({ client, pageSize: 2 }),
    /Unable to load complete grant data: simulated request failure/
  );
});

test("rejects an invalid date range before making a request", async () => {
  const client = createSupabaseClient({ pages: [], totalCount: 0 });

  await assert.rejects(
    fetchApprovedGrantServiceHours({
      client,
      startDate: "2026-12-31",
      endDate: "2026-01-01",
    }),
    /start date cannot be after the end date/
  );
  assert.equal(client.calls.length, 0);
});
