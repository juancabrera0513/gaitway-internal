import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Copy,
  Edit,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { recalculateServiceHoursForSchedule } from "../../lib/serviceHours";
import {
  getAttendanceCorrections,
  getAttendanceLabels,
} from "../../lib/attendanceLabels";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";

const emptyCopyForm = {
  newDate: "",
  copyParticipants: true,
  copyServiceBlocks: true,
  copyBlockStaffAssignments: true,
  copyLocation: true,
};

const emptyServiceBlockForm = {
  id: null,
  start_time: "",
  end_time: "",
  service_category_id: "",
  lesson_topic_id: "",
  staff_member_id: "",
  notes: "",
  isNew: true,
  markedForDelete: false,
};

function ScheduleDetailPage() {
  const navigate = useNavigate();
  const { scheduleId } = useParams();

  const [schedule, setSchedule] = useState(null);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [timeCorrections, setTimeCorrections] = useState([]);
  const [allParticipants, setAllParticipants] = useState([]);

  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  const [loading, setLoading] = useState(true);
  const [copying, setCopying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingParticipant, setAddingParticipant] = useState(false);
  const [savingBlocks, setSavingBlocks] = useState(false);

  const [showCopyForm, setShowCopyForm] = useState(false);
  const [copyForm, setCopyForm] = useState(emptyCopyForm);

  const [showAddParticipantForm, setShowAddParticipantForm] = useState(false);
  const [participantSearch, setParticipantSearch] = useState("");
  const [selectedParticipantToAdd, setSelectedParticipantToAdd] = useState("");

  const [showManageBlocksForm, setShowManageBlocksForm] = useState(false);
  const [serviceBlockForms, setServiceBlockForms] = useState([]);

  const copyFormRef = useRef(null);
  const addParticipantFormRef = useRef(null);
  const manageBlocksFormRef = useRef(null);

  useEffect(() => {
    if (showCopyForm && copyFormRef.current) {
      copyFormRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [showCopyForm]);

  useEffect(() => {
    if (showAddParticipantForm && addParticipantFormRef.current) {
      addParticipantFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [showAddParticipantForm]);

  useEffect(() => {
    if (showManageBlocksForm && manageBlocksFormRef.current) {
      manageBlocksFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [showManageBlocksForm]);

  async function loadData() {
    setLoading(true);

    const [
      scheduleResult,
      attendanceResult,
      correctionsResult,
      participantsResult,
      categoriesResult,
      topicsResult,
      staffResult,
    ] = await Promise.all([
      supabase
        .from("scheduled_shifts")
        .select(
          `
          id,
          title,
          shift_date,
          start_time,
          end_time,
          location,
          notes,
          is_cancelled,
          programs (
            id,
            name
          ),
          staff_members (
            id,
            full_name
          ),
          scheduled_shift_participants (
            id,
            participant_id,
            status,
            assignment_type,
            participants (
              id,
              participant_code,
              first_name,
              last_name,
              age,
              zip_code,
              programs (
                name
              )
            )
          ),
          scheduled_service_blocks (
            id,
            start_time,
            end_time,
            notes,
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
        `
        )
        .eq("id", scheduleId)
        .single(),

      supabase
        .from("attendance_records")
        .select(
          `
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
          clock_status,
          manually_adjusted,
          entry_source,
          reviewed_at,
          participants (
            id,
            participant_code,
            first_name,
            last_name
          ),
          attendance_service_hours (
            id,
            hours,
            service_date,
            start_at,
            end_at,
            service_categories (
              id,
              name
            ),
            lesson_topics (
              id,
              name
            )
          )
        `
        )
        .eq("scheduled_shift_id", scheduleId)
        .order("created_at", { ascending: false }),

      supabase
        .from("attendance_time_corrections")
        .select(
          "id, attendance_record_id, clock_session_id, is_legacy, created_at"
        )
        .order("created_at", { ascending: false }),

      supabase
        .from("participants")
        .select(
          `
          id,
          participant_code,
          first_name,
          last_name,
          status,
          program_id,
          programs (
            name
          )
        `
        )
        .eq("status", "active")
        .order("participant_code", { ascending: true }),

      supabase
        .from("service_categories")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),

      supabase
        .from("lesson_topics")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),

      supabase
        .from("staff_members")
        .select("id, full_name")
        .eq("is_active", true)
        .order("full_name", { ascending: true }),
    ]);

    if (scheduleResult.error) {
      console.error("Error loading schedule:", scheduleResult.error);
      alert(scheduleResult.error.message);
      navigate("/schedules");
      return;
    }

    if (attendanceResult.error) {
      console.error("Error loading schedule attendance:", attendanceResult.error);
      alert(attendanceResult.error.message);
    }

    if (correctionsResult.error) {
      console.error(
        "Error loading attendance correction history:",
        correctionsResult.error
      );
      alert(correctionsResult.error.message);
    }

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
      alert(participantsResult.error.message);
    }

    if (categoriesResult.error) {
      console.error("Error loading service categories:", categoriesResult.error);
      alert(categoriesResult.error.message);
    }

    if (topicsResult.error) {
      console.error("Error loading lesson topics:", topicsResult.error);
      alert(topicsResult.error.message);
    }

    if (staffResult.error) {
      console.error("Error loading staff members:", staffResult.error);
      alert(staffResult.error.message);
    }

    setSchedule(scheduleResult.data);
    setAttendanceRecords(attendanceResult.data || []);
    setTimeCorrections(correctionsResult.data || []);
    setAllParticipants(participantsResult.data || []);
    setServiceCategories(categoriesResult.data || []);
    setLessonTopics(topicsResult.data || []);
    setStaffMembers(staffResult.data || []);

    setLoading(false);
  }

  const participantRows = useMemo(() => {
    if (!schedule?.scheduled_shift_participants) return [];

    return schedule.scheduled_shift_participants.map((row) => {
      const attendance = attendanceRecords.find(
        (record) => record.participant_id === row.participant_id
      );

      return {
        ...row,
        attendance,
        displayStatus: attendance?.status || row.status || "scheduled",
      };
    });
  }, [schedule, attendanceRecords]);

  const assignedParticipantIds = useMemo(() => {
    return new Set(participantRows.map((row) => row.participant_id));
  }, [participantRows]);

  const availableParticipants = useMemo(() => {
    const value = participantSearch.trim().toLowerCase();

    return allParticipants.filter((participant) => {
      if (assignedParticipantIds.has(participant.id)) return false;

      const fullName = `${participant.first_name} ${participant.last_name}`.toLowerCase();

      const matchesSearch =
        !value ||
        participant.participant_code?.toLowerCase().includes(value) ||
        fullName.includes(value) ||
        participant.programs?.name?.toLowerCase().includes(value);

      return matchesSearch;
    });
  }, [allParticipants, assignedParticipantIds, participantSearch]);

  const summary = useMemo(() => {
    return {
      participants: participantRows.length,
      serviceBlocks: schedule?.scheduled_service_blocks?.length || 0,
      present: participantRows.filter((row) => row.displayStatus === "present")
        .length,
      late: participantRows.filter((row) => row.displayStatus === "late").length,
      absent: participantRows.filter((row) => row.displayStatus === "absent")
        .length,
      scheduled: participantRows.filter(
        (row) => row.displayStatus === "scheduled"
      ).length,
      addedDayOf: participantRows.filter(
        (row) => row.assignment_type === "added_day_of"
      ).length,
    };
  }, [participantRows, schedule]);

  const serviceSummary = useMemo(() => {
    const categoryMap = new Map();
    const topicMap = new Map();

    attendanceRecords.forEach((record) => {
      const rows = record.attendance_service_hours || [];

      rows.forEach((row) => {
        const hours = Number(row.hours || 0);

        if (hours <= 0) return;

        const categoryId = row.service_categories?.id || "uncategorized";
        const categoryName = row.service_categories?.name || "Uncategorized";

        if (!categoryMap.has(categoryId)) {
          categoryMap.set(categoryId, {
            id: categoryId,
            name: categoryName,
            hours: 0,
          });
        }

        categoryMap.get(categoryId).hours += hours;

        const topicId = row.lesson_topics?.id || "no-topic";
        const topicName = row.lesson_topics?.name || "No Topic";
        const topicKey = `${categoryId}-${topicId}`;

        if (!topicMap.has(topicKey)) {
          topicMap.set(topicKey, {
            id: topicKey,
            categoryName,
            topicName,
            hours: 0,
          });
        }

        topicMap.get(topicKey).hours += hours;
      });
    });

    const categories = Array.from(categoryMap.values()).sort(
      (a, b) => b.hours - a.hours
    );

    const topics = Array.from(topicMap.values()).sort(
      (a, b) => b.hours - a.hours
    );

    const total = categories.reduce((sum, row) => sum + row.hours, 0);

    return {
      total,
      categories,
      topics,
    };
  }, [attendanceRecords]);

  const loadScheduleDetails = useEffectEvent(loadData);

  useEffect(() => {
    document.title = "Schedule Details | GaitWay Internal";
    const loadTimer = window.setTimeout(loadScheduleDetails, 0);

    return () => window.clearTimeout(loadTimer);
  }, [scheduleId]);

  function formatDate(value) {
    if (!value) return "-";

    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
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

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function formatHours(value) {
    return `${Number(value || 0).toFixed(2)} hrs`;
  }

  function buildDateTime(dateString, timeString) {
    const [year, month, day] = dateString.split("-").map(Number);
    const [hour, minute] = timeString.split(":").map(Number);

    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }

  function calculateHours(startTime, endTime) {
    if (!startTime || !endTime || !schedule?.shift_date) return 0;

    const start = buildDateTime(schedule.shift_date, startTime);
    const end = buildDateTime(schedule.shift_date, endTime);
    const diffMs = end.getTime() - start.getTime();

    if (diffMs <= 0) return 0;

    return Math.round((diffMs / 1000 / 60 / 60) * 100) / 100;
  }

  function calculateAttendanceHours(clockInAt, clockOutAt) {
    if (!clockInAt || !clockOutAt) return 0;

    const start = new Date(clockInAt);
    const end = new Date(clockOutAt);
    const diffMs = end.getTime() - start.getTime();

    if (diffMs <= 0) return 0;

    return Math.round((diffMs / 1000 / 60 / 60) * 100) / 100;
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
    if (status === "cancelled") return "danger";
    if (status === "excused") return "warning";

    return "default";
  }

  function formatAssignmentType(value) {
    if (value === "added_day_of") return "Added Day-Of";
    return "Planned";
  }

  function getAssignmentVariant(value) {
    if (value === "added_day_of") return "warning";
    return "default";
  }

  function addDaysToDateString(dateString, days) {
    const [year, month, day] = dateString.split("-").map(Number);
    const date = new Date(year, month - 1, day);

    date.setDate(date.getDate() + days);

    const nextYear = date.getFullYear();
    const nextMonth = String(date.getMonth() + 1).padStart(2, "0");
    const nextDay = String(date.getDate()).padStart(2, "0");

    return `${nextYear}-${nextMonth}-${nextDay}`;
  }

  function openCopyForm() {
    setCopyForm({
      ...emptyCopyForm,
      newDate: schedule?.shift_date
        ? addDaysToDateString(schedule.shift_date, 7)
        : "",
    });
    setShowCopyForm(true);
  }

  function closeCopyForm() {
    setShowCopyForm(false);
    setCopyForm(emptyCopyForm);
  }

  function updateCopyField(field, value) {
    setCopyForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function buildConflictDateTime(dateString, timeString) {
    if (!dateString || !timeString) return null;

    const normalizedTime = String(timeString).slice(0, 5);
    const [year, month, day] = dateString.split("-").map(Number);
    const [hour, minute] = normalizedTime.split(":").map(Number);

    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }

  function doTimeRangesOverlap(startA, endA, startB, endB) {
    return startA < endB && startB < endA;
  }

  function getParticipantDisplayName(participantId) {
    const participant = allParticipants.find((item) => item.id === participantId);
    const assignedParticipant = schedule?.scheduled_shift_participants?.find(
      (row) => row.participant_id === participantId
    )?.participants;

    const item = participant || assignedParticipant;

    if (!item) return "Unknown participant";

    return `${item.participant_code} - ${item.first_name} ${item.last_name}`;
  }

  async function checkParticipantScheduleConflicts({
    participantIds,
    date,
    startTime,
    endTime,
    excludeScheduleId = null,
  }) {
    if (!participantIds?.length || !date || !startTime || !endTime) {
      return true;
    }

    const currentStartAt = buildConflictDateTime(date, startTime);
    const currentEndAt = buildConflictDateTime(date, endTime);

    if (!currentStartAt || !currentEndAt) {
      return true;
    }

    const { data, error } = await supabase
      .from("scheduled_shift_participants")
      .select(
        `
        id,
        participant_id,
        scheduled_shift_id,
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
      .in("participant_id", participantIds)
      .eq("scheduled_shifts.shift_date", date)
      .eq("scheduled_shifts.is_cancelled", false);

    if (error) {
      console.error("Error checking schedule conflicts:", error);
      alert(error.message);
      return false;
    }

    const conflicts = (data || []).filter((row) => {
      if (excludeScheduleId && row.scheduled_shift_id === excludeScheduleId) {
        return false;
      }

      const shift = row.scheduled_shifts;

      if (!shift) return false;

      const existingStartAt = buildConflictDateTime(
        shift.shift_date,
        shift.start_time
      );
      const existingEndAt = buildConflictDateTime(shift.shift_date, shift.end_time);

      if (!existingStartAt || !existingEndAt) return false;

      return doTimeRangesOverlap(
        currentStartAt,
        currentEndAt,
        existingStartAt,
        existingEndAt
      );
    });

    if (conflicts.length === 0) {
      return true;
    }

    const conflictMessage = conflicts
      .slice(0, 8)
      .map((row) => {
        const shift = row.scheduled_shifts;
        const participantName = getParticipantDisplayName(row.participant_id);

        return `${participantName}\n${shift.title || "Untitled Schedule"}: ${String(
          shift.start_time
        ).slice(0, 5)} - ${String(shift.end_time).slice(0, 5)}`;
      })
      .join("\n\n");

    alert(
      `Schedule conflict found.\n\nA participant is already scheduled during this time.\n\n${conflictMessage}\n\nPlease adjust the time or remove the participant before saving.`
    );

    return false;
  }

  async function handleCopySchedule(event) {
    event.preventDefault();

    if (!schedule) return;

    if (!copyForm.newDate) {
      alert("Please choose a new date for the copied schedule.");
      return;
    }

    if (copyForm.newDate === schedule.shift_date) {
      alert("Please choose a different date for the copied schedule.");
      return;
    }

    if (!schedule.scheduled_shift_participants?.length) {
      alert("This schedule has no participants to copy. Add participants first.");
      return;
    }

    if (!schedule.scheduled_service_blocks?.length) {
      alert("This schedule has no service blocks to copy. Add a service block first.");
      return;
    }

    if (copyForm.copyParticipants) {
      const participantIdsToCopy =
        schedule.scheduled_shift_participants?.map((row) => row.participant_id) || [];

      const noScheduleConflicts = await checkParticipantScheduleConflicts({
        participantIds: participantIdsToCopy,
        date: copyForm.newDate,
        startTime: schedule.start_time,
        endTime: schedule.end_time,
      });

      if (!noScheduleConflicts) return;
    }

    const confirmed = window.confirm(
      `Copy this schedule to ${copyForm.newDate}? You will be able to review it before using it.`
    );

    if (!confirmed) return;

    setCopying(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { data: newSchedule, error: scheduleError } = await supabase
      .from("scheduled_shifts")
      .insert({
        title: schedule.title,
        shift_date: copyForm.newDate,
        start_time: schedule.start_time,
        end_time: schedule.end_time,
        program_id: schedule.programs?.id || null,
        staff_member_id: schedule.staff_members?.id || null,
        location: copyForm.copyLocation ? schedule.location || null : null,
        notes: null,
        main_service_category_id: null,
        lesson_topic_id: null,
        is_cancelled: false,
        created_by: user?.id || null,
      })
      .select("id")
      .single();

    if (scheduleError) {
      setCopying(false);
      console.error("Error copying schedule:", scheduleError);
      alert(scheduleError.message);
      return;
    }

    if (copyForm.copyParticipants) {
      const participantRowsToCopy =
        schedule.scheduled_shift_participants?.map((row) => ({
          scheduled_shift_id: newSchedule.id,
          participant_id: row.participant_id,
          status: "scheduled",
          assignment_type: "planned",
        })) || [];

      if (participantRowsToCopy.length > 0) {
        const { error: participantsError } = await supabase
          .from("scheduled_shift_participants")
          .insert(participantRowsToCopy);

        if (participantsError) {
          await cleanupCopiedSchedule(newSchedule.id);
          setCopying(false);
          console.error("Error copying participants:", participantsError);
          alert(participantsError.message);
          return;
        }
      }
    }

    if (copyForm.copyServiceBlocks) {
      const serviceBlockRows =
        schedule.scheduled_service_blocks?.map((block) => ({
          scheduled_shift_id: newSchedule.id,
          service_category_id: block.service_categories?.id || null,
          lesson_topic_id: block.lesson_topics?.id || null,
          staff_member_id: copyForm.copyBlockStaffAssignments
            ? block.staff_members?.id || schedule.staff_members?.id || null
            : schedule.staff_members?.id || null,
          start_time: block.start_time,
          end_time: block.end_time,
          notes: null,
        })) || [];

      if (serviceBlockRows.length > 0) {
        const { error: serviceBlocksError } = await supabase
          .from("scheduled_service_blocks")
          .insert(serviceBlockRows);

        if (serviceBlocksError) {
          await cleanupCopiedSchedule(newSchedule.id);
          setCopying(false);
          console.error("Error copying service blocks:", serviceBlocksError);
          alert(serviceBlocksError.message);
          return;
        }
      }
    }

    setCopying(false);
    closeCopyForm();
    navigate(`/schedules/${newSchedule.id}`);
  }

  async function cleanupCopiedSchedule(scheduleIdToRemove) {
    await supabase
      .from("scheduled_shift_participants")
      .delete()
      .eq("scheduled_shift_id", scheduleIdToRemove);
    await supabase
      .from("scheduled_service_blocks")
      .delete()
      .eq("scheduled_shift_id", scheduleIdToRemove);
    await supabase.from("scheduled_shifts").delete().eq("id", scheduleIdToRemove);
  }

  async function handleDeleteSchedule() {
    if (!schedule) return;

    if (hasAttendanceRecords) {
      alert(
        "This schedule already has attendance records. It cannot be deleted. You can cancel it instead."
      );
      return;
    }

    const confirmed = window.confirm(
      "Delete this schedule? This will remove the schedule, assigned participants, and service blocks."
    );

    if (!confirmed) return;

    setDeleting(true);

    const { error: participantError } = await supabase
      .from("scheduled_shift_participants")
      .delete()
      .eq("scheduled_shift_id", schedule.id);

    if (participantError) {
      setDeleting(false);
      console.error("Error deleting assigned participants:", participantError);
      alert(participantError.message);
      return;
    }

    const { error: blockError } = await supabase
      .from("scheduled_service_blocks")
      .delete()
      .eq("scheduled_shift_id", schedule.id);

    if (blockError) {
      setDeleting(false);
      console.error("Error deleting service blocks:", blockError);
      alert(blockError.message);
      return;
    }

    const { error: scheduleError } = await supabase
      .from("scheduled_shifts")
      .delete()
      .eq("id", schedule.id);

    if (scheduleError) {
      setDeleting(false);
      console.error("Error deleting schedule:", scheduleError);
      alert(scheduleError.message);
      return;
    }

    setDeleting(false);
    navigate("/schedules");
  }

  async function handleAddParticipant(event) {
    event.preventDefault();

    if (!selectedParticipantToAdd) {
      alert("Please select a participant to add.");
      return;
    }

    const noScheduleConflicts = await checkParticipantScheduleConflicts({
      participantIds: [selectedParticipantToAdd],
      date: schedule.shift_date,
      startTime: schedule.start_time,
      endTime: schedule.end_time,
      excludeScheduleId: schedule.id,
    });

    if (!noScheduleConflicts) return;

    setAddingParticipant(true);

    const { error } = await supabase.from("scheduled_shift_participants").insert({
      scheduled_shift_id: schedule.id,
      participant_id: selectedParticipantToAdd,
      status: "scheduled",
      assignment_type: hasAttendanceRecords ? "added_day_of" : "planned",
    });

    if (error) {
      setAddingParticipant(false);
      console.error("Error adding participant:", error);
      alert(error.message);
      return;
    }

    setAddingParticipant(false);
    setSelectedParticipantToAdd("");
    setParticipantSearch("");
    setShowAddParticipantForm(false);
    await loadData();
  }

  function hydrateServiceBlockForms(sourceSchedule = schedule) {
    const forms =
      sourceSchedule?.scheduled_service_blocks?.map((block) => ({
        id: block.id,
        start_time: String(block.start_time || "").slice(0, 5),
        end_time: String(block.end_time || "").slice(0, 5),
        service_category_id: block.service_categories?.id || "",
        lesson_topic_id: block.lesson_topics?.id || "",
        staff_member_id: block.staff_members?.id || "",
        notes: block.notes || "",
        isNew: false,
        markedForDelete: false,
      })) || [];

    setServiceBlockForms(forms);
  }

  function openManageBlocksForm() {
    hydrateServiceBlockForms();
    setShowManageBlocksForm(true);
  }

  function closeManageBlocksForm() {
    setShowManageBlocksForm(false);
    setServiceBlockForms([]);
  }

  function addManagedBlock() {
    const shiftStart = String(schedule?.start_time || "").slice(0, 5);
    const shiftEnd = String(schedule?.end_time || "").slice(0, 5);
    const activeBlocks = serviceBlockForms.filter(
      (block) => !block.markedForDelete
    );
    const latestEnd = activeBlocks.reduce(
      (latest, block) =>
        block.end_time && block.end_time > latest ? block.end_time : latest,
      shiftStart
    );

    if (activeBlocks.length > 0 && latestEnd >= shiftEnd) {
      alert(
        "There is no time remaining in the shift. Shorten an existing block before adding another one."
      );
      return;
    }

    setServiceBlockForms((current) => [
      ...current,
      {
        ...emptyServiceBlockForm,
        start_time: activeBlocks.length === 0 ? shiftStart : latestEnd,
        end_time: shiftEnd,
        staff_member_id: schedule?.staff_members?.id || "",
      },
    ]);
  }

  function updateManagedBlock(index, field, value) {
    setServiceBlockForms((current) =>
      current.map((block, blockIndex) =>
        blockIndex === index ? { ...block, [field]: value } : block
      )
    );
  }

  function removeManagedBlock(index) {
    setServiceBlockForms((current) =>
      current.map((block, blockIndex) => {
        if (blockIndex !== index) return block;

        if (block.isNew) {
          return { ...block, markedForDelete: true };
        }

        return { ...block, markedForDelete: true };
      })
    );
  }

  function restoreManagedBlock(index) {
    setServiceBlockForms((current) =>
      current.map((block, blockIndex) =>
        blockIndex === index ? { ...block, markedForDelete: false } : block
      )
    );
  }

  function validateServiceBlocks() {
    const activeBlocks = serviceBlockForms.filter(
      (block) => !block.markedForDelete
    );

    if (activeBlocks.length === 0) {
      alert("Please keep at least one service block.");
      return false;
    }

    for (const block of activeBlocks) {
      if (!block.start_time || !block.end_time || !block.service_category_id) {
        alert("Each service block needs start time, end time, and category.");
        return false;
      }

      if (block.end_time <= block.start_time) {
        alert("Each service block end time must be after start time.");
        return false;
      }

      if (
        block.start_time < String(schedule.start_time).slice(0, 5) ||
        block.end_time > String(schedule.end_time).slice(0, 5)
      ) {
        alert("Service blocks must stay inside the main shift time.");
        return false;
      }
    }

    const sortedBlocks = [...activeBlocks].sort((a, b) =>
      a.start_time.localeCompare(b.start_time)
    );

    for (let index = 1; index < sortedBlocks.length; index += 1) {
      if (sortedBlocks[index].start_time < sortedBlocks[index - 1].end_time) {
        alert("Service blocks cannot overlap. Please adjust their times.");
        return false;
      }
    }

    const shiftStart = String(schedule.start_time).slice(0, 5);
    const shiftEnd = String(schedule.end_time).slice(0, 5);
    const hasUncoveredTime =
      sortedBlocks[0].start_time > shiftStart ||
      sortedBlocks[sortedBlocks.length - 1].end_time < shiftEnd ||
      sortedBlocks.some(
        (block, index) =>
          index > 0 && block.start_time > sortedBlocks[index - 1].end_time
      );

    if (
      hasUncoveredTime &&
      !window.confirm(
        "There are gaps between the main shift and its service blocks. Time worked in those gaps will appear in Unassigned Hours. Save anyway?"
      )
    ) {
      return false;
    }

    return true;
  }

  async function handleSaveServiceBlocks(event) {
    event.preventDefault();

    if (!validateServiceBlocks()) return;

    const confirmed = window.confirm(
      "Save these service blocks and update the service hours for this schedule?"
    );

    if (!confirmed) return;

    setSavingBlocks(true);

    const blocksToDelete = serviceBlockForms.filter(
      (block) => block.id && block.markedForDelete
    );

    const blocksToInsert = serviceBlockForms.filter(
      (block) => !block.id && !block.markedForDelete
    );

    const blocksToUpdate = serviceBlockForms.filter(
      (block) => block.id && !block.markedForDelete
    );

    for (const block of blocksToDelete) {
      const { error } = await supabase
        .from("scheduled_service_blocks")
        .delete()
        .eq("id", block.id);

      if (error) {
        setSavingBlocks(false);
        console.error("Error deleting service block:", error);
        alert(error.message);
        return;
      }
    }

    for (const block of blocksToUpdate) {
      const { error } = await supabase
        .from("scheduled_service_blocks")
        .update({
          start_time: block.start_time,
          end_time: block.end_time,
          service_category_id: block.service_category_id,
          lesson_topic_id: block.lesson_topic_id || null,
          staff_member_id: block.staff_member_id || schedule.staff_members?.id || null,
          notes: block.notes.trim() || null,
        })
        .eq("id", block.id);

      if (error) {
        setSavingBlocks(false);
        console.error("Error updating service block:", error);
        alert(error.message);
        return;
      }
    }

    if (blocksToInsert.length > 0) {
      const insertRows = blocksToInsert.map((block) => ({
        scheduled_shift_id: schedule.id,
        start_time: block.start_time,
        end_time: block.end_time,
        service_category_id: block.service_category_id,
        lesson_topic_id: block.lesson_topic_id || null,
        staff_member_id: block.staff_member_id || schedule.staff_members?.id || null,
        notes: block.notes.trim() || null,
      }));

      const { error } = await supabase
        .from("scheduled_service_blocks")
        .insert(insertRows);

      if (error) {
        setSavingBlocks(false);
        console.error("Error adding service blocks:", error);
        alert(error.message);
        return;
      }
    }

    const recalculationResult = await recalculateServiceHoursForSchedule(
      schedule.id
    );

    if (!recalculationResult.success) {
      console.error("Service hours refresh failed:", recalculationResult.error);

      alert(
        "Service blocks were saved, but service hours could not be refreshed. Please review this schedule."
      );
    }

    setSavingBlocks(false);
    setShowManageBlocksForm(false);
    setServiceBlockForms([]);
    await loadData();
  }

  if (loading) {
    return (
      <div className="page">
        <Card>
          <p className="muted">Loading schedule...</p>
        </Card>
      </div>
    );
  }

  if (!schedule) return null;

  const hasAttendanceRecords = attendanceRecords.length > 0;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Schedule Details</p>
          <h2>{schedule.title}</h2>
          <p className="muted">
            {formatDate(schedule.shift_date)} · {formatTime(schedule.start_time)} -{" "}
            {formatTime(schedule.end_time)}
          </p>
        </div>

        <div className="page-actions">
          <Button variant="ghost" onClick={() => navigate("/schedules")}>
            <ArrowLeft size={17} />
            Back
          </Button>

          <Button variant="secondary" onClick={loadData}>
            <RefreshCcw size={17} />
            Refresh
          </Button>

          <Button variant="secondary" onClick={openCopyForm}>
            <Copy size={17} />
            Copy
          </Button>

          {!hasAttendanceRecords && (
            <Button
              variant="danger"
              onClick={handleDeleteSchedule}
              disabled={deleting}
            >
              <Trash2 size={17} />
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          )}

          <Link to={`/schedules/${schedule.id}/edit`}>
            <Button>
              <Edit size={17} />
              Edit
            </Button>
          </Link>
        </div>
      </div>

      {schedule.is_cancelled && (
        <Card>
          <Badge variant="danger">Cancelled</Badge>
          <p className="muted">
            This schedule is cancelled and will not be used for participant
            clock-ins.
          </p>
        </Card>
      )}

      {showCopyForm && (
        <div ref={copyFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Copy Schedule</p>
                <h3>Create a Copy</h3>
                <p className="muted">
                  Copy this schedule to another date. You can review and adjust
                  the new schedule after it is created.
                </p>
              </div>

              <Button variant="ghost" onClick={closeCopyForm}>
                <X size={17} />
                Close
              </Button>
            </div>

            <form onSubmit={handleCopySchedule}>
              <div className="form-grid">
                <Input
                  id="copy-date"
                  label="New Date"
                  type="date"
                  value={copyForm.newDate}
                  onChange={(event) =>
                    updateCopyField("newDate", event.target.value)
                  }
                  required
                />

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={copyForm.copyBlockStaffAssignments}
                    onChange={(event) =>
                      updateCopyField(
                        "copyBlockStaffAssignments",
                        event.target.checked
                      )
                    }
                  />
                  <span>Keep each service block’s staff assignment</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={copyForm.copyLocation}
                    onChange={(event) =>
                      updateCopyField("copyLocation", event.target.checked)
                    }
                  />
                  <span>Copy location</span>
                </label>
              </div>

              <div className="form-actions">
                <Button type="submit" disabled={copying}>
                  <Copy size={17} />
                  {copying ? "Copying..." : "Copy Schedule"}
                </Button>

                <Button type="button" variant="secondary" onClick={closeCopyForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <div className="stats-grid">
        <Card>
          <p className="stat__label">Participants</p>
          <h3 className="stat__value">{summary.participants}</h3>
        </Card>

        <Card>
          <p className="stat__label">Service Blocks</p>
          <h3 className="stat__value">{summary.serviceBlocks}</h3>
        </Card>

        <Card>
          <p className="stat__label">Present</p>
          <h3 className="stat__value">{summary.present}</h3>
        </Card>

        <Card>
          <p className="stat__label">Absent</p>
          <h3 className="stat__value">{summary.absent}</h3>
        </Card>

        <Card>
          <p className="stat__label">Service Hours</p>
          <h3 className="stat__value">{formatHours(serviceSummary.total)}</h3>
        </Card>
      </div>

      <div className="detail-grid">
        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Main Shift</p>
              <h3>Schedule Information</h3>
            </div>
          </div>

          <div className="detail-list">
            <div>
              <span>Date</span>
              <strong>{formatDate(schedule.shift_date)}</strong>
            </div>

            <div>
              <span>Time</span>
              <strong>
                {formatTime(schedule.start_time)} -{" "}
                {formatTime(schedule.end_time)}
              </strong>
            </div>

            <div>
              <span>Program</span>
              <strong>{schedule.programs?.name || "-"}</strong>
            </div>

            <div>
              <span>Primary Shift Lead</span>
              <strong>{schedule.staff_members?.full_name || "-"}</strong>
            </div>

            <div>
              <span>Location</span>
              <strong>{schedule.location || "-"}</strong>
            </div>

            {schedule.notes && (
              <div>
                <span>Notes</span>
                <strong>{schedule.notes}</strong>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <p className="eyebrow">Service Plan</p>
              <h3>Service Blocks</h3>
              <p className="muted">
                These blocks define the activities scheduled during this shift.
              </p>
            </div>

            <Button variant="secondary" onClick={openManageBlocksForm}>
              <Edit size={17} />
              Manage Blocks
            </Button>
          </div>

          {schedule.scheduled_service_blocks?.length === 0 ? (
            <p className="muted">No service blocks have been added yet.</p>
          ) : (
            <div className="service-block-list service-block-list--detail">
              {schedule.scheduled_service_blocks.map((block) => (
                <div
                  key={block.id}
                  className="service-block-card service-block-card--detail"
                >
                  <div className="service-block-card__header">
                    <div>
                      <h4>{block.service_categories?.name || "Service"}</h4>
                      <p className="muted">
                        {formatTime(block.start_time)} -{" "}
                        {formatTime(block.end_time)}
                      </p>
                    </div>

                    <Badge variant="default">
                      {formatHours(calculateHours(block.start_time, block.end_time))}
                    </Badge>
                  </div>

                  {block.lesson_topics?.name && (
                    <p className="muted">Detail: {block.lesson_topics.name}</p>
                  )}

                  <div className="service-block-meta">
                    <span>Coach / Staff</span>
                    <strong>
                      {block.staff_members?.full_name ||
                        schedule.staff_members?.full_name ||
                        "Staff"}
                    </strong>
                  </div>

                  {block.notes && <p className="muted">{block.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {showManageBlocksForm && (
        <div ref={manageBlocksFormRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Service Blocks</p>
                <h3>Manage Service Blocks</h3>
                <p className="muted">
                  Edit the activities and times for this schedule. Saving your
                  changes will also update the related service hours.
                </p>
              </div>

              <Button variant="ghost" onClick={closeManageBlocksForm}>
                <X size={17} />
                Close
              </Button>
            </div>

            <form onSubmit={handleSaveServiceBlocks}>
              <div className="service-block-list">
                {serviceBlockForms.map((block, index) => {
                  if (block.isNew && block.markedForDelete) return null;

                  return (
                    <div
                      key={block.id || `new-${index}`}
                      className={
                        block.markedForDelete
                          ? "service-block-card service-block-card--deleted"
                          : "service-block-card"
                      }
                    >
                      <div className="service-block-card__header">
                        <h4>
                          {block.markedForDelete
                            ? "Service Block Marked for Removal"
                            : `Service Block ${index + 1}`}
                        </h4>

                        {block.markedForDelete ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => restoreManagedBlock(index)}
                          >
                            Restore
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => removeManagedBlock(index)}
                          >
                            <Trash2 size={16} />
                            Remove
                          </Button>
                        )}
                      </div>

                      {!block.markedForDelete && (
                        <>
                          <div className="form-grid">
                            <Input
                              id={`managed-start-${index}`}
                              label="Block Start"
                              type="time"
                              value={block.start_time}
                              onChange={(event) =>
                                updateManagedBlock(
                                  index,
                                  "start_time",
                                  event.target.value
                                )
                              }
                              required
                            />

                            <Input
                              id={`managed-end-${index}`}
                              label="Block End"
                              type="time"
                              value={block.end_time}
                              onChange={(event) =>
                                updateManagedBlock(
                                  index,
                                  "end_time",
                                  event.target.value
                                )
                              }
                              required
                            />

                            <Select
                              id={`managed-category-${index}`}
                              label="Service Category"
                              value={block.service_category_id}
                              onChange={(event) =>
                                updateManagedBlock(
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
                                </option>
                              ))}
                            </Select>

                            <Select
                              id={`managed-topic-${index}`}
                              label="Lesson Topic / Detail"
                              value={block.lesson_topic_id}
                              onChange={(event) =>
                                updateManagedBlock(
                                  index,
                                  "lesson_topic_id",
                                  event.target.value
                                )
                              }
                            >
                              <option value="">Optional</option>
                              {lessonTopics.map((topic) => (
                                <option key={topic.id} value={topic.id}>
                                  {topic.name}
                                </option>
                              ))}
                            </Select>

                            <Select
                              id={`managed-staff-${index}`}
                              label="Coach / Staff"
                              value={block.staff_member_id}
                              onChange={(event) =>
                                updateManagedBlock(
                                  index,
                                  "staff_member_id",
                                  event.target.value
                                )
                              }
                            >
                              <option value="">Use primary shift lead</option>
                              {staffMembers.map((staff) => (
                                <option key={staff.id} value={staff.id}>
                                  {staff.full_name}
                                </option>
                              ))}
                            </Select>
                          </div>

                          <label className="field field--full">
                            <span className="field__label">Block Notes</span>
                            <textarea
                              className="input textarea"
                              value={block.notes}
                              onChange={(event) =>
                                updateManagedBlock(
                                  index,
                                  "notes",
                                  event.target.value
                                )
                              }
                              placeholder="Optional notes for this service block..."
                            />
                          </label>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="form-actions">
                <Button type="button" variant="secondary" onClick={addManagedBlock}>
                  <Plus size={17} />
                  Add Block
                </Button>

                <Button type="submit" disabled={savingBlocks}>
                  <Save size={17} />
                  {savingBlocks ? "Saving..." : "Save Blocks"}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={closeManageBlocksForm}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <Card>
        <div className="card-header">
          <div>
            <p className="eyebrow">Service Summary</p>
            <h3>Service Hours</h3>
            <p className="muted">
              These totals are based on the time participants attended each
              scheduled service.
            </p>
          </div>

          <Badge variant="success">{formatHours(serviceSummary.total)}</Badge>
        </div>

        {serviceSummary.categories.length === 0 ? (
          <p className="muted">
            Service hours will appear here after participants clock in and out.
          </p>
        ) : (
          <div className="service-summary-list">
            {serviceSummary.categories.map((row) => (
              <div key={row.id} className="service-summary-row">
                <span>{row.name}</span>
                <strong>{formatHours(row.hours)}</strong>
              </div>
            ))}
          </div>
        )}

        {serviceSummary.topics.length > 0 && (
          <div className="service-summary-list service-summary-list--secondary">
            <h4>Details</h4>

            {serviceSummary.topics.map((row) => (
              <div key={row.id} className="service-summary-row">
                <span>
                  {row.categoryName}
                  {row.topicName && row.topicName !== "No Topic"
                    ? ` · ${row.topicName}`
                    : ""}
                </span>
                <strong>{formatHours(row.hours)}</strong>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <div className="card-header">
          <div>
            <p className="eyebrow">Participants</p>
            <h3>Assigned Participants</h3>
            <p className="muted">
              Participants assigned to this schedule and their attendance status.
            </p>
          </div>

          <Button
            variant="secondary"
            onClick={() => setShowAddParticipantForm(true)}
          >
            <UserPlus size={17} />
            Add Participant
          </Button>
        </div>

        {showAddParticipantForm && (
          <form
            ref={addParticipantFormRef}
            onSubmit={handleAddParticipant}
            className="inline-form"
          >
            <div className="toolbar toolbar--wrap">
              <div className="search-box">
                <Search size={18} />
                <input
                  value={participantSearch}
                  onChange={(event) => setParticipantSearch(event.target.value)}
                  placeholder="Search participants..."
                />
              </div>

              <Select
                id="add-participant"
                label="Participant"
                value={selectedParticipantToAdd}
                onChange={(event) =>
                  setSelectedParticipantToAdd(event.target.value)
                }
              >
                <option value="">Select participant</option>
                {availableParticipants.map((participant) => (
                  <option key={participant.id} value={participant.id}>
                    {participant.participant_code} - {participant.first_name}{" "}
                    {participant.last_name}
                  </option>
                ))}
              </Select>

              <Button type="submit" disabled={addingParticipant}>
                <Plus size={17} />
                {addingParticipant ? "Adding..." : "Add"}
              </Button>

              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setShowAddParticipantForm(false);
                  setParticipantSearch("");
                  setSelectedParticipantToAdd("");
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Client ID</th>
                <th>Participant</th>
                <th>Assignment</th>
                <th>Status</th>
                <th>Clock In</th>
                <th>Clock Out</th>
                <th>Attendance Hours</th>
                <th>Happy Scores</th>
              </tr>
            </thead>

            <tbody>
              {participantRows.length === 0 && (
                <tr>
                  <td colSpan="8" className="empty-cell">
                    No participants assigned.
                  </td>
                </tr>
              )}

              {participantRows.map((row) => {
                const participant = row.participants;
                const attendance = row.attendance;
                const attendanceHours = calculateAttendanceHours(
                  attendance?.clock_in_at,
                  attendance?.clock_out_at
                );

                return (
                  <tr key={row.id}>
                    <td>
                      <strong>{participant?.participant_code}</strong>
                    </td>

                    <td>
                      {participant?.first_name} {participant?.last_name}
                    </td>

                    <td>
                      <Badge variant={getAssignmentVariant(row.assignment_type)}>
                        {formatAssignmentType(row.assignment_type)}
                      </Badge>
                    </td>

                    <td>
                      <Badge variant={getStatusVariant(row.displayStatus)}>
                        {formatStatusLabel(row.displayStatus)}
                      </Badge>
                    </td>

                    <td>{formatTime(attendance?.clock_in_at)}</td>
                    <td>{formatTime(attendance?.clock_out_at)}</td>

                    <td>
                      {attendanceHours > 0 ? formatHours(attendanceHours) : "-"}
                    </td>

                    <td>
                      In: {attendance?.happy_score_in ?? "-"} / Out:{" "}
                      {attendance?.happy_score_out ?? "-"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="card-header">
          <div>
            <p className="eyebrow">Attendance</p>
            <h3>Attendance Records</h3>
            <p className="muted">
              See when participants clocked in and out for this schedule.
            </p>
          </div>

          <Link to={`/attendance?scheduleId=${schedule.id}`}>
            <Button variant="secondary">
              <UserCheck size={17} />
              View in Attendance
            </Button>
          </Link>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Client ID</th>
                <th>Participant</th>
                <th>Clock In</th>
                <th>Clock Out</th>
                <th>Attendance Hours</th>
                <th>Service Hours</th>
                <th>Status</th>
                <th>Record History</th>
              </tr>
            </thead>

            <tbody>
              {attendanceRecords.length === 0 && (
                <tr>
                  <td colSpan="8" className="empty-cell">
                    No attendance records found for this schedule.
                  </td>
                </tr>
              )}

              {attendanceRecords.map((record) => {
                const attendanceHours = calculateAttendanceHours(
                  record.clock_in_at,
                  record.clock_out_at
                );

                const serviceHours = record.attendance_service_hours?.reduce(
                  (total, row) => total + Number(row.hours || 0),
                  0
                );
                const corrections = getAttendanceCorrections(
                  record,
                  timeCorrections
                );
                const recordLabels = getAttendanceLabels(record, corrections);

                return (
                  <tr key={record.id}>
                    <td>
                      <strong>{record.participants?.participant_code}</strong>
                    </td>

                    <td>
                      {record.participants?.first_name}{" "}
                      {record.participants?.last_name}
                    </td>

                    <td>{formatTime(record.clock_in_at)}</td>
                    <td>{formatTime(record.clock_out_at)}</td>

                    <td>
                      {attendanceHours > 0 ? formatHours(attendanceHours) : "-"}
                    </td>

                    <td>{serviceHours > 0 ? formatHours(serviceHours) : "-"}</td>

                    <td>
                      <Badge variant={getStatusVariant(record.status)}>
                        {formatStatusLabel(record.status)}
                      </Badge>
                    </td>

                    <td>
                      {recordLabels.length > 0 ? (
                        <div className="attendance-labels">
                          {recordLabels.map((item) => (
                            <Badge key={item.key} variant={item.variant}>
                              {item.label}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export default ScheduleDetailPage;
