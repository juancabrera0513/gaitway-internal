export const SUPABASE_READ_PAGE_SIZE = 1000;

export async function fetchAllReadOnlyPages({
  fetchPage,
  pageSize = SUPABASE_READ_PAGE_SIZE,
}) {
  if (typeof fetchPage !== "function") {
    throw new TypeError("fetchPage must be a function.");
  }

  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new RangeError("pageSize must be a positive integer.");
  }

  const rows = [];
  let totalCount = null;

  while (true) {
    const from = rows.length;
    const to = from + pageSize - 1;
    const result = await fetchPage({ from, to });

    if (result?.error) {
      const error = new Error(
        result.error.message || "A read-only page could not be loaded."
      );
      error.cause = result.error;
      throw error;
    }

    const pageRows = Array.isArray(result?.data) ? result.data : [];

    if (Number.isInteger(result?.count) && result.count >= 0) {
      totalCount = result.count;
    }

    rows.push(...pageRows);

    if (totalCount !== null && rows.length >= totalCount) {
      return rows;
    }

    if (pageRows.length === 0) {
      throw new Error(
        "The read-only query returned an empty page before reaching its reported count."
      );
    }

    if (totalCount === null && pageRows.length < pageSize) {
      return rows;
    }
  }
}

export async function fetchAllReadOnlyPagesResult(options) {
  try {
    return {
      data: await fetchAllReadOnlyPages(options),
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error,
    };
  }
}

const READ_ONLY_FILTER_METHODS = new Set(["eq", "in", "gte", "lte"]);

export function fetchCompleteReadOnlyTable({
  client,
  table,
  columns,
  filters = [],
  orderBy,
  pageSize = SUPABASE_READ_PAGE_SIZE,
}) {
  if (!Array.isArray(orderBy) || orderBy.length === 0) {
    return Promise.resolve({
      data: null,
      error: new Error("A stable order is required for paginated reads."),
    });
  }

  if (
    filters.some(
      (filter) => !READ_ONLY_FILTER_METHODS.has(filter?.method || "eq")
    )
  ) {
    return Promise.resolve({
      data: null,
      error: new Error("Unsupported read-only filter method."),
    });
  }

  return fetchAllReadOnlyPagesResult({
    pageSize,
    fetchPage: ({ from, to }) => {
      let query = client.from(table).select(columns, { count: "exact" });

      for (const filter of filters) {
        const method = filter.method || "eq";
        query = query[method](filter.column, filter.value);
      }

      for (const order of orderBy) {
        query = query.order(order.column, {
          ascending: order.ascending ?? true,
        });
      }

      return query.range(from, to);
    },
  });
}
