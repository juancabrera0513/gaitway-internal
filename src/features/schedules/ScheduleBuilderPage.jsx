import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Plus, RotateCcw, Save, Trash2, XCircle } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const emptyForm = {
  title: "",
  shift_date: "",
  start_time: "",
  end_time: "",
  program_id: "",
  staff_member_id: "",
  location: "",
  notes: "",
};

const emptyServiceBlock = {
  start_time: "",
  end_time: "",
  service_category_id: "",
  lesson_topic_id: "",
  staff_member_id: "",
  notes: "",
};

function ScheduleBuilderPage() {
  const navigate = useNavigate();
  const { scheduleId } = useParams();

  const isEditMode = Boolean(scheduleId);

  const [form, setForm] = useState(emptyForm);
  const [serviceBlocks, setServiceBlocks] = useState([]);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState([]);
  const [existingParticipantStatuses, setExistingParticipantStatuses] =
    useState({});
  const [scheduleIsCancelled, setScheduleIsCancelled] = useState(false);
  const [hasAttendanceRecords, setHasAttendanceRecords] = useState(false);

  const [programs, setPrograms] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);
  const [participants, setParticipants] = useState([]);

  const [participantSearch, setParticipantSearch] = useState("");
  const [filterParticipantsByProgram, setFilterParticipantsByProgram] =
    useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const isProtectedEdit = isEditMode && hasAttendanceRecords;

  async function loadInitialData() {
    setLoading(true);

    const [
      programsResult,
      serviceCategoriesResult,
      lessonTopicsResult,
      staffMembersResult,
      participantsResult,
    ] = await Promise.all([
      supabase
        .from("programs")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),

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

      supabase
        .from("participants")
        .select(
          `
          id,
          participant_code,
          first_name,
          last_name,
          program_id,
          programs (
            name
          )
        `
        )
        .eq("status", "active")
        .order("participant_code", { ascending: true }),
    ]);

    if (programsResult.error) alert(programsResult.error.message);
    else setPrograms(programsResult.data || []);

    if (serviceCategoriesResult.error) {
      alert(serviceCategoriesResult.error.message);
    } else {
      setServiceCategories(serviceCategoriesResult.data || []);
    }

    if (lessonTopicsResult.error) alert(lessonTopicsResult.error.message);
    else setLessonTopics(lessonTopicsResult.data || []);

    if (staffMembersResult.error) alert(staffMembersResult.error.message);
    else setStaffMembers(staffMembersResult.data || []);

    if (participantsResult.error) alert(participantsResult.error.message);
    else setParticipants(participantsResult.data || []);

    if (isEditMode) {
      await loadScheduleForEdit();
    } else {
      setForm(emptyForm);
      setServiceBlocks([]);
      setSelectedParticipantIds([]);
      setExistingParticipantStatuses({});
      setScheduleIsCancelled(false);
      setHasAttendanceRecords(false);
    }

    setLoading(false);
  }

  const loadScheduleData = useEffectEvent(loadInitialData);

  useEffect(() => {
    document.title = isEditMode
      ? "Edit Schedule | GaitWay Internal"
      : "Create Schedule | GaitWay Internal";

    const loadTimer = window.setTimeout(loadScheduleData, 0);

    return () => window.clearTimeout(loadTimer);
  }, [scheduleId, isEditMode]);

  async function loadScheduleForEdit() {
    const [scheduleResult, attendanceResult] = await Promise.all([
      supabase
        .from("scheduled_shifts")
        .select(
          `
          id,
          title,
          shift_date,
          start_time,
          end_time,
          program_id,
          staff_member_id,
          location,
          notes,
          is_cancelled,
          scheduled_shift_participants (
            id,
            participant_id,
            status
          ),
          scheduled_service_blocks (
            id,
            start_time,
            end_time,
            service_category_id,
            lesson_topic_id,
            staff_member_id,
            notes
          )
        `
        )
        .eq("id", scheduleId)
        .single(),

      supabase
        .from("attendance_records")
        .select("id")
        .eq("scheduled_shift_id", scheduleId)
        .limit(1),
    ]);

    if (scheduleResult.error) {
      console.error("Error loading schedule:", scheduleResult.error);
      alert(scheduleResult.error.message);
      navigate("/schedules");
      return;
    }

    if (attendanceResult.error) {
      console.error("Error checking attendance:", attendanceResult.error);
    }

    const data = scheduleResult.data;

    setHasAttendanceRecords((attendanceResult.data || []).length > 0);

    setForm({
      title: data.title || "",
      shift_date: data.shift_date || "",
      start_time: normalizeTime(data.start_time),
      end_time: normalizeTime(data.end_time),
      program_id: data.program_id || "",
      staff_member_id: data.staff_member_id || "",
      location: data.location || "",
      notes: data.notes || "",
    });

    const participantIds =
      data.scheduled_shift_participants?.map((row) => row.participant_id) || [];

    const statusMap = {};

    data.scheduled_shift_participants?.forEach((row) => {
      statusMap[row.participant_id] = row.status || "scheduled";
    });

    setSelectedParticipantIds(participantIds);
    setExistingParticipantStatuses(statusMap);
    setScheduleIsCancelled(Boolean(data.is_cancelled));

    const blocks =
      data.scheduled_service_blocks?.map((block) => ({
        start_time: normalizeTime(block.start_time),
        end_time: normalizeTime(block.end_time),
        service_category_id: block.service_category_id || "",
        lesson_topic_id: block.lesson_topic_id || "",
        staff_member_id: block.staff_member_id || "",
        notes: block.notes || "",
      })) || [];

    setServiceBlocks(blocks);
  }

  const filteredParticipants = useMemo(() => {
    const value = participantSearch.trim().toLowerCase();

    return participants.filter((participant) => {
      const fullName =
        `${participant.first_name} ${participant.last_name}`.toLowerCase();

      let matchesProgram = true;

      if (filterParticipantsByProgram) {
        if (!form.program_id) {
          matchesProgram = false;
        } else {
          matchesProgram = participant.program_id === form.program_id;
        }
      }

      const matchesSearch =
        !value ||
        participant.participant_code?.toLowerCase().includes(value) ||
        fullName.includes(value) ||
        participant.programs?.name?.toLowerCase().includes(value);

      return matchesProgram && matchesSearch;
    });
  }, [
    participants,
    participantSearch,
    form.program_id,
    filterParticipantsByProgram,
  ]);

  function normalizeTime(value) {
    if (!value) return "";

    return value.slice(0, 5);
  }

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function addServiceBlock() {
    if (isProtectedEdit) {
      alert(
        "This schedule already has attendance records. Service blocks cannot be changed from this screen."
      );
      return;
    }

    if (!form.start_time || !form.end_time) {
      alert("Choose the main shift start and end times before adding a block.");
      return;
    }

    const latestEnd = serviceBlocks.reduce(
      (latest, block) =>
        block.end_time && block.end_time > latest ? block.end_time : latest,
      form.start_time
    );

    if (serviceBlocks.length > 0 && latestEnd >= form.end_time) {
      alert(
        "There is no time remaining in the shift. Shorten an existing block before adding another one."
      );
      return;
    }

    setServiceBlocks((current) => [
      ...current,
      {
        ...emptyServiceBlock,
        start_time: current.length === 0 ? form.start_time : latestEnd,
        end_time: form.end_time,
        staff_member_id: form.staff_member_id,
      },
    ]);
  }

  function updateServiceBlock(index, field, value) {
    if (isProtectedEdit) return;

    setServiceBlocks((current) =>
      current.map((block, blockIndex) =>
        blockIndex === index ? { ...block, [field]: value } : block
      )
    );
  }

  function removeServiceBlock(index) {
    if (isProtectedEdit) {
      alert(
        "This schedule already has attendance records. Service blocks cannot be removed."
      );
      return;
    }

    setServiceBlocks((current) =>
      current.filter((_, blockIndex) => blockIndex !== index)
    );
  }

  function toggleParticipant(participantId) {
    if (isProtectedEdit) {
      alert(
        "This schedule already has attendance records. Use the schedule detail page to add day-of participants."
      );
      return;
    }

    setSelectedParticipantIds((current) => {
      if (current.includes(participantId)) {
        return current.filter((id) => id !== participantId);
      }

      return [...current, participantId];
    });
  }

  function selectAllFilteredParticipants() {
    if (isProtectedEdit) {
      alert(
        "This schedule already has attendance records. Use the schedule detail page to add day-of participants."
      );
      return;
    }

    const ids = filteredParticipants.map((participant) => participant.id);

    setSelectedParticipantIds((current) => {
      const next = new Set(current);

      ids.forEach((id) => next.add(id));

      return Array.from(next);
    });
  }

  function clearSelectedParticipants() {
    if (isProtectedEdit) {
      alert(
        "This schedule already has attendance records. Participants cannot be cleared from this screen."
      );
      return;
    }

    setSelectedParticipantIds([]);
  }

  function buildConflictDateTime(dateString, timeString) {
    if (!dateString || !timeString) return null;

    const [year, month, day] = dateString.split("-").map(Number);
    const [hour, minute] = timeString.split(":").map(Number);

    return new Date(year, month - 1, day, hour, minute, 0, 0);
  }

  function doTimeRangesOverlap(startA, endA, startB, endB) {
    return startA < endB && startB < endA;
  }

  function getParticipantDisplayName(participantId) {
    const participant = participants.find((item) => item.id === participantId);

    if (!participant) return "Unknown participant";

    return `${participant.participant_code} - ${participant.first_name} ${participant.last_name}`;
  }

  async function checkParticipantScheduleConflicts() {
    if (isProtectedEdit) {
      return true;
    }

    if (!form.shift_date || !form.start_time || !form.end_time) {
      return true;
    }

    if (selectedParticipantIds.length === 0) {
      return true;
    }

    const currentStartAt = buildConflictDateTime(
      form.shift_date,
      form.start_time
    );
    const currentEndAt = buildConflictDateTime(form.shift_date, form.end_time);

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
      .in("participant_id", selectedParticipantIds)
      .eq("scheduled_shifts.shift_date", form.shift_date)
      .eq("scheduled_shifts.is_cancelled", false);

    if (error) {
      console.error("Error checking schedule conflicts:", error);
      alert(error.message);
      return false;
    }

    const conflicts = (data || []).filter((row) => {
      if (isEditMode && row.scheduled_shift_id === scheduleId) {
        return false;
      }

      const shift = row.scheduled_shifts;

      if (!shift) return false;

      const existingStartAt = buildConflictDateTime(
        shift.shift_date,
        normalizeTime(shift.start_time)
      );
      const existingEndAt = buildConflictDateTime(
        shift.shift_date,
        normalizeTime(shift.end_time)
      );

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

        return `${participantName}\n${shift.title || "Untitled Schedule"}: ${normalizeTime(
          shift.start_time
        )} - ${normalizeTime(shift.end_time)}`;
      })
      .join("\n\n");

    alert(
      `Schedule conflict found.\n\nA participant is already scheduled during this time.\n\n${conflictMessage}\n\nPlease adjust the time or remove the participant before saving.`
    );

    return false;
  }

  function validateForm() {
    if (!form.title.trim()) {
      alert("Schedule title is required.");
      return false;
    }

    if (!form.staff_member_id) {
      alert("Primary shift lead is required.");
      return false;
    }

    if (isProtectedEdit) {
      return true;
    }

    if (!form.shift_date) {
      alert("Date is required.");
      return false;
    }

    if (!form.start_time || !form.end_time) {
      alert("Start time and end time are required.");
      return false;
    }

    if (form.end_time <= form.start_time) {
      alert("End time must be after start time.");
      return false;
    }

    if (!form.program_id) {
      alert("Program is required.");
      return false;
    }

    if (serviceBlocks.length === 0) {
      alert("Please add at least one service block before saving this schedule.");
      return false;
    }

    if (selectedParticipantIds.length === 0) {
      alert("Select at least one participant.");
      return false;
    }

    for (const block of serviceBlocks) {
      if (!block.start_time || !block.end_time || !block.service_category_id) {
        alert("Each service block needs start time, end time, and category.");
        return false;
      }

      if (block.end_time <= block.start_time) {
        alert("Each service block end time must be after start time.");
        return false;
      }

      if (block.start_time < form.start_time || block.end_time > form.end_time) {
        alert("Service blocks must be inside the main shift time.");
        return false;
      }
    }

    const sortedBlocks = [...serviceBlocks].sort((a, b) =>
      a.start_time.localeCompare(b.start_time)
    );

    for (let index = 1; index < sortedBlocks.length; index += 1) {
      if (sortedBlocks[index].start_time < sortedBlocks[index - 1].end_time) {
        alert("Service blocks cannot overlap. Please adjust their times.");
        return false;
      }
    }

    const hasUncoveredTime =
      sortedBlocks[0].start_time > form.start_time ||
      sortedBlocks[sortedBlocks.length - 1].end_time < form.end_time ||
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

  async function handleSubmit(event) {
    event.preventDefault();

    if (!validateForm()) return;

    const noScheduleConflicts = await checkParticipantScheduleConflicts();

    if (!noScheduleConflicts) return;

    setSaving(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    let schedulePayload = {
      title: form.title.trim(),
      staff_member_id: form.staff_member_id,
      location: form.location.trim() || null,
      notes: form.notes.trim() || null,
    };

    if (!isProtectedEdit) {
      schedulePayload = {
        ...schedulePayload,
        shift_date: form.shift_date,
        start_time: form.start_time,
        end_time: form.end_time,
        program_id: form.program_id,
        main_service_category_id: null,
        lesson_topic_id: null,
      };
    }

    let targetScheduleId = scheduleId;

    if (isEditMode) {
      const { error: updateError } = await supabase
        .from("scheduled_shifts")
        .update(schedulePayload)
        .eq("id", scheduleId);

      if (updateError) {
        setSaving(false);
        console.error("Error updating schedule:", updateError);
        alert(updateError.message);
        return;
      }
    } else {
      const { data: schedule, error: scheduleError } = await supabase
        .from("scheduled_shifts")
        .insert({
          ...schedulePayload,
          created_by: user?.id || null,
        })
        .select("id")
        .single();

      if (scheduleError) {
        setSaving(false);
        console.error("Error creating schedule:", scheduleError);
        alert(scheduleError.message);
        return;
      }

      targetScheduleId = schedule.id;
    }

    if (!isProtectedEdit) {
      const participantsSaved = await saveParticipants(targetScheduleId);

      if (!participantsSaved) {
        if (!isEditMode) {
          await cleanupNewSchedule(targetScheduleId);
        }
        setSaving(false);
        return;
      }

      const blocksSaved = await saveServiceBlocks(targetScheduleId);

      if (!blocksSaved) {
        if (!isEditMode) {
          await cleanupNewSchedule(targetScheduleId);
        }
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    navigate(`/schedules/${targetScheduleId}`);
  }

  async function cleanupNewSchedule(targetScheduleId) {
    await supabase
      .from("scheduled_shift_participants")
      .delete()
      .eq("scheduled_shift_id", targetScheduleId);
    await supabase
      .from("scheduled_service_blocks")
      .delete()
      .eq("scheduled_shift_id", targetScheduleId);
    await supabase.from("scheduled_shifts").delete().eq("id", targetScheduleId);
  }

  async function saveParticipants(targetScheduleId) {
    if (isEditMode) {
      const { error: deleteError } = await supabase
        .from("scheduled_shift_participants")
        .delete()
        .eq("scheduled_shift_id", targetScheduleId);

      if (deleteError) {
        console.error("Error clearing participants:", deleteError);
        alert(deleteError.message);
        return false;
      }
    }

    const participantRows = selectedParticipantIds.map((participantId) => ({
      scheduled_shift_id: targetScheduleId,
      participant_id: participantId,
      status: existingParticipantStatuses[participantId] || "scheduled",
      assignment_type: "planned",
    }));

    const { error: insertError } = await supabase
      .from("scheduled_shift_participants")
      .insert(participantRows);

    if (insertError) {
      console.error("Error saving participants:", insertError);
      alert(insertError.message);
      return false;
    }

    return true;
  }

  async function saveServiceBlocks(targetScheduleId) {
    if (isEditMode) {
      const { error: deleteError } = await supabase
        .from("scheduled_service_blocks")
        .delete()
        .eq("scheduled_shift_id", targetScheduleId);

      if (deleteError) {
        console.error("Error clearing service blocks:", deleteError);
        alert(deleteError.message);
        return false;
      }
    }

    const blockRows = serviceBlocks.map((block) => ({
      scheduled_shift_id: targetScheduleId,
      service_category_id: block.service_category_id,
      lesson_topic_id: block.lesson_topic_id || null,
      staff_member_id: block.staff_member_id || form.staff_member_id || null,
      start_time: block.start_time,
      end_time: block.end_time,
      notes: block.notes.trim() || null,
    }));

    const { error: insertError } = await supabase
      .from("scheduled_service_blocks")
      .insert(blockRows);

    if (insertError) {
      console.error("Error saving service blocks:", insertError);
      alert(insertError.message);
      return false;
    }

    return true;
  }

  async function handleCancelSchedule() {
    if (!isEditMode) return;

    const confirmed = window.confirm(
      "Cancel this schedule? Participants will no longer be able to clock in for it."
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from("scheduled_shifts")
      .update({ is_cancelled: true })
      .eq("id", scheduleId);

    if (error) {
      console.error("Error cancelling schedule:", error);
      alert(error.message);
      return;
    }

    setScheduleIsCancelled(true);
  }

  async function handleReactivateSchedule() {
    if (!isEditMode) return;

    const confirmed = window.confirm("Reactivate this schedule?");

    if (!confirmed) return;

    const { error } = await supabase
      .from("scheduled_shifts")
      .update({ is_cancelled: false })
      .eq("id", scheduleId);

    if (error) {
      console.error("Error reactivating schedule:", error);
      alert(error.message);
      return;
    }

    setScheduleIsCancelled(false);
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

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Schedule Builder</p>
          <h2>{isEditMode ? "Edit Schedule" : "Create Schedule"}</h2>
          <p className="muted">
            {isEditMode
              ? "Update this schedule while keeping attendance records accurate."
              : "Create a schedule, assign participants, and define service blocks."}
          </p>
        </div>

        <div className="page-actions">
          {isEditMode && !scheduleIsCancelled && (
            <Button variant="secondary" onClick={handleCancelSchedule}>
              <XCircle size={17} />
              Cancel Schedule
            </Button>
          )}

          {isEditMode && scheduleIsCancelled && (
            <Button variant="secondary" onClick={handleReactivateSchedule}>
              <RotateCcw size={17} />
              Reactivate Schedule
            </Button>
          )}

          <Button variant="ghost" onClick={() => navigate("/schedules")}>
            Back
          </Button>
        </div>
      </div>

      {isProtectedEdit && (
        <Card>
          <Badge variant="warning">Schedule Locked</Badge>
          <p className="muted">
            This schedule already has attendance records. Some items are locked
            to keep attendance and reporting accurate. You can still update the
            title, primary lead, location, notes, or cancel/reactivate the
            schedule.
          </p>
        </Card>
      )}

      {scheduleIsCancelled && (
        <Card>
          <Badge variant="danger">Cancelled</Badge>
          <p className="muted">
            This schedule is currently cancelled and will not be used for
            participant clock-ins.
          </p>
        </Card>
      )}

      <form onSubmit={handleSubmit}>
        <Card>
          <div className="card-header">
            <div>
              <h3>Main Shift</h3>
              <p className="muted">
                The main shift defines the date, time, program, and staff lead.
                Service blocks below define what happens during the shift.
              </p>
            </div>
          </div>

          <div className="form-grid">
            <Input
              id="title"
              label="Schedule Title"
              value={form.title}
              onChange={(event) => updateField("title", event.target.value)}
              required
            />

            <Input
              id="shift-date"
              label="Date"
              type="date"
              value={form.shift_date}
              disabled={isProtectedEdit}
              onChange={(event) =>
                updateField("shift_date", event.target.value)
              }
              required={!isProtectedEdit}
            />

            <Input
              id="start-time"
              label="Start Time"
              type="time"
              value={form.start_time}
              disabled={isProtectedEdit}
              onChange={(event) =>
                updateField("start_time", event.target.value)
              }
              required={!isProtectedEdit}
            />

            <Input
              id="end-time"
              label="End Time"
              type="time"
              value={form.end_time}
              disabled={isProtectedEdit}
              onChange={(event) => updateField("end_time", event.target.value)}
              required={!isProtectedEdit}
            />

            <Select
              id="program"
              label="Program"
              value={form.program_id}
              disabled={isProtectedEdit}
              onChange={(event) => updateField("program_id", event.target.value)}
              required={!isProtectedEdit}
            >
              <option value="">Select program</option>
              {programs.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </Select>

            <Select
              id="staff"
              label="Primary Shift Lead"
              value={form.staff_member_id}
              onChange={(event) =>
                updateField("staff_member_id", event.target.value)
              }
              required
            >
              <option value="">Select staff lead</option>
              {staffMembers.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.full_name}
                </option>
              ))}
            </Select>

            <Input
              id="location"
              label="Location"
              value={form.location}
              onChange={(event) => updateField("location", event.target.value)}
              placeholder="Example: Ranch"
            />
          </div>

          <label className="field field--full">
            <span className="field__label">Internal Notes</span>
            <textarea
              className="input textarea"
              value={form.notes}
              onChange={(event) => updateField("notes", event.target.value)}
              placeholder="Optional notes for staff..."
            />
          </label>
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <h3>Service Blocks</h3>
              <p className="muted">
                Service blocks define the activities that happen during this
                shift. They are used to organize service hours by category.
              </p>
            </div>

            <Button
              type="button"
              variant="secondary"
              onClick={addServiceBlock}
              disabled={isProtectedEdit}
            >
              <Plus size={17} />
              Add Block
            </Button>
          </div>

          {serviceBlocks.length === 0 && (
            <p className="muted">No service blocks added yet.</p>
          )}

          <div className="service-block-list">
            {serviceBlocks.map((block, index) => (
              <div key={index} className="service-block-card">
                <div className="service-block-card__header">
                  <h4>Service Block {index + 1}</h4>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => removeServiceBlock(index)}
                    disabled={isProtectedEdit}
                  >
                    <Trash2 size={16} />
                    Remove
                  </Button>
                </div>

                <div className="form-grid">
                  <Input
                    id={`block-start-${index}`}
                    label="Block Start"
                    type="time"
                    value={block.start_time}
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(index, "start_time", event.target.value)
                    }
                    required={!isProtectedEdit}
                  />

                  <Input
                    id={`block-end-${index}`}
                    label="Block End"
                    type="time"
                    value={block.end_time}
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(index, "end_time", event.target.value)
                    }
                    required={!isProtectedEdit}
                  />

                  <Select
                    id={`block-category-${index}`}
                    label="Service Category"
                    value={block.service_category_id}
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(
                        index,
                        "service_category_id",
                        event.target.value
                      )
                    }
                    required={!isProtectedEdit}
                  >
                    <option value="">Select category</option>
                    {serviceCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>

                  <Select
                    id={`block-topic-${index}`}
                    label="Lesson Topic / Detail"
                    value={block.lesson_topic_id}
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(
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
                    id={`block-staff-${index}`}
                    label="Coach / Staff"
                    value={block.staff_member_id}
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(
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
                    disabled={isProtectedEdit}
                    onChange={(event) =>
                      updateServiceBlock(index, "notes", event.target.value)
                    }
                    placeholder="Optional notes for this service block..."
                  />
                </label>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <div>
              <h3>Assign Participants</h3>
              <p className="muted">
                Select the participants scheduled for this shift. If attendance
                has already started, day-of participants can be added from the
                schedule detail page.
              </p>
            </div>

            <div className="page-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={selectAllFilteredParticipants}
                disabled={isProtectedEdit}
              >
                Select Filtered
              </Button>

              <Button
                type="button"
                variant="ghost"
                onClick={clearSelectedParticipants}
                disabled={isProtectedEdit}
              >
                Clear Selected
              </Button>
            </div>
          </div>

          <div className="toolbar toolbar--wrap">
            <div className="search-box">
              <input
                value={participantSearch}
                onChange={(event) => setParticipantSearch(event.target.value)}
                placeholder="Search participants..."
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={filterParticipantsByProgram}
                onChange={(event) =>
                  setFilterParticipantsByProgram(event.target.checked)
                }
              />
              <span>Show selected program participants only</span>
            </label>
          </div>

          <p className="muted">
            {selectedParticipantIds.length} participant(s) selected.
            {isProtectedEdit
              ? " Participant assignment is locked because this schedule has attendance records."
              : ""}
          </p>

          <div className="participant-picker">
            {filteredParticipants.map((participant) => {
              const isSelected = selectedParticipantIds.includes(participant.id);

              return (
                <button
                  key={participant.id}
                  type="button"
                  className={
                    isSelected
                      ? "participant-pill participant-pill--selected"
                      : "participant-pill"
                  }
                  onClick={() => toggleParticipant(participant.id)}
                  disabled={isProtectedEdit}
                >
                  <strong>{participant.participant_code}</strong>
                  <span>
                    {participant.first_name} {participant.last_name}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="form-actions">
          <Button type="submit" disabled={saving}>
            <Save size={17} />
            {saving
              ? "Saving..."
              : isEditMode
              ? "Save Changes"
              : "Create Schedule"}
          </Button>

          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              isEditMode
                ? navigate(`/schedules/${scheduleId}`)
                : navigate("/schedules")
            }
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

export default ScheduleBuilderPage;
