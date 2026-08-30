import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Download, RefreshCcw } from "lucide-react";
import * as XLSX from "xlsx";
import { supabase } from "../../lib/supabaseClient";
import { autoMarkAbsencesForEndedShifts } from "../../lib/attendanceAutomation";
import {
  getAttendanceCorrections,
  getAttendanceLabelSummary,
} from "../../lib/attendanceLabels";
import { fetchApprovedGrantServiceHours } from "../../lib/grantReport";
import { fetchCompleteReadOnlyTable } from "../../lib/supabaseReadPagination";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const reportTabs = [
  { id: "monthly", label: "Monthly" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "participant", label: "Participant" },
  { id: "grant", label: "Grant Export" },
  { id: "happy", label: "Happy Scores" },
];

const GRANT_EXPORT_COLUMNS = [
  "Client ID",
  "Age",
  "Zip Code",
  "Date of Lesson",
  "Lesson Name or Topic",
  "Details of Lesson",
  "Gaitway Mentor/Coach",
  "Lesson Hours (Units)",
];

const GRANT_COLUMN_WIDTHS = [
  { wch: 14 },
  { wch: 8 },
  { wch: 12 },
  { wch: 16 },
  { wch: 24 },
  { wch: 34 },
  { wch: 24 },
  { wch: 20 },
];

const REPORT_PAGE_SIZE = 25;

