import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  Plus,
  RefreshCcw,
  RotateCcw,
  Search,
} from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Select from "../../components/ui/Select";
import Badge from "../../components/ui/Badge";

const HISTORY_PAGE_SIZE = 10;

const emptyForm = {
  participant_code: "",
  first_name: "",
  last_name: "",
  date_of_birth: "",
  start_date: "",
  zip_code: "",
  program_id: "",
  kiosk_pin: "",
  phone: "",
  email: "",
  address: "",
  emergency_contact_name: "",
  emergency_contact_phone: "",
  include_in_grant_reporting: true,
  notes: "",
};

function ParticipantsPage() {
  const [participants, setParticipants] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingParticipant, setEditingParticipant] = useState(null);
  const [selectedParticipant, setSelectedParticipant] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [historyPage, setHistoryPage] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);

  const formRef = useRef(null);
  const detailsRef = useRef(null);

  useEffect(() => {
    document.title = "Participants | GaitWay Internal";
    loadData();
  }, []);

  useEffect(() => {
    if (showForm && formRef.current) {
      formRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [showForm, editingParticipant]);

  useEffect(() => {
    if (selectedParticipant && detailsRef.current) {
      detailsRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [selectedParticipant]);

  async function loadData() {
    setLoading(true);

    const [participantsResult, programsResult] = await Promise.all([
      supabase
        .from("participants")
        .select(
          `
          id,
          participant_code,
          first_name,
          last_name,
          date_of_birth,
          start_date,
          age,
          zip_code,
          kiosk_pin,
          phone,
          email,
          address,
          emergency_contact_name,
          emergency_contact_phone,
          include_in_grant_reporting,
          notes,
          status,
          program_id,
          programs (
            id,
            name
          )
        `
        )
        .order("participant_code", { ascending: true }),

      supabase
        .from("programs")
        .select("id, name")
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (participantsResult.error) {
      console.error("Error loading participants:", participantsResult.error);
      alert(participantsResult.error.message);
    } else {
      setParticipants(participantsResult.data || []);
    }

    if (programsResult.error) {
      console.error("Error loading programs:", programsResult.error);
      alert(programsResult.error.message);
    } else {
      setPrograms(programsResult.data || []);
    }

    setLoading(false);
  }

  async function loadAttendanceHistory(participantId, page = 0) {
    setHistoryLoading(true);

    const from = page * HISTORY_PAGE_SIZE;
    const to = from + HISTORY_PAGE_SIZE;

    const { data, error } = await supabase
      .from("attendance_records")
      .select(
        `
        id,
        attendance_date,
        clock_in_at,
        clock_out_at,
        happy_score_in,
        happy_score_out,
        status,
        clock_status,
        manual_schedule_name,
        scheduled_shifts (
          title,
          start_time,
          end_time
        )
      `
      )
      .eq("participant_id", participantId)
      .order("attendance_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("Error loading attendance history:", error);
      alert(error.message);
      setAttendanceHistory([]);
      setHistoryHasMore(false);
    } else {
      const rows = data || [];
      setAttendanceHistory(rows.slice(0, HISTORY_PAGE_SIZE));
      setHistoryHasMore(rows.length > HISTORY_PAGE_SIZE);
      setHistoryPage(page);
    }

    setHistoryLoading(false);
  }

  const filteredParticipants = useMemo(() => {
    const value = search.trim().toLowerCase();

    if (!value) return participants;

    return participants.filter((participant) => {
      const fullName =
        `${participant.first_name} ${participant.last_name}`.toLowerCase();

      const ageValue = calculateAge(participant.date_of_birth);
      const ageText = ageValue === "-" ? "" : String(ageValue);

      return (
        participant.participant_code?.toLowerCase().includes(value) ||
        fullName.includes(value) ||
        participant.zip_code?.toLowerCase().includes(value) ||
        participant.programs?.name?.toLowerCase().includes(value) ||
        participant.status?.toLowerCase().includes(value) ||
        participant.start_date?.toLowerCase().includes(value) ||
        participant.date_of_birth?.toLowerCase().includes(value) ||
        ageText.includes(value)
      );
    });
  }, [participants, search]);

  function openCreateForm() {
    setSelectedParticipant(null);
    setEditingParticipant(null);
    setForm(emptyForm);
    setShowForm(true);
  }

  function openEditForm(participant) {
    setSelectedParticipant(null);
    setEditingParticipant(participant);

    setForm({
      participant_code: participant.participant_code || "",
      first_name: participant.first_name || "",
      last_name: participant.last_name || "",
      date_of_birth: participant.date_of_birth || "",
      start_date: participant.start_date || "",
      zip_code: participant.zip_code || "",
      program_id: participant.program_id || "",
      kiosk_pin: participant.kiosk_pin || "",
      phone: participant.phone || "",
      email: participant.email || "",
      address: participant.address || "",
      emergency_contact_name: participant.emergency_contact_name || "",
      emergency_contact_phone: participant.emergency_contact_phone || "",
      include_in_grant_reporting:
        participant.include_in_grant_reporting !== false,
      notes: participant.notes || "",
    });

    setShowForm(true);
  }

  async function openParticipantDetails(participant) {
    setShowForm(false);
    setEditingParticipant(null);
    setSelectedParticipant(participant);
    setHistoryPage(0);
    await loadAttendanceHistory(participant.id, 0);
  }

  async function goToPreviousHistoryPage() {
    if (!selectedParticipant || historyPage === 0) return;

    await loadAttendanceHistory(selectedParticipant.id, historyPage - 1);
  }

  async function goToNextHistoryPage() {
    if (!selectedParticipant || !historyHasMore) return;

    await loadAttendanceHistory(selectedParticipant.id, historyPage + 1);
  }

  async function refreshCurrentHistory() {
    if (!selectedParticipant) return;

    await loadAttendanceHistory(selectedParticipant.id, historyPage);
  }

  function closeForm() {
    setShowForm(false);
    setEditingParticipant(null);
    setForm(emptyForm);
  }

  function closeDetails() {
    setSelectedParticipant(null);
    setAttendanceHistory([]);
    setHistoryPage(0);
    setHistoryHasMore(false);
  }

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!form.participant_code.trim()) {
      alert("Client ID is required.");
      return;
    }

    if (!form.first_name.trim()) {
      alert("First Name is required.");
      return;
    }

    if (!form.last_name.trim()) {
      alert("Last Name is required.");
      return;
    }

    setSaving(true);

    const calculatedAge = calculateAge(form.date_of_birth);

    const payload = {
      participant_code: form.participant_code.trim(),
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      date_of_birth: form.date_of_birth || null,
      start_date: form.start_date || null,
      age: calculatedAge === "-" ? null : calculatedAge,
      zip_code: form.zip_code.trim() || null,
      program_id: form.program_id || null,
      kiosk_pin: form.kiosk_pin.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      emergency_contact_name: form.emergency_contact_name.trim() || null,
      emergency_contact_phone: form.emergency_contact_phone.trim() || null,
      include_in_grant_reporting: form.include_in_grant_reporting,
      notes: form.notes.trim() || null,
      status: "active",
    };

    const result = editingParticipant
      ? await supabase
          .from("participants")
          .update(payload)
          .eq("id", editingParticipant.id)
          .select(
            `
            id,
            participant_code,
            first_name,
            last_name,
            date_of_birth,
            start_date,
            age,
            zip_code,
            kiosk_pin,
            phone,
            email,
            address,
            emergency_contact_name,
            emergency_contact_phone,
            include_in_grant_reporting,
            notes,
            status,
            program_id,
            programs (
              id,
              name
            )
          `
          )
          .single()
      : await supabase
          .from("participants")
          .insert(payload)
          .select(
            `
            id,
            participant_code,
            first_name,
            last_name,
            date_of_birth,
            start_date,
            age,
            zip_code,
            kiosk_pin,
            phone,
            email,
            address,
            emergency_contact_name,
            emergency_contact_phone,
            include_in_grant_reporting,
            notes,
            status,
            program_id,
            programs (
              id,
              name
            )
          `
          )
          .single();

    setSaving(false);

    if (result.error) {
      console.error("Error saving participant:", result.error);
      alert(result.error.message);
      return;
    }

    closeForm();
    await loadData();
  }

  async function archiveParticipant(participant) {
    const confirmed = window.confirm(
      `Archive ${participant.first_name} ${participant.last_name}?`
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from("participants")
      .update({ status: "archived" })
      .eq("id", participant.id);

    if (error) {
      console.error("Error archiving participant:", error);
      alert(error.message);
      return;
    }

    if (selectedParticipant?.id === participant.id) {
      closeDetails();
    }

    await loadData();
  }

  async function reactivateParticipant(participant) {
    const confirmed = window.confirm(
      `Reactivate ${participant.first_name} ${participant.last_name}?`
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from("participants")
      .update({ status: "active" })
      .eq("id", participant.id);

    if (error) {
      console.error("Error reactivating participant:", error);
      alert(error.message);
      return;
    }

    await loadData();
  }

  function calculateAge(dateOfBirth) {
    if (!dateOfBirth) return "-";

    const birthDate = new Date(`${dateOfBirth}T00:00:00`);
    const today = new Date();

    if (Number.isNaN(birthDate.getTime())) return "-";

    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDifference = today.getMonth() - birthDate.getMonth();
    const dayDifference = today.getDate() - birthDate.getDate();

    if (monthDifference < 0 || (monthDifference === 0 && dayDifference < 0)) {
      age -= 1;
    }

    return age >= 0 ? age : "-";
  }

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

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));
  }

  function calculateHours(clockInAt, clockOutAt) {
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
      active: "Active",
      inactive: "Inactive",
      archived: "Archived",
    };

    return labels[status] || status;
  }

  function getStatusVariant(status) {
    if (status === "active") return "success";
    if (status === "present") return "success";
    if (status === "late") return "warning";
    if (status === "make_up") return "warning";
    if (status === "absent") return "danger";
    if (status === "archived") return "warning";

    return "default";
  }

  const formAge = calculateAge(form.date_of_birth);

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Management</p>
          <h2>Participants</h2>
        </div>

        <div className="page-actions">
          <Button variant="secondary" onClick={loadData} disabled={loading}>
            <RefreshCcw size={17} />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>

          <Button onClick={openCreateForm}>
            <Plus size={17} />
            Add Participant
          </Button>
        </div>
      </div>

      <Card>
        <div className="toolbar toolbar--wrap">
          <div className="search-box">
            <Search size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by Client ID, name, zip code, program, status, DOB, or start date..."
            />
          </div>
        </div>
      </Card>

      {showForm && (
        <div ref={formRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">
                  {editingParticipant ? "Edit Record" : "New Record"}
                </p>
                <h3>
                  {editingParticipant ? "Edit Participant" : "Add Participant"}
                </h3>
              </div>

              <Button variant="ghost" onClick={closeForm}>
                Cancel
              </Button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <Input
                  id="participant_code"
                  label="Client ID"
                  value={form.participant_code}
                  onChange={(event) =>
                    updateField("participant_code", event.target.value)
                  }
                  placeholder="DM12"
                  required
                />

                <Select
                  id="program_id"
                  label="Program"
                  value={form.program_id}
                  onChange={(event) =>
                    updateField("program_id", event.target.value)
                  }
                >
                  <option value="">Select program</option>
                  {programs.map((program) => (
                    <option key={program.id} value={program.id}>
                      {program.name}
                    </option>
                  ))}
                </Select>

                <Input
                  id="first_name"
                  label="First Name"
                  value={form.first_name}
                  onChange={(event) =>
                    updateField("first_name", event.target.value)
                  }
                  placeholder="Olivia"
                  required
                />

                <Input
                  id="last_name"
                  label="Last Name"
                  value={form.last_name}
                  onChange={(event) =>
                    updateField("last_name", event.target.value)
                  }
                  placeholder="M."
                  required
                />

                <Input
                  id="date_of_birth"
                  label="Date of Birth"
                  type="date"
                  value={form.date_of_birth}
                  onChange={(event) =>
                    updateField("date_of_birth", event.target.value)
                  }
                />

                <Input
                  id="calculated-age"
                  label="Calculated Age"
                  value={formAge}
                  readOnly
                />

                <Input
                  id="start_date"
                  label="Started Date"
                  type="date"
                  value={form.start_date}
                  onChange={(event) =>
                    updateField("start_date", event.target.value)
                  }
                />

                <Input
                  id="zip_code"
                  label="Zip Code"
                  value={form.zip_code}
                  onChange={(event) =>
                    updateField("zip_code", event.target.value)
                  }
                  placeholder="63050"
                />

                <Input
                  id="kiosk_pin"
                  label="Kiosk PIN / Code"
                  value={form.kiosk_pin}
                  onChange={(event) =>
                    updateField("kiosk_pin", event.target.value)
                  }
                  placeholder="Optional"
                />

                <Input
                  id="phone"
                  label="Phone"
                  value={form.phone}
                  onChange={(event) => updateField("phone", event.target.value)}
                  placeholder="Optional"
                />

                <Input
                  id="email"
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={(event) => updateField("email", event.target.value)}
                  placeholder="Optional"
                />

                <Input
                  id="address"
                  label="Address"
                  value={form.address}
                  onChange={(event) =>
                    updateField("address", event.target.value)
                  }
                  placeholder="Optional"
                />

                <Input
                  id="emergency_contact_name"
                  label="Emergency Contact Name"
                  value={form.emergency_contact_name}
                  onChange={(event) =>
                    updateField("emergency_contact_name", event.target.value)
                  }
                  placeholder="Optional"
                />

                <Input
                  id="emergency_contact_phone"
                  label="Emergency Contact Phone"
                  value={form.emergency_contact_phone}
                  onChange={(event) =>
                    updateField("emergency_contact_phone", event.target.value)
                  }
                  placeholder="Optional"
                />
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.include_in_grant_reporting}
                  onChange={(event) =>
                    updateField(
                      "include_in_grant_reporting",
                      event.target.checked
                    )
                  }
                />
                Include in Grant Reporting
              </label>
              <p className="muted">
                Uncheck this for participants who should remain in the system
                but must be excluded from grant reports.
              </p>

              <label className="field field--full">
                <span className="field__label">Notes</span>
                <textarea
                  className="input textarea"
                  value={form.notes}
                  onChange={(event) => updateField("notes", event.target.value)}
                  placeholder="Optional internal notes..."
                />
              </label>

              <div className="form-actions">
                <Button type="submit" disabled={saving}>
                  {saving
                    ? "Saving..."
                    : editingParticipant
                    ? "Save Changes"
                    : "Create Participant"}
                </Button>

                <Button type="button" variant="secondary" onClick={closeForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {selectedParticipant && (
        <div ref={detailsRef}>
          <Card>
            <div className="page__header">
              <div>
                <p className="eyebrow">Participant Profile</p>
                <h3>
                  {selectedParticipant.participant_code} ·{" "}
                  {selectedParticipant.first_name} {selectedParticipant.last_name}
                </h3>
              </div>

              <div className="page-actions">
                <Button
                  variant="secondary"
                  onClick={() => openEditForm(selectedParticipant)}
                >
                  <Edit size={16} />
                  Edit
                </Button>

                <Button variant="ghost" onClick={closeDetails}>
                  Close
                </Button>
              </div>
            </div>

            <div className="participant-profile-grid">
              <div className="profile-panel">
                <p className="eyebrow">Basic Information</p>

                <div className="profile-info-list">
                  <div>
                    <span>Program</span>
                    <strong>{selectedParticipant.programs?.name || "-"}</strong>
                  </div>

                  <div>
                    <span>Date of Birth</span>
                    <strong>
                      {formatDate(selectedParticipant.date_of_birth)}
                    </strong>
                  </div>

                  <div>
                    <span>Age</span>
                    <strong>
                      {calculateAge(selectedParticipant.date_of_birth)}
                    </strong>
                  </div>

                  <div>
                    <span>Started</span>
                    <strong>{formatDate(selectedParticipant.start_date)}</strong>
                  </div>

                  <div>
                    <span>Zip Code</span>
                    <strong>{selectedParticipant.zip_code || "-"}</strong>
                  </div>

                  <div>
                    <span>Status</span>
                    <Badge variant={getStatusVariant(selectedParticipant.status)}>
                      {formatStatusLabel(selectedParticipant.status)}
                    </Badge>
                  </div>

                  <div>
                    <span>Grant Reporting</span>
                    <Badge
                      variant={
                        selectedParticipant.include_in_grant_reporting !== false
                          ? "success"
                          : "warning"
                      }
                    >
                      {selectedParticipant.include_in_grant_reporting !== false
                        ? "Included"
                        : "Excluded"}
                    </Badge>
                  </div>

                  <div>
                    <span>Phone</span>
                    <strong>{selectedParticipant.phone || "-"}</strong>
                  </div>

                  <div>
                    <span>Email</span>
                    <strong>{selectedParticipant.email || "-"}</strong>
                  </div>

                  <div>
                    <span>Address</span>
                    <strong>{selectedParticipant.address || "-"}</strong>
                  </div>

                  <div>
                    <span>Kiosk PIN</span>
                    <strong>{selectedParticipant.kiosk_pin || "-"}</strong>
                  </div>
                </div>
              </div>

              <div className="profile-panel">
                <p className="eyebrow">Emergency Contact</p>

                <div className="profile-info-list">
                  <div>
                    <span>Name</span>
                    <strong>
                      {selectedParticipant.emergency_contact_name || "-"}
                    </strong>
                  </div>

                  <div>
                    <span>Phone</span>
                    <strong>
                      {selectedParticipant.emergency_contact_phone || "-"}
                    </strong>
                  </div>
                </div>

                <div className="section-divider"></div>

                <p className="eyebrow">Internal Notes</p>
                <p className="muted">
                  {selectedParticipant.notes || "No notes added."}
                </p>
              </div>
            </div>

            <div className="section-divider"></div>

            <div className="card-header">
              <div>
                <p className="eyebrow">History</p>
                <h3>Recent Attendance</h3>
                <p className="muted">
                  {historyLoading
                    ? "Loading attendance history..."
                    : `Showing page ${historyPage + 1}.`}
                </p>
              </div>

              <div className="pagination-actions">
                <Button
                  variant="secondary"
                  onClick={refreshCurrentHistory}
                  disabled={historyLoading}
                >
                  <RefreshCcw size={16} />
                  Refresh
                </Button>

                <Button
                  variant="secondary"
                  onClick={goToPreviousHistoryPage}
                  disabled={historyLoading || historyPage === 0}
                >
                  <ChevronLeft size={16} />
                  Previous
                </Button>

                <Button
                  variant="secondary"
                  onClick={goToNextHistoryPage}
                  disabled={historyLoading || !historyHasMore}
                >
                  Next
                  <ChevronRight size={16} />
                </Button>
              </div>
            </div>

            <div className="table-wrap">
              <table className="responsive-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Schedule</th>
                    <th>Clock In</th>
                    <th>Clock Out</th>
                    <th>Hours</th>
                    <th>Happy Scores</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {!historyLoading && attendanceHistory.length === 0 && (
                    <tr>
                      <td colSpan="7" className="empty-cell">
                        No attendance history found.
                      </td>
                    </tr>
                  )}

                  {attendanceHistory.map((record) => (
                    <tr key={record.id}>
                      <td data-label="Date">
                        {formatDate(record.attendance_date)}
                      </td>

                      <td data-label="Schedule">
                        {record.scheduled_shifts?.title ||
                          record.manual_schedule_name ||
                          "Unscheduled / Make-Up Shift"}
                      </td>

                      <td data-label="Clock In">
                        {formatTime(record.clock_in_at)}
                      </td>

                      <td data-label="Clock Out">
                        {formatTime(record.clock_out_at)}
                      </td>

                      <td data-label="Hours">
                        {calculateHours(record.clock_in_at, record.clock_out_at)}
                      </td>

                      <td data-label="Happy Scores">
                        In: {record.happy_score_in ?? "-"} / Out:{" "}
                        {record.happy_score_out ?? "-"}
                      </td>

                      <td data-label="Status">
                        <Badge variant={getStatusVariant(record.status)}>
                          {formatStatusLabel(record.status)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Card>
        <div className="card-header">
          <div>
            <h3>Participant Records</h3>
            <p className="muted">
              {loading
                ? "Loading participants..."
                : `${filteredParticipants.length} participant record(s) found.`}
            </p>
          </div>
        </div>

        <div className="table-wrap participants-desktop-table">
          <table>
            <thead>
              <tr>
                <th>Client ID</th>
                <th>Name</th>
                <th>Program</th>
                <th>Age</th>
                <th>Started</th>
                <th>Zip Code</th>
                <th>Grant Reporting</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {!loading && filteredParticipants.length === 0 && (
                <tr>
                  <td colSpan="9" className="empty-cell">
                    No participants found.
                  </td>
                </tr>
              )}

              {filteredParticipants.map((participant) => (
                <tr key={participant.id}>
                  <td>
                    <strong>{participant.participant_code}</strong>
                  </td>

                  <td>
                    {participant.first_name} {participant.last_name}
                  </td>

                  <td>{participant.programs?.name || "Not assigned"}</td>

                  <td>{calculateAge(participant.date_of_birth)}</td>

                  <td>{formatDate(participant.start_date)}</td>

                  <td>{participant.zip_code || "-"}</td>

                  <td>
                    <Badge
                      variant={
                        participant.include_in_grant_reporting !== false
                          ? "success"
                          : "warning"
                      }
                    >
                      {participant.include_in_grant_reporting !== false
                        ? "Included"
                        : "Excluded"}
                    </Badge>
                  </td>

                  <td>
                    <Badge variant={getStatusVariant(participant.status)}>
                      {formatStatusLabel(participant.status)}
                    </Badge>
                  </td>

                  <td>
                    <div className="table-actions">
                      <Button
                        variant="secondary"
                        onClick={() => openParticipantDetails(participant)}
                      >
                        <Eye size={16} />
                        View
                      </Button>

                      <Button
                        variant="secondary"
                        onClick={() => openEditForm(participant)}
                      >
                        <Edit size={16} />
                        Edit
                      </Button>

                      {participant.status === "archived" ? (
                        <Button
                          variant="ghost"
                          onClick={() => reactivateParticipant(participant)}
                        >
                          <RotateCcw size={16} />
                          Reactivate
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          onClick={() => archiveParticipant(participant)}
                        >
                          <Archive size={16} />
                          Archive
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="participants-mobile-list">
          {!loading && filteredParticipants.length === 0 && (
            <div className="empty-state">
              <p>No participants found.</p>
            </div>
          )}

          {filteredParticipants.map((participant) => (
            <details className="participant-mobile-card" key={participant.id}>
              <summary>
                <div className="participant-mobile-card__top">
                  <div className="participant-mobile-card__name">
                    <span>{participant.participant_code}</span>
                    <strong>
                      {participant.first_name} {participant.last_name}
                    </strong>
                  </div>

                  <Badge variant={getStatusVariant(participant.status)}>
                    {formatStatusLabel(participant.status)}
                  </Badge>
                </div>

                <div className="participant-mobile-card__meta">
                  <span>{participant.programs?.name || "Not assigned"}</span>
                  <span>Age: {calculateAge(participant.date_of_birth)}</span>
                  <span>Started: {formatDate(participant.start_date)}</span>
                </div>
              </summary>

              <div className="participant-mobile-card__body">
                <div className="participant-mobile-detail">
                  <span>Date of Birth</span>
                  <strong>{formatDate(participant.date_of_birth)}</strong>
                </div>

                <div className="participant-mobile-detail">
                  <span>Age</span>
                  <strong>{calculateAge(participant.date_of_birth)}</strong>
                </div>

                <div className="participant-mobile-detail">
                  <span>Started</span>
                  <strong>{formatDate(participant.start_date)}</strong>
                </div>

                <div className="participant-mobile-detail">
                  <span>Zip Code</span>
                  <strong>{participant.zip_code || "-"}</strong>
                </div>

                <div className="participant-mobile-detail">
                  <span>Grant Reporting</span>
                  <Badge
                    variant={
                      participant.include_in_grant_reporting !== false
                        ? "success"
                        : "warning"
                    }
                  >
                    {participant.include_in_grant_reporting !== false
                      ? "Included"
                      : "Excluded"}
                  </Badge>
                </div>

                <div className="participant-mobile-detail">
                  <span>Emergency Contact</span>
                  <strong>
                    {participant.emergency_contact_name
                      ? `${participant.emergency_contact_name}${
                          participant.emergency_contact_phone
                            ? `, ${participant.emergency_contact_phone}`
                            : ""
                        }`
                      : "-"}
                  </strong>
                </div>

                <div className="participant-mobile-actions">
                  <Button
                    variant="secondary"
                    onClick={() => openParticipantDetails(participant)}
                  >
                    <Eye size={16} />
                    View Full Profile
                  </Button>

                  <Button
                    variant="secondary"
                    onClick={() => openEditForm(participant)}
                  >
                    <Edit size={16} />
                    Edit
                  </Button>

                  {participant.status === "archived" ? (
                    <Button
                      variant="ghost"
                      onClick={() => reactivateParticipant(participant)}
                    >
                      <RotateCcw size={16} />
                      Reactivate
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      onClick={() => archiveParticipant(participant)}
                    >
                      <Archive size={16} />
                      Archive
                    </Button>
                  )}
                </div>
              </div>
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default ParticipantsPage;
