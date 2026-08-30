export const ATTENDANCE_PAGE_SIZE = 20;

export function getAttendancePagination(
  totalRecords,
  requestedPage,
  pageSize = ATTENDANCE_PAGE_SIZE
) {
  const safeTotal = Math.max(0, Number(totalRecords) || 0);
  const safePageSize = Math.max(1, Number(pageSize) || ATTENDANCE_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const currentPage = Math.min(
    totalPages,
    Math.max(1, Number(requestedPage) || 1)
  );
  const startIndex = (currentPage - 1) * safePageSize;
  const endIndex = Math.min(startIndex + safePageSize, safeTotal);

  return {
    currentPage,
    totalPages,
    startIndex,
    endIndex,
    queryFrom: startIndex,
    queryTo: startIndex + safePageSize - 1,
    firstResult: safeTotal === 0 ? 0 : startIndex + 1,
    lastResult: endIndex,
  };
}
