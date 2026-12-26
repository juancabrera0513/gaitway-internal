import { useEffect, useMemo, useRef, useState } from "react";
import { Edit, Plus, RefreshCcw, Search, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { autoMarkAbsencesForEndedShifts } from "../../lib/attendanceAutomation";
import { recalculateAttendanceServiceHours } from "../../lib/serviceHours";
import {
  buildServiceAllocations,
  createServiceAllocationForFirstGap,
  getServiceEditorSummary,
  isAttendanceServiceMetadataOnlyEdit,
  resolveEditedDateTime,
  saveAttendanceServiceEdit,
  saveAttendanceServiceMetadataEdit,
  toDatetimeLocal,
  validateAttendanceServiceEdit,
  validateAttendanceServiceMetadataEdit,
} from "../../lib/attendanceServiceEditor";
import {
  getAttendanceCorrections,
  getAttendanceLabels,
  getCorrectionChanges,
} from "../../lib/attendanceLabels";
import {
  ATTENDANCE_PAGE_SIZE,
  getAttendancePagination,
} from "../../lib/attendancePagination";
import {
  attendanceFiltersHaveNoMatches,
  fetchAttendanceRecordsPage,
  getMatchingAttendanceParticipantIds,
} from "../../lib/attendanceRecords";
import { fetchCompleteReadOnlyTable } from "../../lib/supabaseReadPagination";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const statusOptions = ["present", "late", "absent", "make_up"];
const LATE_GRACE_PERIOD_MINUTES = 15;

const emptyEditForm = {
  happy_score_in: "",
  happy_score_out: "",
  status: "",
  manual_schedule_name: "",
  adjustment_reason: "",
};

const emptyManualForm = {
  participant_id: "",
  scheduled_shift_id: "",
  manual_schedule_name: "",
  attendance_date: "",
  clock_in_at: "",
  clock_out_at: "",
  happy_score_in: "",
  happy_score_out: "",
  status: "present",
  adjustment_reason: "",
};

const emptyServiceEditForm = {
  clock_in_at: "",
  clock_out_at: "",
  allocations: [],
  original_allocation_count: 0,
  adjustment_reason: "",
};

function AttendancePage() {
  const [records, setRecords] = useState([]);
  const [attendanceTotal, setAttendanceTotal] = useState(0);
  const [timeCorrections, setTimeCorrections] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [participantSearchRows, setParticipantSearchRows] = useState([]);
  const [scheduleAssignments, setScheduleAssignments] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  const [search, setSearch] = useState("");
  const [participantFilter, setParticipantFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [attendancePage, setAttendancePage] = useState(1);
  const [referencesLoaded, setReferencesLoaded] = useState(false);
  const [attendanceRefreshVersion, setAttendanceRefreshVersion] = useState(0);
  const [loading, setLoading] = useState(true);

  const [editingRecord, setEditingRecord] = useState(null);
  const [editForm, setEditForm] = useState(emptyEditForm);
  const [serviceEditingRecord, setServiceEditingRecord] = useState(null);
  const [serviceEditForm, setServiceEditForm] = useState(emptyServiceEditForm);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualForm, setManualForm] = useState(emptyManualForm);
  const [saving, setSaving] = useState(false);

  const editFormRef = useRef(null);
  const serviceEditFormRef = useRef(null);
  const manualFormRef = useRef(null);
  const attendanceRecordsRef = useRef(null);
  const attendanceRequestIdRef = useRef(0);

  async function initAttendancePage() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadReferenceData();
    setReferencesLoaded(true);
  }

  async function loadReferenceData() {
    const [
      correctionsResult,
      participantRowsResult,
      schedulesResult,
      categoriesResult,
      topicsResult,
      staffResult,
    ] = await Promise.all([
      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "attendance_time_corrections",
        columns: `
              id,
              attendance_record_id,
              clock_session_id,
              participant_id,
              attendance_date,
              previous_clock_in_at,
              new_clock_in_at,
              previous_clock_out_at,
              new_clock_out_at,
              reason,
              corrected_by,
              is_legacy,
              created_at,
              corrected_by_profile:profiles!attendance_time_corrections_corrected_by_fkey (
                full_name
              )
        `,
        orderBy: [
          { column: "created_at", ascending: false },
          { column: "id", ascending: false },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "participants",
        columns: `
              id,
              participant_code,
              first_name,
              last_name,
              status,
              programs (name)
        `,
        orderBy: [
          { column: "participant_code", ascending: true },
          { column: "id", ascending: true },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "scheduled_shift_participants",
        columns: `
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
        `,
        filters: [
          {
            method: "eq",
            column: "scheduled_shifts.is_cancelled",
            value: false,
          },
        ],
        orderBy: [
          { column: "scheduled_shift_id", ascending: false },
          { column: "id", ascending: false },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "service_categories",
        columns: "id, name, is_active",
        orderBy: [
          { column: "name", ascending: true },
          { column: "id", ascending: true },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "lesson_topics",
        columns: "id, name, is_active",
        orderBy: [
          { column: "name", ascending: true },
          { column: "id", ascending: true },
        ],
      }),

      fetchCompleteReadOnlyTable({
        client: supabase,
        table: "staff_members",
        columns: "id, full_name, is_active",
        orderBy: [
          { column: "full_name", ascending: true },
          { column: "id", ascending: true },
        ],
      }),
    ]);

    if (correctionsResult.error) {
      console.error(
        "Error loading attendance correction history:",
        correctionsResult.error
      );
      alert(correctionsResult.error.message);
    } else {
      setTimeCorrections(correctionsResult.data || []);
    }

    if (participantRowsResult.error) {
      console.error("Error loading participants:", participantRowsResult.error);
      alert(participantRowsResult.error.message);
    } else {
      const participantRows = participantRowsResult.data || [];
      setParticipantSearchRows(participantRows);
      setParticipants(
        participantRows.filter((participant) => participant.status === "active")
      );
    }

    if (schedulesResult.error) {
      console.error("Error loading schedule assignments:", schedulesResult.error);
      alert(schedulesResult.error.message);
    } else {
      setScheduleAssignments(schedulesResult.data || []);
    }

    if (categoriesResult.error) {
      console.error("Error loading service categories:", categoriesResult.error);
    } else {
      setServiceCategories(categoriesResult.data || []);
    }

    if (topicsResult.error) {
      console.error("Error loading lesson topics:", topicsResult.error);
    } else {
      setLessonTopics(topicsResult.data || []);
    }

    if (staffResult.error) {
      console.error("Error loading staff members:", staffResult.error);
    } else {
      setStaffMembers(staffResult.data || []);
    }
  }

  async function refreshAttendance() {
    setLoading(true);
    await autoMarkAbsencesForEndedShifts();
    await loadReferenceData();
    setAttendanceRefreshVersion((version) => version + 1);
  }

  useEffect(() => {
    document.title = "Attendance | GaitWay Internal";

    const timeoutId = window.setTimeout(() => {
      initAttendancePage();
    }, 0);

    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const activeFormRef = editingRecord
      ? editFormRef
      : serviceEditingRecord
      ? serviceEditFormRef
      : manualFormRef;

    if (
      (editingRecord || serviceEditingRecord || showManualForm) &&
      activeFormRef.current
    ) {
      activeFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [editingRecord, serviceEditingRecord, showManualForm]);

  const matchingParticipantIds = useMemo(() => {
    return getMatchingAttendanceParticipantIds(participantSearchRows, search);
  }, [participantSearchRows, search]);

  const attendancePagination = useMemo(
    () =>
      getAttendancePagination(
        attendanceTotal,
        attendancePage,
        ATTENDANCE_PAGE_SIZE
      ),
    [attendancePage, attendanceTotal]
  );

  useEffect(() => {
    if (!referencesLoaded) return undefined;

    const requestId = attendanceRequestIdRef.current + 1;
    attendanceRequestIdRef.current = requestId;
    const delay = search.trim() ? 250 : 0;
    const loadTimer = window.setTimeout(async () => {
      setLoading(true);

      if (
        attendanceFiltersHaveNoMatches({
          matchingParticipantIds,
          participantFilter,
        })
      ) {
        if (attendanceRequestIdRef.current === requestId) {
          setRecords([]);
          setAttendanceTotal(0);
          setLoading(false);
        }
        return;
      }

      const queryFrom = (attendancePage - 1) * ATTENDANCE_PAGE_SIZE;
      const queryTo = queryFrom + ATTENDANCE_PAGE_SIZE - 1;
      const result = await fetchAttendanceRecordsPage({
        client: supabase,
        from: queryFrom,
        to: queryTo,
        participantFilter,
        matchingParticipantIds,
        statusFilter,
        dateFilter,
      });

      if (attendanceRequestIdRef.current !== requestId) return;

      if (result.error) {
        console.error("Error loading attendance:", result.error);
        alert(result.error.message);
        setRecords([]);
        setAttendanceTotal(0);
        setLoading(false);
        return;
      }

      const total = Number.isInteger(result.count)
        ? result.count
        : (result.data || []).length;
      const resolvedPagination = getAttendancePagination(
        total,
        attendancePage,
        ATTENDANCE_PAGE_SIZE
      );

      setAttendanceTotal(total);

      if (resolvedPagination.currentPage !== attendancePage) {
        setAttendancePage(resolvedPagination.currentPage);
        setLoading(false);
        return;
      }

      setRecords(result.data || []);
      setLoading(false);
    }, delay);

    return () => {
      window.clearTimeout(loadTimer);

      if (attendanceRequestIdRef.current === requestId) {
        attendanceRequestIdRef.current += 1;
      }
    };
  }, [
    attendancePage,
    attendanceRefreshVersion,
    dateFilter,
    matchingParticipantIds,
    participantFilter,
    referencesLoaded,
    search,
    statusFilter,
  ]);

  const serviceEditSummary = useMemo(() => {
    return getServiceEditorSummary({
      clockInAt: serviceEditForm.clock_in_at,
      clockOutAt: serviceEditForm.clock_out_at,
      allocations: serviceEditForm.allocations,
    });
  }, [serviceEditForm]);

  const manualScheduleOptions = useMemo(() => {
    return scheduleAssignments
      .filter((assignment) => {
        const shift = assignment.scheduled_shifts;

        if (!shift) return false;

        const matchesParticipant =
          !manualForm.participant_id ||
          assignment.participant_id === manualForm.participant_id;

        const matchesDate =
          !manualForm.attendance_date ||
          shift.shift_date === manualForm.attendance_date;

        return matchesParticipant && matchesDate;
      })
      .sort((a, b) => {
        const shiftA = a.scheduled_shifts;
        const shiftB = b.scheduled_shifts;

        return `${shiftB.shift_date} ${shiftB.start_time}`.localeCompare(
          `${shiftA.shift_date} ${shiftA.start_time}`
        );
      });
  }, [scheduleAssignments, manualForm.participant_id, manualForm.attendance_date]);

  const selectedManualSchedule = useMemo(() => {
    if (!manualForm.scheduled_shift_id) return null;

    return scheduleAssignments.find(
      (assignment) =>
        assignment.scheduled_shift_id === manualForm.scheduled_shift_id
    );
  }, [scheduleAssignments, manualForm.scheduled_shift_id]);

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));
  }

  function formatTime(value) {
    if (!value) return "-";

    if (typeof value === "string" && value.includes(":") && !value.includes("T")) {
      const [hour, minute] = value.split(":");
      const date = new Date();
      date.setHours(Number(hour), Number(minute), 0, 0);

      return new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "-";
    }

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "-";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function getRecordCorrections(record) {
    return getAttendanceCorrections(record, timeCorrections);
  }

  function renderRecordHistory(record) {
    const corrections = getRecordCorrections(record);
    const labels = getAttendanceLabels(record, corrections);
    const hasReviewNote = Boolean(record.adjustment_reason?.trim());

    if (labels.length === 0 && !hasReviewNote) return "-";

    return (
      <div className="attendance-history">
        {labels.length > 0 && (
          <div className="attendance-labels">
            {labels.map((item) => (
              <Badge key={item.key} variant={item.variant}>
                {item.label}
              </Badge>
            ))}
          </div>
        )}

        {(corrections.length > 0 || hasReviewNote) && (
          <details className="correction-history">
            <summary>
              {corrections.length > 0
                ? `Correction History (${corrections.length})`
                : "Review Note"}
            </summary>

            <div className="correction-history__list">
              {corrections.map((correction) => (
                <div className="correction-history__item" key={correction.id}>
                  <strong>
                    {correction.is_legacy
                      ? "Legacy correction"
                      : formatDateTime(correction.created_at)}
                  </strong>
                  {getCorrectionChanges(correction, (value) =>
                    value ? formatTime(value) : "Missing"
                  ).map((change) => (
                    <span key={change}>{change}</span>
                  ))}
                  <span>{correction.reason}</span>
                  <small>
                    {correction.corrected_by_profile?.full_name ||
                      (correction.is_legacy ? "Historical record" : "Staff")}
                  </small>
                </div>
              ))}

              {hasReviewNote && corrections.length === 0 && (
                <div className="correction-history__item">
                  <span>{record.adjustment_reason}</span>
                </div>
              )}
            </div>
          </details>
        )}
      </div>
    );
  }

  function getServiceHoursTotal(record) {
    const rows = record.attendance_service_hours || [];

    return rows.reduce((total, row) => {
      return total + Number(row.hours || 0);
    }, 0);
  }

  function formatServiceHoursTotal(record) {
    const total = getServiceHoursTotal(record);

    if (total <= 0) return "-";

    return `${total.toFixed(2)} hrs`;
  }

  function formatMinutes(totalMinutes) {
    const safeMinutes = Math.max(0, Number(totalMinutes || 0));
    const hours = Math.floor(safeMinutes / 60);
    const minutes = safeMinutes % 60;

    if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h`;
    return `${minutes}m`;
  }

  function formatServiceHourLabel(row) {
    const category = (row.service_categories?.name || "Service") +
      (row.auto_after_shift ? " (after schedule)" : "");
    const topic = row.lesson_topics?.name;

    if (topic) {
      return `${category} · ${topic}`;
    }

    return category;
  }

  function formatStatusLabel(status) {
    const labels = {
      present: "Present",
      late: "Late",
      absent: "Absent",
      make_up: "Make-Up",
      scheduled: "Scheduled",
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

    return "default";
  }

  function getScheduleName(record) {
    return (
      record.scheduled_shifts?.title ||
      record.manual_schedule_name ||
      "Unscheduled / Make-Up Shift"
    );
  }

  function buildDateTime(dateString, timeString) {
    if (!dateString || !timeString) return null;

    const [year, month, day] = dateString.split("-").map(Number);
    const [hour, minute] = String(timeString).split(":").map(Number);

    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }

  function buildDateTimeRange(dateString, startTimeString, endTimeString) {
    const startAt = buildDateTime(dateString, startTimeString);
    let endAt = buildDateTime(dateString, endTimeString);

    if (startAt && endAt && endAt <= startAt) {
      endAt = new Date(endAt.getTime() + 24 * 60 * 60 * 1000);
    }

    return {
      startAt,
      endAt,
    };
  }

  function toDatetimeLocalFromDateAndTime(dateString, timeString) {
    const date = buildDateTime(dateString, timeString);

    if (!date) return "";

    return toDatetimeLocal(date.toISOString());
  }

  function openEditForm(record) {
    setServiceEditingRecord(null);
    setShowManualForm(false);
    setEditingRecord(record);

    setEditForm({
      happy_score_in: record.happy_score_in ?? "",
      happy_score_out: record.happy_score_out ?? "",
      status: statusOptions.includes(record.status) ? record.status : "present",
      manual_schedule_name: record.manual_schedule_name || "",
      adjustment_reason: record.adjustment_reason || "",
    });
  }

  function closeEditForm() {
    setEditingRecord(null);
    setEditForm(emptyEditForm);
  }

  function updateEditField(field, value) {
    setEditForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function openServiceEditForm(record) {
    const allocations = buildServiceAllocations(
      record.attendance_service_hours
    );

    setEditingRecord(null);
    setShowManualForm(false);
    setServiceEditingRecord(record);
    setServiceEditForm({
      clock_in_at: toDatetimeLocal(record.clock_in_at),
      clock_out_at: toDatetimeLocal(record.clock_out_at),
      allocations,
      original_allocation_count: allocations.length,
      adjustment_reason: "",
    });
  }

  function closeServiceEditForm() {
    setServiceEditingRecord(null);
    setServiceEditForm(emptyServiceEditForm);
  }

  function updateServiceEditField(field, value) {
    setServiceEditForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateServiceAllocation(index, field, value) {
    setServiceEditForm((current) => ({
      ...current,
      allocations: current.allocations.map((allocation, allocationIndex) =>
        allocationIndex === index
          ? { ...allocation, [field]: value }
          : allocation
      ),
    }));
  }

  function addServiceAllocation() {
    setServiceEditForm((current) => ({
      ...current,
      allocations: [
        ...current.allocations,
        createServiceAllocationForFirstGap({
          clockInAt: current.clock_in_at,
          clockOutAt: current.clock_out_at,
          allocations: current.allocations,
        }),
      ],
    }));
  }

  function removeServiceAllocation(index) {
    setServiceEditForm((current) => ({
      ...current,
      allocations: current.allocations.filter(
        (_, allocationIndex) => allocationIndex !== index
      ),
    }));
  }

  function openManualForm() {
    setEditingRecord(null);
    setServiceEditingRecord(null);
    setShowManualForm(true);
    setManualForm(emptyManualForm);
  }

  function closeManualForm() {
    setShowManualForm(false);
    setManualForm(emptyManualForm);
  }

  function updateManualField(field, value) {
    setManualForm((current) => {
      const next = {
        ...current,
        [field]: value,
      };

      if (field === "participant_id" || field === "attendance_date") {
        next.scheduled_shift_id = "";
      }

      if (field === "scheduled_shift_id" && value) {
        next.manual_schedule_name = "";
      }

      if (field === "scheduled_shift_id") {
        const assignment = scheduleAssignments.find(
          (row) => row.scheduled_shift_id === value
        );

        if (assignment?.scheduled_shifts) {
          const shift = assignment.scheduled_shifts;

          next.participant_id = assignment.participant_id;
          next.attendance_date = shift.shift_date;
          next.clock_in_at = toDatetimeLocalFromDateAndTime(
            shift.shift_date,
            shift.start_time
          );
          next.clock_out_at = toDatetimeLocalFromDateAndTime(
            shift.shift_date,
            shift.end_time
          );
          next.status = "present";
        }
      }

      return next;
    });
  }

  async function handleSaveAttendanceServices(event) {
    event.preventDefault();

    if (!serviceEditingRecord) return;

    const metadataOnly = isAttendanceServiceMetadataOnlyEdit({
      clockInAt: serviceEditForm.clock_in_at,
      clockOutAt: serviceEditForm.clock_out_at,
      originalClockInAt: serviceEditingRecord.clock_in_at,
      originalClockOutAt: serviceEditingRecord.clock_out_at,
      originalAllocationCount: serviceEditForm.original_allocation_count,
      allocations: serviceEditForm.allocations,
    });
    const validation = metadataOnly
      ? validateAttendanceServiceMetadataEdit({
          allocations: serviceEditForm.allocations,
          reason: serviceEditForm.adjustment_reason,
        })
      : validateAttendanceServiceEdit({
          clockInAt: serviceEditForm.clock_in_at,
          clockOutAt: serviceEditForm.clock_out_at,
          allocations: serviceEditForm.allocations,
          reason: serviceEditForm.adjustment_reason,
        });

    if (!validation.isValid) {
      alert(validation.errors.join("\n"));
      return;
    }

    setSaving(true);

    try {
      const commonSaveValues = {
        client: supabase,
        attendanceRecordId: serviceEditingRecord.id,
        expectedUpdatedAt: serviceEditingRecord.updated_at,
        allocations: serviceEditForm.allocations,
        reason: serviceEditForm.adjustment_reason,
      };
      const result = metadataOnly
        ? await saveAttendanceServiceMetadataEdit(commonSaveValues)
        : await saveAttendanceServiceEdit({
            ...commonSaveValues,
            clockInAt: resolveEditedDateTime(
              serviceEditForm.clock_in_at,
              serviceEditingRecord.clock_in_at
            ),
            clockOutAt: resolveEditedDateTime(
              serviceEditForm.clock_out_at,
              serviceEditingRecord.clock_out_at
            ),
          });

      if (!result.success) {
        console.error(
          "Error saving attendance and service hours:",
          result.error
        );
        alert(
          result.error?.message ||
            "The changes could not be saved. The original record was preserved."
        );
        return;
      }

      closeServiceEditForm();
      await refreshAttendance();
    } catch (error) {
      console.error("Error saving attendance and service hours:", error);
      alert("The changes could not be saved. The original record was preserved.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(event) {
    event.preventDefault();

    if (!editingRecord) return;

    if (!editForm.adjustment_reason.trim()) {
      alert("Please enter a reason for this review or correction.");
      return;
    }

    setSaving(true);

    const { data: updatedRecordId, error } = await supabase.rpc(
      "update_attendance_record_with_audit",
      {
        p_attendance_record_id: editingRecord.id,
        p_clock_in_at: editingRecord.clock_in_at,
        p_clock_out_at: editingRecord.clock_out_at,
        p_happy_score_in: editForm.happy_score_in
          ? Number(editForm.happy_score_in)
          : null,
        p_happy_score_out: editForm.happy_score_out
          ? Number(editForm.happy_score_out)
          : null,
        p_status: editForm.status,
        p_manual_schedule_name: editingRecord.scheduled_shift_id
          ? null
          : editForm.manual_schedule_name.trim() || null,
        p_reason: editForm.adjustment_reason.trim(),
        p_mark_manual_entry: false,
        p_update_schedule_metadata: false,
        p_scheduled_start_at: null,
        p_scheduled_end_at: null,
        p_arrival_delta_minutes: null,
        p_grace_period_minutes: null,
      }
    );

    if (error) {
      setSaving(false);
      console.error("Error updating attendance:", error);
      alert(error.message);
      return;
    }

    if (updatedRecordId !== editingRecord.id) {
      setSaving(false);
      alert("The attendance record could not be verified after saving.");
      return;
    }

    if (editingRecord.scheduled_shift_id) {
      await supabase
        .from("scheduled_shift_participants")
        .update({ status: editForm.status })
        .eq("scheduled_shift_id", editingRecord.scheduled_shift_id)
        .eq("participant_id", editingRecord.participant_id);
    }

    setSaving(false);
    closeEditForm();
    await refreshAttendance();
  }

  async function handleDeleteAttendance(record) {
    const recordLabel = [
      record.participants?.participant_code,
      record.participants?.first_name,
      record.participants?.last_name,
      formatDate(record.attendance_date),
    ]
      .filter(Boolean)
      .join(" ");

    const confirmed = window.confirm(
      `Remove this attendance record?\n\n${recordLabel}\n\nThis will take the record out of attendance reports and grant exports. If this person was scheduled, their schedule status will be changed to Excused so the absence is not added again.`
    );

    if (!confirmed) return;

    const reason = window.prompt(
      "Please enter a short reason for removing this attendance record:"
    );

    if (reason === null) return;

    if (!reason.trim()) {
      alert("Please enter a reason before removing this attendance record.");
      return;
    }

    const finalConfirm = window.confirm(
      "Are you sure you want to remove this attendance record?"
    );

    if (!finalConfirm) return;

    setSaving(true);

    const { data: deletedRecordId, error: attendanceError } = await supabase.rpc(
      "remove_attendance_record_with_audit",
      {
        p_attendance_record_id: record.id,
        p_reason: reason.trim(),
      }
    );

    if (attendanceError) {
      setSaving(false);
      console.error("Error deleting attendance:", attendanceError);
      alert(attendanceError.message);
      return;
    }

    if (deletedRecordId !== record.id) {
      setSaving(false);
      alert(
        "The attendance record was not removed. Refresh the page and try again."
      );
      return;
    }

    setSaving(false);
    closeEditForm();
    await refreshAttendance();
  }

  async function handleSaveManualAttendance(event) {
    event.preventDefault();

    if (!manualForm.participant_id) {
      alert("Please select a participant.");
      return;
    }

    if (!manualForm.attendance_date) {
      alert("Please select an attendance date.");
      return;
    }

    if (!manualForm.clock_in_at || !manualForm.clock_out_at) {
      alert("Please enter both clock in and clock out times.");
      return;
    }

    if (!manualForm.adjustment_reason.trim()) {
      alert("Please enter a reason for this manual attendance.");
      return;
    }

    if (
      !manualForm.scheduled_shift_id &&
      !manualForm.manual_schedule_name.trim()
    ) {
      alert("Please enter an attendance type or schedule name.");
      return;
    }

    const clockInDate = new Date(manualForm.clock_in_at);
    const clockOutDate = new Date(manualForm.clock_out_at);

    if (
      Number.isNaN(clockInDate.getTime()) ||
      Number.isNaN(clockOutDate.getTime()) ||
      clockOutDate <= clockInDate
    ) {
      alert("Clock out must be after clock in.");
      return;
    }

    setSaving(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const shift = selectedManualSchedule?.scheduled_shifts;
    const scheduledRange = shift
      ? buildDateTimeRange(shift.shift_date, shift.start_time, shift.end_time)
      : { startAt: null, endAt: null };

    const arrivalDeltaMinutes = scheduledRange.startAt
      ? Math.round(
          (clockInDate.getTime() - scheduledRange.startAt.getTime()) /
            1000 /
            60
        )
      : null;

    const payload = {
      participant_id: manualForm.participant_id,
      scheduled_shift_id: manualForm.scheduled_shift_id || null,
      manual_schedule_name: manualForm.scheduled_shift_id
        ? null
        : manualForm.manual_schedule_name.trim(),
      clock_session_id: null,
      attendance_date: manualForm.attendance_date,
      clock_in_at: clockInDate.toISOString(),
      clock_out_at: clockOutDate.toISOString(),
      happy_score_in: manualForm.happy_score_in
        ? Number(manualForm.happy_score_in)
        : null,
      happy_score_out: manualForm.happy_score_out
        ? Number(manualForm.happy_score_out)
        : null,
      status: manualForm.status,
      clock_status: "clocked_out",
      scheduled_start_at: scheduledRange.startAt
        ? scheduledRange.startAt.toISOString()
        : null,
      scheduled_end_at: scheduledRange.endAt
        ? scheduledRange.endAt.toISOString()
        : null,
      arrival_delta_minutes: arrivalDeltaMinutes,
      grace_period_minutes: scheduledRange.startAt
        ? LATE_GRACE_PERIOD_MINUTES
        : null,
      entry_source: "manual",
      reviewed_at: new Date().toISOString(),
      reviewed_by: user?.id || null,
      manually_adjusted: true,
      adjustment_reason: manualForm.adjustment_reason.trim(),
    };

    let attendanceRecordId = null;
    let existingRecord = null;

    if (manualForm.scheduled_shift_id) {
      const { data, error: existingError } = await supabase
        .from("attendance_records")
        .select("id")
        .eq("participant_id", manualForm.participant_id)
        .eq("scheduled_shift_id", manualForm.scheduled_shift_id)
        .maybeSingle();

      if (existingError) {
        setSaving(false);
        console.error("Error checking attendance:", existingError);
        alert(existingError.message);
        return;
      }

      existingRecord = data;
    }

    const { data: overlappingRecords, error: overlapError } = await supabase
      .from("attendance_records")
      .select("id, attendance_date, clock_in_at, clock_out_at")
      .eq("participant_id", manualForm.participant_id)
      .eq("attendance_date", manualForm.attendance_date)
      .lt("clock_in_at", clockOutDate.toISOString())
      .gt("clock_out_at", clockInDate.toISOString());

    if (overlapError) {
      setSaving(false);
      console.error("Error checking overlapping attendance:", overlapError);
      alert(overlapError.message);
      return;
    }

    const conflictingRecord = (overlappingRecords || []).find(
      (record) => record.id !== existingRecord?.id
    );

    if (conflictingRecord) {
      setSaving(false);
      alert(
        `An attendance record already overlaps this time (${formatTime(
          conflictingRecord.clock_in_at
        )} - ${formatTime(
          conflictingRecord.clock_out_at
        )}). Please edit the existing record instead. No new record was created.`
      );
      return;
    }

    if (existingRecord?.id) {
      attendanceRecordId = existingRecord.id;

      const { data: updatedRecordId, error: updateError } = await supabase.rpc(
        "update_attendance_record_with_audit",
        {
          p_attendance_record_id: attendanceRecordId,
          p_clock_in_at: payload.clock_in_at,
          p_clock_out_at: payload.clock_out_at,
          p_happy_score_in: payload.happy_score_in,
          p_happy_score_out: payload.happy_score_out,
          p_status: payload.status,
          p_manual_schedule_name: payload.manual_schedule_name,
          p_reason: payload.adjustment_reason,
          p_mark_manual_entry: true,
          p_update_schedule_metadata: true,
          p_scheduled_start_at: payload.scheduled_start_at,
          p_scheduled_end_at: payload.scheduled_end_at,
          p_arrival_delta_minutes: payload.arrival_delta_minutes,
          p_grace_period_minutes: payload.grace_period_minutes,
        }
      );

      if (updateError) {
        setSaving(false);
        console.error("Error updating manual attendance:", updateError);
        alert(updateError.message);
        return;
      }

      if (updatedRecordId !== attendanceRecordId) {
        setSaving(false);
        alert("The attendance record could not be verified after saving.");
        return;
      }
    }

    if (!attendanceRecordId) {
      const { data: insertedRecord, error: insertError } = await supabase
        .from("attendance_records")
        .insert(payload)
        .select("id")
        .single();

      if (insertError) {
        setSaving(false);
        console.error("Error creating manual attendance:", insertError);
        alert(insertError.message);
        return;
      }

      attendanceRecordId = insertedRecord.id;
    }

    if (manualForm.scheduled_shift_id) {
      await supabase
        .from("scheduled_shift_participants")
        .update({ status: manualForm.status })
        .eq("scheduled_shift_id", manualForm.scheduled_shift_id)
        .eq("participant_id", manualForm.participant_id);
    }

    const recalculationResult = await recalculateAttendanceServiceHours(
      attendanceRecordId
    );

    if (!recalculationResult.success) {
      console.error(
        "Service hours recalculation failed:",
        recalculationResult.error
      );

      alert(
        "Manual attendance was saved, but service hours could not be refreshed. Please review this record."
      );
    }

    setSaving(false);
    closeManualForm();
    await refreshAttendance();
  }

  function clearFilters() {
    setAttendancePage(1);
    setSearch("");
    setParticipantFilter("");
    setStatusFilter("");
    setDateFilter("");
  }

  function updateAttendanceFilter(setter, value) {
    setAttendancePage(1);
    setter(value);
  }

  function goToAttendancePage(page) {
    const nextPage = Math.min(
      attendancePagination.totalPages,
      Math.max(1, page)
    );

    if (nextPage === attendancePagination.currentPage) return;

    setAttendancePage(nextPage);
    window.requestAnimationFrame(() => {
      attendanceRecordsRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Tracking</p>
          <h2>Attendance</h2>
        </div>

        <div className="toolbar">
          <Button variant="secondary" onClick={openManualForm}>
            <Plus size={17} />
            Add Manual Attendance
          </Button>

          <Button variant="secondary" onClick={refreshAttendance} disabled={loading}>
            <RefreshCcw size={17} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
        </div>
      </div>

      <Card>
        <div className="toolbar toolbar--wrap attendance-filters">
          <div className="search-box">
            <Search size={18} />
            <input
              value={search}
              onChange={(event) =>
                updateAttendanceFilter(setSearch, event.target.value)
              }
              placeholder="Search by Client ID, name, or program..."
            />
          </div>

          <Input
            id="date-filter"
            label="Date"
            type="date"
            value={dateFilter}
            onChange={(event) =>
              updateAttendanceFilter(setDateFilter, event.target.value)
            }
          />

          <Select
            id="participant-filter"
            label="Participant"
            value={participantFilter}
            onChange={(event) =>
              updateAttendanceFilter(setParticipantFilter, event.target.value)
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

          <Select
            id="status-filter"
            label="Status"
            value={statusFilter}
            onChange={(event) =>
              updateAttendanceFilter(setStatusFilter, event.target.value)
            }
          >
            <option value="">All statuses</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {formatStatusLabel(status)}
              </option>
            ))}
          </Select>

          <Button
            className="attendance-clear-btn"
            variant="ghost"
            onClick={clearFilters}
          >
            Clear Filters
          </Button>
        </div>
      </Card>

      {showManualForm && (
        <div ref={manualFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Manual Attendance</p>
                <h3>Add Manual Attendance</h3>
              </div>

              <Button variant="ghost" onClick={closeManualForm}>
                Cancel
              </Button>
            </div>

            <form onSubmit={handleSaveManualAttendance}>
              <div className="form-grid">
                <Select
                  id="manual-participant"
                  label="Participant"
                  value={manualForm.participant_id}
                  onChange={(event) =>
                    updateManualField("participant_id", event.target.value)
                  }
                  required
                >
                  <option value="">Select participant</option>
                  {participants.map((participant) => (
                    <option key={participant.id} value={participant.id}>
                      {participant.participant_code} - {participant.first_name}{" "}
                      {participant.last_name}
                    </option>
                  ))}
                </Select>

                <Input
                  id="manual-date"
                  label="Date"
                  type="date"
                  value={manualForm.attendance_date}
                  onChange={(event) =>
                    updateManualField("attendance_date", event.target.value)
                  }
                  required
                />

                <Select
                  id="manual-schedule"
                  label="Schedule"
                  value={manualForm.scheduled_shift_id}
                  onChange={(event) =>
                    updateManualField("scheduled_shift_id", event.target.value)
                  }
                >
                  <option value="">Custom / Unscheduled Attendance</option>
                  {manualScheduleOptions.map((assignment) => {
                    const shift = assignment.scheduled_shifts;

                    return (
                      <option
                        key={assignment.id}
                        value={assignment.scheduled_shift_id}
                      >
                        {formatDate(shift.shift_date)} - {shift.title} (
                        {formatTime(shift.start_time)} -{" "}
                        {formatTime(shift.end_time)})
                      </option>
                    );
                  })}
                </Select>

                {!manualForm.scheduled_shift_id && (
                  <Input
                    id="manual-schedule-name"
                    label="Attendance Type / Schedule Name"
                    value={manualForm.manual_schedule_name}
                    onChange={(event) =>
                      updateManualField(
                        "manual_schedule_name",
                        event.target.value
                      )
                    }
                    placeholder="Example: Attendance Correction or Make-Up Shift"
                    required
                  />
                )}

                <Select
                  id="manual-status"
                  label="Status"
                  value={manualForm.status}
                  onChange={(event) =>
                    updateManualField("status", event.target.value)
                  }
                >
                  {statusOptions.map((status) => (
                    <option key={status} value={status}>
                      {formatStatusLabel(status)}
                    </option>
                  ))}
                </Select>

                <Input
                  id="manual-clock-in"
                  label="Clock In"
                  type="datetime-local"
                  value={manualForm.clock_in_at}
                  onChange={(event) =>
                    updateManualField("clock_in_at", event.target.value)
                  }
                  required
                />

                <Input
                  id="manual-clock-out"
                  label="Clock Out"
                  type="datetime-local"
                  value={manualForm.clock_out_at}
                  onChange={(event) =>
                    updateManualField("clock_out_at", event.target.value)
                  }
                  required
                />

                <Select
                  id="manual-happy-in"
                  label="Happy Score In"
                  value={manualForm.happy_score_in}
                  onChange={(event) =>
                    updateManualField("happy_score_in", event.target.value)
                  }
                >
                  <option value="">None</option>
                  {Array.from({ length: 10 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </Select>

                <Select
                  id="manual-happy-out"
                  label="Happy Score Out"
                  value={manualForm.happy_score_out}
                  onChange={(event) =>
                    updateManualField("happy_score_out", event.target.value)
                  }
                >
                  <option value="">None</option>
                  {Array.from({ length: 10 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </Select>
              </div>

              <label className="field field--full">
                <span className="field__label">Reason</span>
                <textarea
                  className="input textarea"
                  value={manualForm.adjustment_reason}
                  onChange={(event) =>
                    updateManualField("adjustment_reason", event.target.value)
                  }
                  placeholder="Example: Participant attended but forgot to clock in."
                  required
                />
              </label>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Manual Attendance"}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeManualForm}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {serviceEditingRecord && (
        <div ref={serviceEditFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Review / Correction</p>
                <h3>
                  Edit Time &amp; Services: {serviceEditingRecord.participants?.participant_code} ·{" "}
                  {serviceEditingRecord.participants?.first_name}{" "}
                  {serviceEditingRecord.participants?.last_name}
                </h3>
                <p className="muted">
                  Update the participant&apos;s punch and service allocation in one
                  place. This affects only this attendance record.
                </p>
              </div>

              <Button variant="ghost" onClick={closeServiceEditForm}>
                Cancel
              </Button>
            </div>

            <form onSubmit={handleSaveAttendanceServices}>
              <div className="form-grid">
                <Input
                  id="service-edit-clock-in"
                  label="Clock In"
                  type="datetime-local"
                  value={serviceEditForm.clock_in_at}
                  onChange={(event) =>
                    updateServiceEditField("clock_in_at", event.target.value)
                  }
                  required
                />

                <Input
                  id="service-edit-clock-out"
                  label="Clock Out"
                  type="datetime-local"
                  value={serviceEditForm.clock_out_at}
                  onChange={(event) =>
                    updateServiceEditField("clock_out_at", event.target.value)
                  }
                  required
                />
              </div>

              <div className="allocation-summary">
                <div>
                  <span>Available</span>
                  <strong>
                    {formatMinutes(serviceEditSummary.availableMinutes)}
                  </strong>
                </div>

                <div>
                  <span>Assigned</span>
                  <strong>{formatMinutes(serviceEditSummary.assignedMinutes)}</strong>
                </div>

                <div
                  className={
                    serviceEditSummary.remainingMinutes < 0
                      ? "allocation-summary__remaining allocation-summary__remaining--over"
                      : serviceEditSummary.remainingMinutes === 0
                      ? "allocation-summary__remaining allocation-summary__remaining--complete"
                      : "allocation-summary__remaining"
                  }
                >
                  <span>
                    {serviceEditSummary.remainingMinutes < 0
                      ? "Over Assigned"
                      : "Remaining"}
                  </span>
                  <strong>
                    {serviceEditSummary.remainingMinutes < 0
                      ? formatMinutes(
                          Math.abs(serviceEditSummary.remainingMinutes)
                        )
                      : formatMinutes(serviceEditSummary.remainingMinutes)}
                  </strong>
                </div>
              </div>

              <div className="allocation-list">
                {serviceEditForm.allocations.length === 0 && (
                  <div className="empty-state">
                    <p>No service allocations are currently assigned.</p>
                    <span>
                      Add a service below or leave the time remaining for review in
                      Unassigned Hours.
                    </span>
                  </div>
                )}

                {serviceEditForm.allocations.map((allocation, index) => (
                  <div className="allocation-card" key={index}>
                    <div className="allocation-card__header">
                      <h4>Service {index + 1}</h4>

                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => removeServiceAllocation(index)}
                      >
                        <Trash2 size={15} />
                        Remove
                      </Button>
                    </div>

                    <div className="allocation-card__fields allocation-card__fields--service-editor">
                      <Input
                        id={`service-edit-start-${index}`}
                        label="Service Start"
                        type="datetime-local"
                        value={allocation.start_at}
                        onChange={(event) =>
                          updateServiceAllocation(
                            index,
                            "start_at",
                            event.target.value
                          )
                        }
                        required
                      />

                      <Select
                        id={`service-edit-category-${index}`}
                        label="Service Category"
                        value={allocation.service_category_id}
                        onChange={(event) =>
                          updateServiceAllocation(
                            index,
                            "service_category_id",
                            event.target.value
                          )
                        }
                        required
                      >
                        <option value="">Select category</option>
                        {serviceCategories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                            {category.is_active ? "" : " (Inactive)"}
                          </option>
                        ))}
                      </Select>

                      <label className="field allocation-minutes">
                        <span className="field__label">Minutes</span>
                        <div className="allocation-minutes__input">
                          <input
                            className="input"
                            type="number"
                            min="1"
                            step="1"
                            value={allocation.minutes}
                            onChange={(event) =>
                              updateServiceAllocation(
                                index,
                                "minutes",
                                event.target.value
                              )
                            }
                            required
                          />
                          <span>min</span>
                        </div>
                      </label>

                      <Select
                        id={`service-edit-topic-${index}`}
                        label="Lesson Details"
                        value={allocation.lesson_topic_id}
                        onChange={(event) =>
                          updateServiceAllocation(
                            index,
                            "lesson_topic_id",
                            event.target.value
                          )
                        }
                      >
                        <option value="">None</option>
                        {lessonTopics.map((topic) => (
                          <option key={topic.id} value={topic.id}>
                            {topic.name}
                            {topic.is_active ? "" : " (Inactive)"}
                          </option>
                        ))}
                      </Select>

                      <Select
                        id={`service-edit-staff-${index}`}
                        label="GaitWay Mentor/Coach"
                        value={allocation.staff_member_id}
                        onChange={(event) =>
                          updateServiceAllocation(
                            index,
                            "staff_member_id",
                            event.target.value
                          )
                        }
                      >
                        <option value="">None</option>
                        {staffMembers.map((staffMember) => (
                          <option key={staffMember.id} value={staffMember.id}>
                            {staffMember.full_name}
                            {staffMember.is_active ? "" : " (Inactive)"}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                ))}
              </div>

              <div className="allocation-footer service-editor-footer">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={addServiceAllocation}
                >
                  <Plus size={16} />
                  Add Service
                </Button>

                <label className="field allocation-notes">
                  <span className="field__label">
                    Review / Correction Reason
                  </span>
                  <textarea
                    className="input textarea"
                    value={serviceEditForm.adjustment_reason}
                    onChange={(event) =>
                      updateServiceEditField(
                        "adjustment_reason",
                        event.target.value
                      )
                    }
                    placeholder="Explain what was corrected and why."
                    required
                  />
                </label>
              </div>

              <p className="muted service-editor-help">
                Any remaining minutes will stay available in Unassigned Hours.
                Changing Clock In or Clock Out will be recorded as a Time
                Correction; changing only service details will be recorded as
                Reviewed.
              </p>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Time & Services"}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeServiceEditForm}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {editingRecord && (
        <div ref={editFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Review / Correction</p>
                <h3>
                  Edit Details: {editingRecord.participants?.participant_code} ·{" "}
                  {editingRecord.participants?.first_name}{" "}
                  {editingRecord.participants?.last_name}
                </h3>
              </div>

              <Button variant="ghost" onClick={closeEditForm}>
                Cancel
              </Button>
            </div>

            <form onSubmit={handleSaveEdit}>
              <div className="form-grid">
                <Select
                  id="edit-happy-in"
                  label="Happy Score In"
                  value={editForm.happy_score_in}
                  onChange={(event) =>
                    updateEditField("happy_score_in", event.target.value)
                  }
                >
                  <option value="">None</option>
                  {Array.from({ length: 10 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </Select>

                <Select
                  id="edit-happy-out"
                  label="Happy Score Out"
                  value={editForm.happy_score_out}
                  onChange={(event) =>
                    updateEditField("happy_score_out", event.target.value)
                  }
                >
                  <option value="">None</option>
                  {Array.from({ length: 10 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </Select>

                <Select
                  id="edit-status"
                  label="Status"
                  value={editForm.status}
                  onChange={(event) =>
                    updateEditField("status", event.target.value)
                  }
                >
                  {statusOptions.map((status) => (
                    <option key={status} value={status}>
                      {formatStatusLabel(status)}
                    </option>
                  ))}
                </Select>

                {!editingRecord.scheduled_shift_id && (
                  <Input
                    id="edit-schedule-name"
                    label="Attendance Type / Schedule Name"
                    value={editForm.manual_schedule_name}
                    onChange={(event) =>
                      updateEditField(
                        "manual_schedule_name",
                        event.target.value
                      )
                    }
                    placeholder="Example: Attendance Correction or Make-Up Shift"
                  />
                )}
              </div>

              <label className="field field--full">
                <span className="field__label">Review / Correction Reason</span>
                <textarea
                  className="input textarea"
                  value={editForm.adjustment_reason}
                  onChange={(event) =>
                    updateEditField("adjustment_reason", event.target.value)
                  }
                  placeholder="Example: Staff corrected the clock out time after confirming with the participant."
                  required
                />
              </label>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Details"}
                </Button>

                <Button type="button" variant="secondary" onClick={closeEditForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <Card>
        <div
          className="card-header"
          ref={attendanceRecordsRef}
        >
          <div>
            <h3>Attendance Records</h3>
            <p className="muted" aria-live="polite">
              {loading
                ? "Loading attendance..."
                : attendanceTotal === 0
                ? "0 records found."
                : `Showing ${attendancePagination.firstResult}-${attendancePagination.lastResult} of ${attendanceTotal} records.`}
            </p>
          </div>
        </div>

        <div className="table-wrap attendance-desktop-table">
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
                <th>Status</th>
                <th>Happy Scores</th>
                <th>Service Hours</th>
                <th>Record History</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {!loading && records.length === 0 && (
                <tr>
                  <td colSpan="12" className="empty-cell">
                    No attendance records found.
                  </td>
                </tr>
              )}

              {records.map((record) => (
                <tr key={record.id}>
                  <td>{formatDate(record.attendance_date)}</td>

                  <td>
                    <strong>{record.participants?.participant_code || "-"}</strong>
                  </td>

                  <td>
                    {record.participants?.first_name}{" "}
                    {record.participants?.last_name}
                  </td>

                  <td>{record.participants?.programs?.name || "-"}</td>

                  <td>
                    {getScheduleName(record)}
                  </td>

                  <td>{formatTime(record.clock_in_at)}</td>

                  <td>{formatTime(record.clock_out_at)}</td>

                  <td>
                    <Badge variant={getStatusVariant(record.status)}>
                      {formatStatusLabel(record.status)}
                    </Badge>
                  </td>

                  <td>
                    In: {record.happy_score_in ?? "-"} / Out:{" "}
                    {record.happy_score_out ?? "-"}
                  </td>

                  <td>
                    {formatServiceHoursTotal(record)}
                    {record.attendance_service_hours?.length > 0 && (
                      <div className="service-hours-cell">
                        {record.attendance_service_hours.map((row) => (
                          <span key={row.id}>
                            {formatServiceHourLabel(row)}:{" "}
                            {Number(row.hours || 0).toFixed(2)}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>

                  <td>{renderRecordHistory(record)}</td>

                  <td>
                    <div className="toolbar">
                      <Button
                        variant="secondary"
                        onClick={() => openEditForm(record)}
                        disabled={saving}
                      >
                        <Edit size={16} />
                        Edit Details
                      </Button>

                      <Button
                        variant="secondary"
                        onClick={() => openServiceEditForm(record)}
                        disabled={saving}
                      >
                        <Edit size={16} />
                        Edit Time &amp; Services
                      </Button>

                      <Button
                        variant="danger"
                        onClick={() => handleDeleteAttendance(record)}
                        disabled={saving}
                      >
                        <Trash2 size={16} />
                        Remove Record
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="attendance-mobile-list">
          {!loading && records.length === 0 && (
            <div className="empty-state">
              <p>No attendance records found.</p>
            </div>
          )}

          {records.map((record) => (
            <details className="attendance-mobile-card" key={record.id}>
              <summary>
                <div className="attendance-mobile-card__top">
                  <div className="attendance-mobile-card__name">
                    <span>{formatDate(record.attendance_date)}</span>
                    <strong>
                      {record.participants?.participant_code || "-"} ·{" "}
                      {record.participants?.first_name}{" "}
                      {record.participants?.last_name}
                    </strong>
                  </div>

                  <Badge variant={getStatusVariant(record.status)}>
                    {formatStatusLabel(record.status)}
                  </Badge>
                </div>

                <div className="attendance-mobile-card__meta">
                  <span>{record.participants?.programs?.name || "-"}</span>
                  <span>
                    {getScheduleName(record)}
                  </span>
                  <span>
                    {formatTime(record.clock_in_at)} -{" "}
                    {formatTime(record.clock_out_at)}
                  </span>
                </div>
              </summary>

              <div className="attendance-mobile-card__body">
                <div className="attendance-mobile-detail">
                  <span>Happy Scores</span>
                  <strong>
                    In: {record.happy_score_in ?? "-"} / Out:{" "}
                    {record.happy_score_out ?? "-"}
                  </strong>
                </div>

                <div className="attendance-mobile-detail">
                  <span>Service Hours</span>
                  <strong>{formatServiceHoursTotal(record)}</strong>
                </div>

                {record.attendance_service_hours?.length > 0 && (
                  <div className="attendance-mobile-detail attendance-mobile-detail--full">
                    <span>Service Breakdown</span>
                    <div className="service-hours-cell">
                      {record.attendance_service_hours.map((row) => (
                        <span key={row.id}>
                          {formatServiceHourLabel(row)}:{" "}
                          {Number(row.hours || 0).toFixed(2)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {(getAttendanceLabels(
                  record,
                  getRecordCorrections(record)
                ).length > 0 ||
                  record.adjustment_reason) && (
                  <div className="attendance-mobile-detail attendance-mobile-detail--full">
                    <span>Record History</span>
                    {renderRecordHistory(record)}
                  </div>
                )}

                <div className="participant-mobile-actions">
                  <Button
                    variant="secondary"
                    onClick={() => openEditForm(record)}
                    disabled={saving}
                  >
                    <Edit size={16} />
                    Edit Details
                  </Button>

                  <Button
                    variant="secondary"
                    onClick={() => openServiceEditForm(record)}
                    disabled={saving}
                  >
                    <Edit size={16} />
                    Edit Time &amp; Services
                  </Button>

                  <Button
                    variant="danger"
                    onClick={() => handleDeleteAttendance(record)}
                    disabled={saving}
                  >
                    <Trash2 size={16} />
                    Remove Record
                  </Button>
                </div>
              </div>
            </details>
          ))}
        </div>

        {!loading && attendancePagination.totalPages > 1 && (
          <nav className="reports-pagination" aria-label="Attendance pages">
            <p className="muted">
              Showing {attendancePagination.firstResult}-
              {attendancePagination.lastResult} of {attendanceTotal}
            </p>

            <div className="pagination-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  goToAttendancePage(attendancePagination.currentPage - 1)
                }
                disabled={attendancePagination.currentPage === 1}
              >
                Previous
              </Button>

              <span>
                Page {attendancePagination.currentPage} of{" "}
                {attendancePagination.totalPages}
              </span>

              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  goToAttendancePage(attendancePagination.currentPage + 1)
                }
                disabled={
                  attendancePagination.currentPage ===
                  attendancePagination.totalPages
                }
              >
                Next
              </Button>
            </div>
          </nav>
        )}
      </Card>
    </div>
  );
}

export default AttendancePage;