function ReportsPage() {
  const [activeTab, setActiveTab] = useState("monthly");
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [serviceRows, setServiceRows] = useState([]);
  const [timeCorrections, setTimeCorrections] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [grantRowsLoading, setGrantRowsLoading] = useState(false);
  const [grantRowsError, setGrantRowsError] = useState("");
  const [loadedGrantRange, setLoadedGrantRange] = useState("");
  const [grantRefreshVersion, setGrantRefreshVersion] = useState(0);

  const [selectedDate, setSelectedDate] = useState(todayDateString());
  const [weekStart, setWeekStart] = useState(getStartOfWeek(todayDateString()));
  const [monthValue, setMonthValue] = useState(todayDateString().slice(0, 7));

  const [participantReportId, setParticipantReportId] = useState("");
  const [participantStartDate, setParticipantStartDate] = useState("");
  const [participantEndDate, setParticipantEndDate] = useState("");

  const [grantStartDate, setGrantStartDate] = useState("");
  const [grantEndDate, setGrantEndDate] = useState("");
  const [programFilter, setProgramFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const [happyRange, setHappyRange] = useState("monthly");
  const [happyDate, setHappyDate] = useState(todayDateString());
  const [happyWeekStart, setHappyWeekStart] = useState(
    getStartOfWeek(todayDateString())
  );
  const [happyMonthValue, setHappyMonthValue] = useState(
    todayDateString().slice(0, 7)
  );
  const [happyProgramFilter, setHappyProgramFilter] = useState("");
  const [happyParticipantFilter, setHappyParticipantFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [reportPage, setReportPage] = useState(1);

  async function initReports() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadData();
    setLoading(false);
  }

  async function loadData() {
    const [
      attendanceResult,
      correctionsResult,
      programsResult,
      categoriesResult,
      participantsResult,
    ] = await Promise.all([
      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "attendance_records",
        columns: `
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
            end_time,
            staff_members (
              full_name
            )
          ),
          attendance_service_hours (
            id,
            service_date,
            start_at,
            end_at,
            hours,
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
            )
          )
        `,
        orderBy: [
          { column: "attendance_date", ascending: false },
          { column: "id", ascending: false },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "attendance_time_corrections",
        columns:
          "id, attendance_record_id, clock_session_id, is_legacy, created_at",
        orderBy: [
          { column: "created_at", ascending: false },
          { column: "id", ascending: false },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "programs",
        columns: "id, name",
        filters: [{ method: "eq", column: "is_active", value: true }],
        orderBy: [
          { column: "name", ascending: true },
          { column: "id", ascending: true },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "service_categories",
        columns: "id, name",
        filters: [{ method: "eq", column: "is_active", value: true }],
        orderBy: [
          { column: "name", ascending: true },
          { column: "id", ascending: true },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "participants",
        columns: "id, participant_code, first_name, last_name",
        orderBy: [
          { column: "participant_code", ascending: true },
          { column: "id", ascending: true },
        ],
      }),
    ]);

    if (attendanceResult.error) {
      console.error("Error loading attendance rows:", attendanceResult.error);
      alert(attendanceResult.error.message);
    } else {
      setAttendanceRows(attendanceResult.data || []);
    }

    if (correctionsResult.error) {
      console.error(
        "Error loading attendance correction history:",
        correctionsResult.error
      );
      alert(correctionsResult.error.message);
    } else {
      setTimeCorrections(correctionsResult.data || []);
    }

    if (programsResult.error) {
      console.error("Error loading programs:", programsResult.error);
    } else {
      setPrograms(programsResult.data || []);
    }

    if (categoriesResult.error) {
      console.error("Error loading service categories:", categoriesResult.error);
    } else {
      setServiceCategories(categoriesResult.data || []);
    }

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
    } else {
      setParticipants(participantsResult.data || []);
    }
  }

  const loadInitialReports = useEffectEvent(initReports);

  useEffect(() => {
    document.title = "Reports | GaitWay Internal";
    const loadTimer = window.setTimeout(loadInitialReports, 0);

    return () => window.clearTimeout(loadTimer);
  }, []);

  const currentGrantRange = `${grantStartDate || "all"}|${
    grantEndDate || "all"
  }`;

  useEffect(() => {
    if (activeTab !== "grant") return undefined;

    let cancelled = false;

    async function loadGrantRows() {
      setGrantRowsLoading(true);
      setGrantRowsError("");
      setLoadedGrantRange("");
      setServiceRows([]);

      try {
        const rows = await fetchApprovedGrantServiceHours({
          client: supabase,
          startDate: grantStartDate,
          endDate: grantEndDate,
        });

        if (cancelled) return;

        setServiceRows(rows);
        setLoadedGrantRange(currentGrantRange);
      } catch (error) {
        if (cancelled) return;

        console.error("Error loading complete grant data:", error);
        setGrantRowsError(error.message);
      } finally {
        if (!cancelled) {
          setGrantRowsLoading(false);
        }
      }
    }

    const loadTimer = window.setTimeout(loadGrantRows, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(loadTimer);
    };
  }, [
    activeTab,
    currentGrantRange,
    grantEndDate,
    grantRefreshVersion,
    grantStartDate,
  ]);

  async function refreshReports() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadData();
    if (activeTab === "grant") {
      setGrantRefreshVersion((version) => version + 1);
    }
    setLoading(false);
  }

  const dailyRows = useMemo(() => {
    return attendanceRows.filter((row) => row.attendance_date === selectedDate);
  }, [attendanceRows, selectedDate]);

  const weeklyRange = useMemo(() => {
    const start = parseLocalDate(weekStart);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);

    return {
      start: toLocalDateString(start),
      end: toLocalDateString(end),
    };
  }, [weekStart]);

  const weeklyRows = useMemo(() => {
    return attendanceRows.filter(
      (row) =>
        row.attendance_date >= weeklyRange.start &&
        row.attendance_date <= weeklyRange.end
    );
  }, [attendanceRows, weeklyRange]);

  const monthlyRange = useMemo(() => {
    const [year, month] = monthValue.split("-").map(Number);
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0);

    return {
      start: toLocalDateString(start),
      end: toLocalDateString(end),
    };
  }, [monthValue]);

  const monthlyRows = useMemo(() => {
    return attendanceRows.filter(
      (row) =>
        row.attendance_date >= monthlyRange.start &&
        row.attendance_date <= monthlyRange.end
    );
  }, [attendanceRows, monthlyRange]);

  const participantRows = useMemo(() => {
    return attendanceRows.filter((row) => {
      const matchesParticipant =
        !participantReportId || row.participant_id === participantReportId;

      const matchesStart =
        !participantStartDate || row.attendance_date >= participantStartDate;

      const matchesEnd =
        !participantEndDate || row.attendance_date <= participantEndDate;

      return matchesParticipant && matchesStart && matchesEnd;
    });
  }, [
    attendanceRows,
    participantReportId,
    participantStartDate,
    participantEndDate,
  ]);

  const normalizedGrantRows = useMemo(() => {
    return serviceRows
      .filter(
        (row) =>
          row.attendance_records?.participants
            ?.include_in_grant_reporting !== false
      )
      .map((row) => {
      const attendance = row.attendance_records;
      const participant = attendance?.participants;
      const program = participant?.programs;
      const category = row.service_categories;
      const topic = row.lesson_topics;
      const staff = row.staff_members;

      return {
        id: row.id,
        attendance_record_id: row.attendance_record_id,
        clock_session_id: row.clock_session_id || attendance?.clock_session_id || "",
        client_id: participant?.participant_code || "",
        participant_name: `${participant?.first_name || ""} ${
          participant?.last_name || ""
        }`.trim(),
        age: participant?.age ?? calculateAge(participant?.date_of_birth) ?? "",
        zip_code: participant?.zip_code || "",
        program_id: program?.id || "",
        program: program?.name || "No Program",
        schedule_title:
          attendance?.scheduled_shifts?.title ||
          attendance?.manual_schedule_name ||
          "",
        date_of_lesson: row.service_date,
        start_at: row.start_at,
        end_at: row.end_at,
        service_category_id: category?.id || "",
        service_category: category?.name || "Uncategorized",
        lesson_topic_id: topic?.id || "",
        lesson_topic: topic?.name || "",
        gaitway_mentor_coach: staff?.full_name || "",
        lesson_hours_units: Number(row.hours || 0),
        attendance_status: attendance?.status || "",
        happy_score_in: attendance?.happy_score_in,
        happy_score_out: attendance?.happy_score_out,
        approval_status: row.approval_status || "",
        approval_source: row.approval_source || "",
        notes: row.notes || "",
      };
      });
  }, [serviceRows]);

  const filteredGrantRows = useMemo(() => {
    return normalizedGrantRows.filter((row) => {
      const matchesStart =
        !grantStartDate || row.date_of_lesson >= grantStartDate;

      const matchesEnd = !grantEndDate || row.date_of_lesson <= grantEndDate;

      const matchesProgram = !programFilter || row.program_id === programFilter;

      const matchesCategory =
        !categoryFilter || row.service_category_id === categoryFilter;

      return matchesStart && matchesEnd && matchesProgram && matchesCategory;
    });
  }, [
    normalizedGrantRows,
    grantStartDate,
    grantEndDate,
    programFilter,
    categoryFilter,
  ]);

  const grantExportRows = useMemo(() => {
    return normalizedGrantRows.filter((row) => {
      const matchesStart =
        !grantStartDate || row.date_of_lesson >= grantStartDate;

      const matchesEnd = !grantEndDate || row.date_of_lesson <= grantEndDate;

      const matchesProgram = !programFilter || row.program_id === programFilter;

      const matchesCategory =
        !categoryFilter || row.service_category_id === categoryFilter;

      return matchesStart && matchesEnd && matchesProgram && matchesCategory;
    });
  }, [
    normalizedGrantRows,
    grantStartDate,
    grantEndDate,
    programFilter,
    categoryFilter,
  ]);

  const grantRowsByProgram = useMemo(() => {
    return groupRowsByProgram(filteredGrantRows);
  }, [filteredGrantRows]);

  const grantExportRowsByProgram = useMemo(() => {
    return groupRowsByProgram(grantExportRows);
  }, [grantExportRows]);

  const happyDateRange = useMemo(() => {
    if (happyRange === "daily") {
      return {
        label: formatDate(happyDate),
        start: happyDate,
        end: happyDate,
      };
    }

    if (happyRange === "weekly") {
      const start = parseLocalDate(happyWeekStart);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);

      return {
        label: `${formatDate(toLocalDateString(start))} - ${formatDate(
          toLocalDateString(end)
        )}`,
        start: toLocalDateString(start),
        end: toLocalDateString(end),
      };
    }

    const [year, month] = happyMonthValue.split("-").map(Number);
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0);

    return {
      label: `${formatDate(toLocalDateString(start))} - ${formatDate(
        toLocalDateString(end)
      )}`,
      start: toLocalDateString(start),
      end: toLocalDateString(end),
    };
  }, [happyRange, happyDate, happyWeekStart, happyMonthValue]);

  const happyRows = useMemo(() => {
    const rowsInRange = attendanceRows.filter((row) => {
      const matchesDate =
        row.attendance_date >= happyDateRange.start &&
        row.attendance_date <= happyDateRange.end;

      const matchesProgram =
        !happyProgramFilter ||
        row.participants?.programs?.id === happyProgramFilter;

      const matchesParticipant =
        !happyParticipantFilter || row.participant_id === happyParticipantFilter;

      const hasHappyScore =
        typeof row.happy_score_in === "number" ||
        typeof row.happy_score_out === "number";

      return (
        matchesDate &&
        matchesProgram &&
        matchesParticipant &&
        hasHappyScore
      );
    });

    return dedupeHappyRowsBySession(rowsInRange);
  }, [
    attendanceRows,
    happyDateRange,
    happyProgramFilter,
    happyParticipantFilter,
  ]);

  const dailySummary = buildSummary(dailyRows);
  const weeklySummary = buildSummary(weeklyRows);
  const monthlySummary = buildSummary(monthlyRows);
  const participantSummary = buildSummary(participantRows);

  const dailyServiceSummary = buildServiceCategorySummary(dailyRows);
  const weeklyServiceSummary = buildServiceCategorySummary(weeklyRows);
  const monthlyServiceSummary = buildServiceCategorySummary(monthlyRows);
  const participantServiceSummary = buildServiceCategorySummary(participantRows);

  const grantSummary = useMemo(() => {
    const totalHours = filteredGrantRows.reduce(
      (sum, row) => sum + Number(row.lesson_hours_units || 0),
      0
    );

    return {
      totalRows: filteredGrantRows.length,
      totalHours: roundHours(totalHours),
      programs: grantRowsByProgram.map((group) => ({
        program: group.program,
        rows: group.rows.length,
        hours: roundHours(
          group.rows.reduce(
            (sum, row) => sum + Number(row.lesson_hours_units || 0),
            0
          )
        ),
      })),
    };
  }, [filteredGrantRows, grantRowsByProgram]);

  const happySummary = buildHappyScoreSummary(happyRows);
  const happyParticipantComparison = buildHappyParticipantComparison(happyRows);

  function dedupeHappyRowsBySession(rows) {
    const map = new Map();

    rows.forEach((row) => {
      const key = row.clock_session_id || row.id;

      if (!map.has(key)) {
        map.set(key, row);
      }
    });

    return Array.from(map.values());
  }

  function groupRowsByProgram(rows) {
    const map = new Map();

    rows.forEach((row) => {
      const key = row.program_id || "no-program";

      if (!map.has(key)) {
        map.set(key, {
          program_id: key,
          program: row.program || "No Program",
          rows: [],
        });
      }

      map.get(key).rows.push(row);
    });

    return Array.from(map.values()).sort((a, b) =>
      a.program.localeCompare(b.program)
    );
  }

  function getGrantProgramGroupsForExport() {
    const exportGroupMap = new Map();

    programs.forEach((program) => {
      exportGroupMap.set(program.id, {
        program_id: program.id,
        program: program.name,
        rows: [],
      });
    });

    grantExportRowsByProgram.forEach((group) => {
      const key = group.program_id;

      if (exportGroupMap.has(key)) {
        exportGroupMap.set(key, {
          ...exportGroupMap.get(key),
          rows: group.rows,
        });
      } else {
        exportGroupMap.set(key, group);
      }
    });

    return Array.from(exportGroupMap.values()).sort((a, b) =>
      a.program.localeCompare(b.program)
    );
  }

  function getReportableServiceHours(row) {
    const serviceRowsForRecord = row.attendance_service_hours || [];

    return serviceRowsForRecord.reduce((total, serviceRow) => {
      if (serviceRow.approval_status && serviceRow.approval_status !== "approved") {
        return total;
      }

      return total + Number(serviceRow.hours || 0);
    }, 0);
  }

  function buildSummary(rows) {
    const totalRows = rows.length;
    const present = rows.filter((row) => row.status === "present").length;
    const late = rows.filter((row) => row.status === "late").length;
    const absent = rows.filter((row) => row.status === "absent").length;
    const makeUp = rows.filter((row) => row.status === "make_up").length;

    const completedRows = rows.filter(
      (row) => row.clock_in_at && row.clock_out_at
    );

    const totalAttendanceHours = completedRows.reduce((sum, row) => {
      return sum + calculateHours(row.clock_in_at, row.clock_out_at);
    }, 0);

    const totalServiceHours = rows.reduce((sum, row) => {
      return sum + getReportableServiceHours(row);
    }, 0);

    const happyScoresIn = rows
      .map((row) => row.happy_score_in)
      .filter((score) => typeof score === "number");

    const happyScoresOut = rows
      .map((row) => row.happy_score_out)
      .filter((score) => typeof score === "number");

    return {
      totalRows,
      present,
      late,
      absent,
      makeUp,
      totalAttendanceHours: roundHours(totalAttendanceHours),
      totalServiceHours: roundHours(totalServiceHours),
      avgHappyIn: average(happyScoresIn),
      avgHappyOut: average(happyScoresOut),
    };
  }

  function buildHappyScoreSummary(rows) {
    const completeScoreRows = rows.filter(
      (row) =>
        typeof row.happy_score_in === "number" &&
        typeof row.happy_score_out === "number"
    );

    const scoreInValues = rows
      .map((row) => row.happy_score_in)
      .filter((score) => typeof score === "number");

    const scoreOutValues = rows
      .map((row) => row.happy_score_out)
      .filter((score) => typeof score === "number");

    const changeValues = completeScoreRows.map(
      (row) => Number(row.happy_score_out) - Number(row.happy_score_in)
    );

    const improved = changeValues.filter((value) => value > 0).length;
    const declined = changeValues.filter((value) => value < 0).length;
    const unchanged = changeValues.filter((value) => value === 0).length;

    return {
      scoreRecords: rows.length,
      completeScoreRecords: completeScoreRows.length,
      avgHappyIn: average(scoreInValues),
      avgHappyOut: average(scoreOutValues),
      avgChange: changeValues.length ? average(changeValues) : "-",
      improved,
      declined,
      unchanged,
    };
  }

  function buildHappyParticipantComparison(rows) {
    const participantMap = new Map();

    rows.forEach((row) => {
      const participantId =
        row.participant_id || row.participants?.participant_code || row.id;

      const participantName = `${row.participants?.first_name || ""} ${
        row.participants?.last_name || ""
      }`.trim();

      if (!participantMap.has(participantId)) {
        participantMap.set(participantId, {
          id: participantId,
          clientId: row.participants?.participant_code || "",
          participantName,
          program: row.participants?.programs?.name || "",
          records: 0,
          scoreInValues: [],
          scoreOutValues: [],
          changeValues: [],
        });
      }

      const item = participantMap.get(participantId);
      item.records += 1;

      if (typeof row.happy_score_in === "number") {
        item.scoreInValues.push(row.happy_score_in);
      }

      if (typeof row.happy_score_out === "number") {
        item.scoreOutValues.push(row.happy_score_out);
      }

      if (
        typeof row.happy_score_in === "number" &&
        typeof row.happy_score_out === "number"
      ) {
        item.changeValues.push(row.happy_score_out - row.happy_score_in);
      }
    });

    return Array.from(participantMap.values())
      .map((item) => {
        const avgChange = item.changeValues.length
          ? Number(average(item.changeValues))
          : null;

        return {
          ...item,
          avgIn: average(item.scoreInValues),
          avgOut: average(item.scoreOutValues),
          avgChange,
          trend:
            avgChange === null
              ? "No complete scores"
              : avgChange > 0
              ? "Improved"
              : avgChange < 0
              ? "Declined"
              : "Unchanged",
        };
      })
      .sort((a, b) => {
        const aChange = typeof a.avgChange === "number" ? a.avgChange : -999;
        const bChange = typeof b.avgChange === "number" ? b.avgChange : -999;

        return bChange - aChange;
      });
  }

  function buildServiceCategorySummary(rows) {
    const categoryMap = new Map();

    rows.forEach((row) => {
      const serviceRowsForRecord = row.attendance_service_hours || [];

      serviceRowsForRecord.forEach((serviceRow) => {
        if (serviceRow.approval_status && serviceRow.approval_status !== "approved") {
          return;
        }

        const hours = Number(serviceRow.hours || 0);

        if (hours <= 0) return;

        const key = serviceRow.service_categories?.id || "uncategorized";
        const name = serviceRow.service_categories?.name || "Uncategorized";

        if (!categoryMap.has(key)) {
          categoryMap.set(key, {
            id: key,
            name,
            hours: 0,
          });
        }

        categoryMap.get(key).hours += hours;
      });
    });

    return Array.from(categoryMap.values())
      .map((row) => ({
        ...row,
        hours: roundHours(row.hours),
      }))
      .sort((a, b) => b.hours - a.hours);
  }

  function buildGrantExportRow(row) {
    return {
      "Client ID": row.client_id,
      Age: row.age,
      "Zip Code": row.zip_code,
      "Date of Lesson": formatDateForGrant(row.date_of_lesson),
      "Lesson Name or Topic": row.service_category,
      "Details of Lesson": row.lesson_topic || "",
      "Gaitway Mentor/Coach": row.gaitway_mentor_coach,
      "Lesson Hours (Units)": roundHours(row.lesson_hours_units),
    };
  }

  function createGrantWorksheet(rows) {
    const exportRows = rows.map(buildGrantExportRow);

    const worksheet = XLSX.utils.json_to_sheet(exportRows, {
      header: GRANT_EXPORT_COLUMNS,
    });

    if (exportRows.length === 0) {
      XLSX.utils.sheet_add_aoa(worksheet, [GRANT_EXPORT_COLUMNS], {
        origin: "A1",
      });
    }

    worksheet["!cols"] = GRANT_COLUMN_WIDTHS;

    return worksheet;
  }

  function exportGrantExcel() {
    if (loadedGrantRange !== currentGrantRange || grantRowsLoading) {
      alert("Please wait until all grant report data has finished loading.");
      return;
    }

    if (grantRowsError) {
      alert(
        "The complete grant report data could not be loaded. Please refresh and try again."
      );
      return;
    }

    if (grantExportRows.length === 0) {
      alert(
        "There is no grant report information to download for the selected dates and filters."
      );
      return;
    }

    const workbook = XLSX.utils.book_new();
    const exportGroups = getGrantProgramGroupsForExport();

    exportGroups.forEach((group) => {
      const worksheet = createGrantWorksheet(group.rows);
      const safeSheetName = sanitizeSheetName(group.program);

      XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);
    });

    const exportedPrograms = exportGroups
      .map((group) => group.program)
      .join("-")
      .replace(/\s+/g, "-")
      .toLowerCase();

    const fileName = `gaitway-grant-report-${exportedPrograms || "programs"}-${
      grantStartDate || "all"
    }-to-${grantEndDate || "all"}.xlsx`;

    XLSX.writeFile(workbook, fileName);

    supabase.from("report_exports").insert({
      report_type: "grant_report",
      start_date: grantStartDate || null,
      end_date: grantEndDate || null,
      filters: {
        program_id: programFilter || "all_programs",
        service_category_id: categoryFilter || null,
        row_count: grantExportRows.length,
        approved_only: true,
        grouped_by_program: true,
        exported_programs: exportGroups.map((group) => group.program),
        grant_template_columns_only: true,
      },
    });
  }

  function exportHappyScoreExcel() {
    const exportRows = happyRows.map((row) => {
      const happyIn =
        typeof row.happy_score_in === "number" ? row.happy_score_in : "";

      const happyOut =
        typeof row.happy_score_out === "number" ? row.happy_score_out : "";

      const change =
        typeof row.happy_score_in === "number" &&
        typeof row.happy_score_out === "number"
          ? row.happy_score_out - row.happy_score_in
          : "";

      return {
        Date: row.attendance_date,
        "Client ID": row.participants?.participant_code || "",
        Participant: `${row.participants?.first_name || ""} ${
          row.participants?.last_name || ""
        }`.trim(),
        Program: row.participants?.programs?.name || "",
        Schedule:
          row.scheduled_shifts?.title ||
          row.manual_schedule_name ||
          "Unscheduled / Make-Up Shift",
        "Happy Score In": happyIn,
        "Happy Score Out": happyOut,
        Change: change,
        Status: formatStatusLabel(row.status),
      };
    });

    if (exportRows.length === 0) {
      alert("There is no happy score data to export.");
      return;
    }

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    worksheet["!cols"] = [
      { wch: 14 },
      { wch: 14 },
      { wch: 24 },
      { wch: 16 },
      { wch: 28 },
      { wch: 16 },
      { wch: 16 },
      { wch: 12 },
      { wch: 14 },
    ];

    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, "Happy Scores");

    XLSX.writeFile(
      workbook,
      `gaitway-happy-score-${happyRange}-${happyDateRange.start}-to-${happyDateRange.end}.xlsx`
    );
  }

  function exportOperationalExcel(rows, label) {
    const exportRows = rows.map((row) => {
      const corrections = getAttendanceCorrections(row, timeCorrections);

      return {
        Date: row.attendance_date,
        "Client ID": row.participants?.participant_code || "",
        Participant: `${row.participants?.first_name || ""} ${
          row.participants?.last_name || ""
        }`.trim(),
        Program: row.participants?.programs?.name || "",
        Schedule:
          row.scheduled_shifts?.title ||
          row.manual_schedule_name ||
          "Unscheduled / Make-Up Shift",
        "Clock In": row.clock_in_at ? formatTime(row.clock_in_at) : "",
        "Clock Out": row.clock_out_at ? formatTime(row.clock_out_at) : "",
        "Attendance Hours": calculateHours(row.clock_in_at, row.clock_out_at),
        "Service Hours": getReportableServiceHours(row),
        "Happy Score In": row.happy_score_in ?? "",
        "Happy Score Out": row.happy_score_out ?? "",
        Status: formatStatusLabel(row.status),
        "Record History": getAttendanceLabelSummary(row, corrections),
        "Time Corrections": corrections.length,
      };
    });

    if (exportRows.length === 0) {
      alert("There is no data to export.");
      return;
    }

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    worksheet["!cols"] = [
      { wch: 14 },
      { wch: 14 },
      { wch: 24 },
      { wch: 16 },
      { wch: 30 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
    ];

    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(workbook, worksheet, label);

    XLSX.writeFile(workbook, `gaitway-${label.toLowerCase()}-report.xlsx`);
  }

  function sanitizeSheetName(value) {
    return String(value || "Program")
      .replace(/[:\\/?*[\]]/g, "")
      .slice(0, 31);
  }

  function calculateHours(clockInAt, clockOutAt) {
    if (!clockInAt || !clockOutAt) return 0;

    const start = new Date(clockInAt);
    const end = new Date(clockOutAt);
    const diffMs = end.getTime() - start.getTime();

    if (diffMs <= 0) return 0;

    return roundHours(diffMs / 1000 / 60 / 60);
  }

  function calculateAge(dateOfBirth) {
    if (!dateOfBirth) return "";

    const birthDate = new Date(`${dateOfBirth}T00:00:00`);
    const today = new Date();

    if (Number.isNaN(birthDate.getTime())) return "";

    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDifference = today.getMonth() - birthDate.getMonth();
    const dayDifference = today.getDate() - birthDate.getDate();

    if (monthDifference < 0 || (monthDifference === 0 && dayDifference < 0)) {
      age -= 1;
    }

    return age >= 0 ? age : "";
  }

  function roundHours(value) {
    return Math.round(Number(value || 0) * 100) / 100;
  }

  function average(values) {
    if (!values.length) return "-";

    const total = values.reduce((sum, value) => sum + Number(value), 0);

    return Math.round((total / values.length) * 10) / 10;
  }

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatDateForGrant(value) {
    if (!value) return "";

    const date = new Date(`${value}T00:00:00`);

    if (Number.isNaN(date.getTime())) return value;

    const month = date.getMonth() + 1;
    const day = date.getDate();
    const year = date.getFullYear();

    return `${month}/${day}/${year}`;
  }

  function formatTime(value) {
    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function formatHours(value) {
    return Number(value || 0).toFixed(2);
  }

  function formatChange(value) {
    if (typeof value !== "number") return "-";

    if (value > 0) return `+${value.toFixed(1)}`;
    return value.toFixed(1);
  }

  function formatStatusLabel(status) {
    const labels = {
      scheduled: "Scheduled",
      present: "Present",
      late: "Late",
      absent: "Absent",
      make_up: "Make-Up",
      excused: "Excused",
      cancelled: "Cancelled",
      clocked_in: "Clocked In",
      clocked_out: "Clocked Out",
      not_started: "Not Started",
    };

    return labels[status] || status;
  }

  function getStatusVariant(status) {
    if (status === "present") return "success";
    if (status === "late") return "warning";
    if (status === "make_up") return "warning";
    if (status === "absent") return "danger";
    if (status === "excused") return "warning";
    if (status === "cancelled") return "danger";

    return "default";
  }

  function getTrendVariant(trend) {
    if (trend === "Improved") return "success";
    if (trend === "Declined") return "danger";
    if (trend === "Unchanged") return "warning";

    return "default";
  }

  function parseLocalDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function toLocalDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

  function getPaginatedRows(rows) {
    const startIndex = (reportPage - 1) * REPORT_PAGE_SIZE;
    return rows.slice(startIndex, startIndex + REPORT_PAGE_SIZE);
  }

  function updateReportFilter(setter, value) {
    setReportPage(1);
    setter(value);
  }

  function renderPagination(totalRows) {
    if (totalRows <= REPORT_PAGE_SIZE) return null;

    const totalPages = Math.ceil(totalRows / REPORT_PAGE_SIZE);
    const firstResult = (reportPage - 1) * REPORT_PAGE_SIZE + 1;
    const lastResult = Math.min(reportPage * REPORT_PAGE_SIZE, totalRows);

    return (
      <div className="reports-pagination">
        <p className="muted">
          Showing {firstResult}-{lastResult} of {totalRows}
        </p>

        <div className="pagination-actions">
          <Button
            variant="secondary"
            onClick={() => setReportPage((page) => Math.max(1, page - 1))}
            disabled={reportPage === 1}
          >
            Previous
          </Button>

          <span>
            Page {reportPage} of {totalPages}
          </span>

          <Button
            variant="secondary"
            onClick={() =>
              setReportPage((page) => Math.min(totalPages, page + 1))
            }
            disabled={reportPage === totalPages}
          >
            Next
          </Button>
        </div>
      </div>
    );
  }

  function renderSummaryCards(summary) {
    return (
      <div className="stats-grid reports-stats-grid">
        <Card>
          <p className="stat__label">Records</p>
          <h3 className="stat__value">{summary.totalRows}</h3>
        </Card>

        <Card>
          <p className="stat__label">Attendance Hours</p>
          <h3 className="stat__value">
            {formatHours(summary.totalAttendanceHours)}
          </h3>
        </Card>

        <Card>
          <p className="stat__label">Service Hours</p>
          <h3 className="stat__value">
            {formatHours(summary.totalServiceHours)}
          </h3>
        </Card>

        <Card>
          <p className="stat__label">Present</p>
          <h3 className="stat__value">{summary.present}</h3>
        </Card>

        <Card>
          <p className="stat__label">Late</p>
          <h3 className="stat__value">{summary.late}</h3>
        </Card>

        <Card>
          <p className="stat__label">Absent</p>
          <h3 className="stat__value">{summary.absent}</h3>
        </Card>

        <Card>
          <p className="stat__label">Make-Up</p>
          <h3 className="stat__value">{summary.makeUp}</h3>
        </Card>

        <Card>
          <p className="stat__label">Avg Happy In</p>
          <h3 className="stat__value">{summary.avgHappyIn}</h3>
        </Card>

        <Card>
          <p className="stat__label">Avg Happy Out</p>
          <h3 className="stat__value">{summary.avgHappyOut}</h3>
        </Card>
      </div>
    );
  }

  function renderServiceSummary(rows) {
    if (!rows.length) {
      return (
        <Card>
          <h3>Service Summary</h3>
          <p className="muted">No service hours were found for this date range.</p>
        </Card>
      );
    }

    return (
      <Card>
        <div className="card-header">
          <div>
            <h3>Service Summary</h3>
            <p className="muted">Service hours organized by category.</p>
          </div>
        </div>

        <div className="service-summary-list">
          {rows.map((row) => (
            <div key={row.id} className="service-summary-row">
              <span>{row.name}</span>
              <strong>{formatHours(row.hours)} hrs</strong>
            </div>
          ))}
        </div>
      </Card>
    );
  }

  function renderAttendanceTable(rows) {
    const paginatedRows = getPaginatedRows(rows);

    return (
      <Card>
        <div className="card-header">
          <div>
            <h3>Attendance Details</h3>
            <p className="muted">{rows.length} record(s) found.</p>
          </div>
        </div>

        <div className="table-wrap reports-desktop-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Client ID</th>
                <th>Participant</th>
                <th>Program</th>
                <th>Schedule</th>
                <th>Clock In</th>
                <th>Clock Out</th>
                <th>Attendance Hours</th>
                <th>Service Hours</th>
                <th>Happy Scores</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan="11" className="empty-cell">
                    No records found.
                  </td>
                </tr>
              )}

              {paginatedRows.map((row) => (
                <tr key={row.id}>
                  <td>{formatDate(row.attendance_date)}</td>

                  <td>
                    <strong>{row.participants?.participant_code}</strong>
                  </td>

                  <td>
                    {row.participants?.first_name} {row.participants?.last_name}
                  </td>

                  <td>{row.participants?.programs?.name || "-"}</td>

                  <td>
                    {row.scheduled_shifts?.title ||
                      row.manual_schedule_name ||
                      "Unscheduled / Make-Up Shift"}
                  </td>

                  <td>{formatTime(row.clock_in_at)}</td>

                  <td>{formatTime(row.clock_out_at)}</td>

                  <td>
                    {formatHours(
                      calculateHours(row.clock_in_at, row.clock_out_at)
                    )}
                  </td>

                  <td>{formatHours(getReportableServiceHours(row))}</td>

                  <td>
                    In: {row.happy_score_in ?? "-"} / Out:{" "}
                    {row.happy_score_out ?? "-"}
                  </td>

                  <td>
                    <Badge variant={getStatusVariant(row.status)}>
                      {formatStatusLabel(row.status)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="reports-mobile-list">
          {rows.length === 0 && (
            <div className="empty-state">
              <p>No records found.</p>
            </div>
          )}

          {paginatedRows.map((row) => (
            <details className="report-mobile-card" key={row.id}>
              <summary>
                <div className="report-mobile-card__top">
                  <div className="report-mobile-card__name">
                    <span>{formatDate(row.attendance_date)}</span>
                    <strong>
                      {row.participants?.participant_code} ·{" "}
                      {row.participants?.first_name}{" "}
                      {row.participants?.last_name}
                    </strong>
                  </div>

                  <Badge variant={getStatusVariant(row.status)}>
                    {formatStatusLabel(row.status)}
                  </Badge>
                </div>

                <div className="report-mobile-card__meta">
                  <span>{row.participants?.programs?.name || "-"}</span>
                  <span>
                    {row.scheduled_shifts?.title ||
                      row.manual_schedule_name ||
                      "Unscheduled / Make-Up Shift"}
                  </span>
                  <span>
                    {formatTime(row.clock_in_at)} -{" "}
                    {formatTime(row.clock_out_at)}
                  </span>
                </div>
              </summary>

              <div className="report-mobile-card__body">
                <div className="report-mobile-detail">
                  <span>Attendance Hours</span>
                  <strong>
                    {formatHours(
                      calculateHours(row.clock_in_at, row.clock_out_at)
                    )}
                  </strong>
                </div>

                <div className="report-mobile-detail">
                  <span>Service Hours</span>
                  <strong>{formatHours(getReportableServiceHours(row))}</strong>
                </div>

                <div className="report-mobile-detail">
                  <span>Happy Scores</span>
                  <strong>
                    In: {row.happy_score_in ?? "-"} / Out:{" "}
                    {row.happy_score_out ?? "-"}
                  </strong>
                </div>
              </div>
            </details>
          ))}
        </div>

        {renderPagination(rows.length)}
      </Card>
    );
  }

  function renderGrantPreview() {
    const paginatedGroups = groupRowsByProgram(
      getPaginatedRows(filteredGrantRows)
    );

    return (
      <>
        {grantRowsByProgram.length === 0 && (
          <Card>
            <h3>Grant Preview</h3>
            <p className="muted">
              No grant report information was found for the selected dates and
              filters.
            </p>
          </Card>
        )}

        {paginatedGroups.map((group) => {
          const totalHours = group.rows.reduce(
            (sum, row) => sum + Number(row.lesson_hours_units || 0),
            0
          );

          return (
            <Card key={group.program_id}>
              <div className="card-header">
                <div>
                  <p className="eyebrow">Program Preview</p>
                  <h3>{group.program}</h3>
                  <p className="muted">
                    {group.rows.length} entries · {formatHours(totalHours)} hours
                  </p>
                </div>
              </div>

              <div className="table-wrap grant-desktop-table">
                <table>
                  <thead>
                    <tr>
                      {GRANT_EXPORT_COLUMNS.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {group.rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.client_id}</strong>
                        </td>
                        <td>{row.age || "-"}</td>
                        <td>{row.zip_code || "-"}</td>
                        <td>{formatDateForGrant(row.date_of_lesson)}</td>
                        <td>{row.service_category}</td>
                        <td>{row.lesson_topic || "-"}</td>
                        <td>{row.gaitway_mentor_coach || "-"}</td>
                        <td>{formatHours(row.lesson_hours_units)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grant-mobile-list">
                {group.rows.map((row) => (
                  <div key={row.id} className="grant-mobile-card">
                    <div className="grant-mobile-card__header">
                      <div>
                        <span>Client ID</span>
                        <strong>{row.client_id || "-"}</strong>
                      </div>

                      <Badge variant="success">
                        {formatHours(row.lesson_hours_units)} hrs
                      </Badge>
                    </div>

                    <div className="grant-mobile-card__grid">
                      <div>
                        <span>Age</span>
                        <strong>{row.age || "-"}</strong>
                      </div>

                      <div>
                        <span>Zip Code</span>
                        <strong>{row.zip_code || "-"}</strong>
                      </div>

                      <div>
                        <span>Date of Lesson</span>
                        <strong>{formatDateForGrant(row.date_of_lesson)}</strong>
                      </div>

                      <div>
                        <span>Lesson Name or Topic</span>
                        <strong>{row.service_category || "-"}</strong>
                      </div>

                      <div>
                        <span>Details of Lesson</span>
                        <strong>{row.lesson_topic || "-"}</strong>
                      </div>

                      <div>
                        <span>Gaitway Mentor/Coach</span>
                        <strong>{row.gaitway_mentor_coach || "-"}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}

        {renderPagination(filteredGrantRows.length)}
      </>
    );
  }

  function renderHappyScoresTab() {
    const paginatedComparison = getPaginatedRows(
      happyParticipantComparison
    );

    return (
      <>
        <Card>
          <div className="report-action-header">
            <div>
              <p className="eyebrow">Engagement Report</p>
              <h3>Happy Score Trends</h3>
              <p className="muted">Score changes by participant and date range.</p>
            </div>

            <Button onClick={exportHappyScoreExcel}>
              <Download size={17} />
              Export Happy Scores
            </Button>
          </div>

          <div className="toolbar toolbar--wrap report-filter-toolbar">
            <Select
              id="happy-range"
              label="Report Type"
              value={happyRange}
              onChange={(event) =>
                updateReportFilter(setHappyRange, event.target.value)
              }
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </Select>

            {happyRange === "daily" && (
              <Input
                id="happy-date"
                label="Date"
                type="date"
                value={happyDate}
                onChange={(event) =>
                  updateReportFilter(setHappyDate, event.target.value)
                }
              />
            )}

            {happyRange === "weekly" && (
              <Input
                id="happy-week"
                label="Week Start"
                type="date"
                value={happyWeekStart}
                onChange={(event) =>
                  updateReportFilter(
                    setHappyWeekStart,
                    getStartOfWeek(event.target.value)
                  )
                }
              />
            )}

            {happyRange === "monthly" && (
              <Input
                id="happy-month"
                label="Month"
                type="month"
                value={happyMonthValue}
                onChange={(event) =>
                  updateReportFilter(setHappyMonthValue, event.target.value)
                }
              />
            )}

            <Select
              id="happy-program"
              label="Program"
              value={happyProgramFilter}
              onChange={(event) =>
                updateReportFilter(setHappyProgramFilter, event.target.value)
              }
            >
              <option value="">All programs</option>
              {programs.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </Select>

            <Select
              id="happy-participant"
              label="Participant"
              value={happyParticipantFilter}
              onChange={(event) =>
                updateReportFilter(
                  setHappyParticipantFilter,
                  event.target.value
                )
              }
            >
              <option value="">All participants</option>
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.participant_code} - {participant.first_name}{" "}
                  {participant.last_name}
                </option>
              ))}
            </Select>
          </div>
        </Card>

        <div className="stats-grid reports-stats-grid">
          <Card>
            <p className="stat__label">Range</p>
            <h3 className="stat__value stat__value--small">
              {happyDateRange.label}
            </h3>
          </Card>

          <Card>
            <p className="stat__label">Score Sessions</p>
            <h3 className="stat__value">{happySummary.scoreRecords}</h3>
          </Card>

          <Card>
            <p className="stat__label">Complete In/Out</p>
            <h3 className="stat__value">
              {happySummary.completeScoreRecords}
            </h3>
          </Card>

          <Card>
            <p className="stat__label">Avg In</p>
            <h3 className="stat__value">{happySummary.avgHappyIn}</h3>
          </Card>

          <Card>
            <p className="stat__label">Avg Out</p>
            <h3 className="stat__value">{happySummary.avgHappyOut}</h3>
          </Card>

          <Card>
            <p className="stat__label">Avg Change</p>
            <h3 className="stat__value">{happySummary.avgChange}</h3>
          </Card>
        </div>

        <Card>
          <div className="card-header">
            <div>
              <h3>Participant Comparison</h3>
              <p className="muted">Average score changes by participant.</p>
            </div>
          </div>

          <div className="table-wrap happy-desktop-table">
            <table>
              <thead>
                <tr>
                  <th>Client ID</th>
                  <th>Participant</th>
                  <th>Program</th>
                  <th>Score Sessions</th>
                  <th>Avg In</th>
                  <th>Avg Out</th>
                  <th>Avg Change</th>
                  <th>Trend</th>
                </tr>
              </thead>

              <tbody>
                {happyParticipantComparison.length === 0 && (
                  <tr>
                    <td colSpan="8" className="empty-cell">
                      No happy score data found.
                    </td>
                  </tr>
                )}

                {paginatedComparison.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.clientId}</strong>
                    </td>

                    <td>{row.participantName || "-"}</td>
                    <td>{row.program || "-"}</td>
                    <td>{row.records}</td>
                    <td>{row.avgIn}</td>
                    <td>{row.avgOut}</td>
                    <td>{formatChange(row.avgChange)}</td>
                    <td>
                      <Badge variant={getTrendVariant(row.trend)}>
                        {row.trend}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="reports-mobile-list">
            {happyParticipantComparison.length === 0 && (
              <div className="empty-state">
                <p>No happy score data found.</p>
              </div>
            )}

            {paginatedComparison.map((row) => (
              <div key={row.id} className="report-mobile-card report-mobile-card--static">
                <div className="report-mobile-card__top">
                  <div className="report-mobile-card__name">
                    <span>{row.clientId || "-"}</span>
                    <strong>{row.participantName || "-"}</strong>
                  </div>

                  <Badge variant={getTrendVariant(row.trend)}>
                    {row.trend}
                  </Badge>
                </div>

                <div className="report-mobile-card__body">
                  <div className="report-mobile-detail">
                    <span>Program</span>
                    <strong>{row.program || "-"}</strong>
                  </div>

                  <div className="report-mobile-detail">
                    <span>Sessions</span>
                    <strong>{row.records}</strong>
                  </div>

                  <div className="report-mobile-detail">
                    <span>Avg In</span>
                    <strong>{row.avgIn}</strong>
                  </div>

                  <div className="report-mobile-detail">
                    <span>Avg Out</span>
                    <strong>{row.avgOut}</strong>
                  </div>

                  <div className="report-mobile-detail">
                    <span>Avg Change</span>
                    <strong>{formatChange(row.avgChange)}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {renderPagination(happyParticipantComparison.length)}
        </Card>
      </>
    );
  }

  function renderParticipantTab() {
    return (
      <>
        <Card>
          <div className="report-action-header">
            <div>
              <p className="eyebrow">Participant Report</p>
              <h3>Participant Attendance</h3>
              <p className="muted">Review attendance for one participant or all participants.</p>
            </div>

            <Button onClick={() => exportOperationalExcel(participantRows, "Participant")}>
              <Download size={17} />
              Export Participant Report
            </Button>
          </div>

          <div className="toolbar toolbar--wrap report-filter-toolbar">
            <Select
              id="participant-report"
              label="Participant"
              value={participantReportId}
              onChange={(event) =>
                updateReportFilter(setParticipantReportId, event.target.value)
              }
            >
              <option value="">All participants</option>
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.participant_code} - {participant.first_name}{" "}
                  {participant.last_name}
                </option>
              ))}
            </Select>

            <Input
              id="participant-start"
              label="Start Date"
              type="date"
              value={participantStartDate}
              onChange={(event) =>
                updateReportFilter(setParticipantStartDate, event.target.value)
              }
            />

            <Input
              id="participant-end"
              label="End Date"
              type="date"
              value={participantEndDate}
              onChange={(event) =>
                updateReportFilter(setParticipantEndDate, event.target.value)
              }
            />
          </div>
        </Card>

        {renderSummaryCards(participantSummary)}
        {renderServiceSummary(participantServiceSummary)}
        {renderAttendanceTable(participantRows)}
      </>
    );
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Reporting</p>
          <h2>Reports</h2>
        </div>

        <Button variant="secondary" onClick={refreshReports} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="report-tabs">
          {reportTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={
                activeTab === tab.id
                  ? "report-tab report-tab--active"
                  : "report-tab"
              }
              onClick={() => updateReportFilter(setActiveTab, tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      {activeTab === "daily" && (
        <>
          <Card>
            <div className="report-action-header">
              <div>
                <p className="eyebrow">Daily Operations</p>
                <h3>Daily Report</h3>
              </div>

              <Button onClick={() => exportOperationalExcel(dailyRows, "Daily")}>
                <Download size={17} />
                Export Daily Report
              </Button>
            </div>

            <div className="toolbar toolbar--wrap report-filter-toolbar">
              <Input
                id="daily-date"
                label="Date"
                type="date"
                value={selectedDate}
                onChange={(event) =>
                  updateReportFilter(setSelectedDate, event.target.value)
                }
              />
            </div>
          </Card>

          {renderSummaryCards(dailySummary)}
          {renderServiceSummary(dailyServiceSummary)}
          {renderAttendanceTable(dailyRows)}
        </>
      )}

      {activeTab === "weekly" && (
        <>
          <Card>
            <div className="report-action-header">
              <div>
                <p className="eyebrow">Weekly Review</p>
                <h3>Weekly Report</h3>
                <p className="muted">
                  {formatDate(weeklyRange.start)} - {formatDate(weeklyRange.end)}
                </p>
              </div>

              <Button onClick={() => exportOperationalExcel(weeklyRows, "Weekly")}>
                <Download size={17} />
                Export Weekly Report
              </Button>
            </div>

            <div className="toolbar toolbar--wrap report-filter-toolbar">
              <Input
                id="week-start"
                label="Week Start"
                type="date"
                value={weekStart}
                onChange={(event) =>
                  updateReportFilter(
                    setWeekStart,
                    getStartOfWeek(event.target.value)
                  )
                }
              />
            </div>
          </Card>

          {renderSummaryCards(weeklySummary)}
          {renderServiceSummary(weeklyServiceSummary)}
          {renderAttendanceTable(weeklyRows)}
        </>
      )}

      {activeTab === "monthly" && (
        <>
          <Card>
            <div className="report-action-header">
              <div>
                <p className="eyebrow">Monthly Summary</p>
                <h3>Monthly Report</h3>
                <p className="muted">
                  {formatDate(monthlyRange.start)} -{" "}
                  {formatDate(monthlyRange.end)}
                </p>
              </div>

              <Button onClick={() => exportOperationalExcel(monthlyRows, "Monthly")}>
                <Download size={17} />
                Export Monthly Report
              </Button>
            </div>

            <div className="toolbar toolbar--wrap report-filter-toolbar">
              <Input
                id="month"
                label="Month"
                type="month"
                value={monthValue}
                onChange={(event) =>
                  updateReportFilter(setMonthValue, event.target.value)
                }
              />
            </div>
          </Card>

          {renderSummaryCards(monthlySummary)}
          {renderServiceSummary(monthlyServiceSummary)}
          {renderAttendanceTable(monthlyRows)}
        </>
      )}

      {activeTab === "participant" && renderParticipantTab()}

      {activeTab === "grant" && (
        <>
          <div className="stats-grid reports-stats-grid">
            <Card>
              <p className="stat__label">Report Entries</p>
              <h3 className="stat__value">{grantSummary.totalRows}</h3>
            </Card>

            <Card>
              <p className="stat__label">Service Hours</p>
              <h3 className="stat__value">
                {formatHours(grantSummary.totalHours)}
              </h3>
            </Card>

            {grantSummary.programs.slice(0, 4).map((program) => (
              <Card key={program.program}>
                <p className="stat__label">{program.program}</p>
                <h3 className="stat__value">{formatHours(program.hours)}</h3>
              </Card>
            ))}
          </div>

          <Card>
            <div className="report-action-header">
              <div>
                <p className="eyebrow">Grant Export</p>
                <h3>Grant Template</h3>
                <p className="muted">
                  Your Excel file will include the dates, program, and service
                  category selected below. Participants excluded from grant
                  reporting will not appear.
                </p>
              </div>

              <Button
                onClick={exportGrantExcel}
                disabled={
                  grantRowsLoading || loadedGrantRange !== currentGrantRange
                }
              >
                <Download size={17} />
                {grantRowsLoading
                  ? "Loading Grant Data..."
                  : "Export Grant Template"}
              </Button>
            </div>

            {grantRowsError && (
              <div className="form-error" role="alert">
                The complete grant report data could not be loaded. Please refresh
                and try again. No export was created.
              </div>
            )}

            <div className="toolbar toolbar--wrap report-filter-toolbar">
              <Input
                id="grant-start-date"
                label="Start Date"
                type="date"
                value={grantStartDate}
                onChange={(event) =>
                  updateReportFilter(setGrantStartDate, event.target.value)
                }
              />

              <Input
                id="grant-end-date"
                label="End Date"
                type="date"
                value={grantEndDate}
                onChange={(event) =>
                  updateReportFilter(setGrantEndDate, event.target.value)
                }
              />

              <Select
                id="grant-program"
                label="Program"
                value={programFilter}
                onChange={(event) =>
                  updateReportFilter(setProgramFilter, event.target.value)
                }
              >
                <option value="">All programs</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.name}
                  </option>
                ))}
              </Select>

              <Select
                id="grant-category"
                label="Service Category"
                value={categoryFilter}
                onChange={(event) =>
                  updateReportFilter(setCategoryFilter, event.target.value)
                }
              >
                <option value="">All categories</option>
                {serviceCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </div>

            <p className="muted">
              Select a program, or choose All programs to include everyone.
            </p>
          </Card>

          {renderGrantPreview()}
        </>
      )}

      {activeTab === "happy" && renderHappyScoresTab()}
    </div>
  );
}

function todayDateString() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getStartOfWeek(dateString) {
  const date = parseLocalDateGlobal(dateString);
  const day = date.getDay();
  const diff = date.getDate() - day;

  const start = new Date(date);
  start.setDate(diff);

  return toLocalDateStringGlobal(start);
}

function parseLocalDateGlobal(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toLocalDateStringGlobal(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default ReportsPage;
