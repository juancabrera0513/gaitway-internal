import { useEffect, useMemo, useState } from "react";
import { Edit, Plus, RefreshCcw } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Badge from "../../components/ui/Badge";

const tabs = [
  {
    id: "programs",
    label: "Programs",
    table: "programs",
    fields: ["name", "description"],
  },
  {
    id: "service_categories",
    label: "Service Categories",
    table: "service_categories",
    fields: ["name", "description"],
  },
  {
    id: "lesson_topics",
    label: "Lesson Topics",
    table: "lesson_topics",
    fields: ["name", "description"],
  },
{
  id: "staff_members",
  label: "Staff / Leads",
  table: "staff_members",
  fields: ["full_name", "title", "email", "phone"],
},
];

const emptyForms = {
  programs: {
    name: "",
    description: "",
    is_active: true,
  },
  service_categories: {
    name: "",
    description: "",
    is_active: true,
  },
  lesson_topics: {
    name: "",
    description: "",
    is_active: true,
  },
  staff_members: {
    full_name: "",
    title: "",
    email: "",
    phone: "",
    is_active: true,
  },
};

function SettingsPage() {
  const [activeTab, setActiveTab] = useState("programs");
  const [records, setRecords] = useState({
    programs: [],
    service_categories: [],
    lesson_topics: [],
    staff_members: [],
  });
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [form, setForm] = useState(emptyForms.programs);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const activeConfig = useMemo(() => {
    return tabs.find((tab) => tab.id === activeTab);
  }, [activeTab]);

  const activeRecords = records[activeTab] || [];

  const filteredRecords = useMemo(() => {
    const value = search.trim().toLowerCase();

    if (!value) return activeRecords;

    return activeRecords.filter((record) => {
      const searchableText = Object.values(record)
        .filter((item) => typeof item === "string")
        .join(" ")
        .toLowerCase();

      return searchableText.includes(value);
    });
  }, [activeRecords, search]);

  useEffect(() => {
    document.title = "Settings | GaitWay Internal";
    loadAllData();
  }, []);

  function handleTabChange(tabId) {
    setActiveTab(tabId);
    setSearch("");
    setShowForm(false);
    setEditingRecord(null);
    setForm(emptyForms[tabId]);
  }

  async function loadAllData() {
    setLoading(true);

    const [
      programsResult,
      categoriesResult,
      topicsResult,
      staffResult,
    ] = await Promise.all([
      supabase
        .from("programs")
        .select("*")
        .order("name", { ascending: true }),

      supabase
        .from("service_categories")
        .select("*")
        .order("name", { ascending: true }),

      supabase
        .from("lesson_topics")
        .select("*")
        .order("name", { ascending: true }),

      supabase
        .from("staff_members")
        .select("*")
        .order("full_name", { ascending: true }),
    ]);

    if (programsResult.error) {
      console.error("Error loading programs:", programsResult.error);
      alert(programsResult.error.message);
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

    setRecords({
      programs: programsResult.data || [],
      service_categories: categoriesResult.data || [],
      lesson_topics: topicsResult.data || [],
      staff_members: staffResult.data || [],
    });

    setLoading(false);
  }

  function openCreateForm() {
    setEditingRecord(null);
    setForm(emptyForms[activeTab]);
    setShowForm(true);
  }

  function openEditForm(record) {
    setEditingRecord(record);

    if (activeTab === "staff_members") {
      setForm({
        full_name: record.full_name || "",
        title: record.title || "",
        email: record.email || "",
        phone: record.phone || "",
        is_active: Boolean(record.is_active),
      });
    } else {
      setForm({
        name: record.name || "",
        description: record.description || "",
        is_active: Boolean(record.is_active),
      });
    }

    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingRecord(null);
    setForm(emptyForms[activeTab]);
  }

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function validateForm() {
    if (activeTab === "staff_members") {
      if (!form.full_name.trim()) {
        alert("Staff member name is required.");
        return false;
      }

      return true;
    }

    if (!form.name.trim()) {
      alert("Name is required.");
      return false;
    }

    return true;
  }

  function buildPayload() {
    if (activeTab === "staff_members") {
      return {
        full_name: form.full_name.trim(),
        title: form.title.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        is_active: Boolean(form.is_active),
      };
    }

    return {
      name: form.name.trim(),
      description: form.description.trim() || null,
      is_active: Boolean(form.is_active),
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (!validateForm()) return;

    setSaving(true);

    const payload = buildPayload();

    const result = editingRecord
      ? await supabase
          .from(activeConfig.table)
          .update(payload)
          .eq("id", editingRecord.id)
          .select()
          .single()
      : await supabase
          .from(activeConfig.table)
          .insert(payload)
          .select()
          .single();

    setSaving(false);

    if (result.error) {
      console.error("Settings save error:", result.error);
      alert(result.error.message);
      return;
    }

    closeForm();
    await loadAllData();
  }

  async function toggleActive(record) {
    const nextStatus = !record.is_active;

    const confirmed = window.confirm(
      `${nextStatus ? "Activate" : "Deactivate"} this record?`
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from(activeConfig.table)
      .update({ is_active: nextStatus })
      .eq("id", record.id);

    if (error) {
      console.error("Status update error:", error);
      alert(error.message);
      return;
    }

    await loadAllData();
  }

  function getRecordTitle(record) {
    if (activeTab === "staff_members") return record.full_name;

    return record.name;
  }

  function getRecordSubtitle(record) {
    if (activeTab === "staff_members") {
      const parts = [record.title, record.email, record.phone].filter(Boolean);
      return parts.join(" · ") || "No additional details";
    }

    return record.description || "No description";
  }

  function renderFormFields() {
    if (activeTab === "staff_members") {
      return (
        <div className="form-grid">
          <Input
            id="full_name"
            label="Full Name"
            value={form.full_name}
            onChange={(event) => updateField("full_name", event.target.value)}
            placeholder="Katie Ballinger"
            required
          />

          <Input
            id="title"
            label="Title"
            value={form.title}
            onChange={(event) => updateField("title", event.target.value)}
            placeholder="GaitWay Volunteer / Instructor"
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
            id="phone"
            label="Phone"
            value={form.phone}
            onChange={(event) => updateField("phone", event.target.value)}
            placeholder="Optional"
          />
        </div>
      );
    }

    return (
      <>
        <div className="form-grid">
          <Input
            id="name"
            label="Name"
            value={form.name}
            onChange={(event) => updateField("name", event.target.value)}
            placeholder="Enter name"
            required
          />
        </div>

        <label className="field field--full">
          <span className="field__label">Description</span>
          <textarea
            className="input textarea"
            value={form.description}
            onChange={(event) => updateField("description", event.target.value)}
            placeholder="Optional description..."
          />
        </label>
      </>
    );
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">System</p>
          <h2>Settings</h2>
        </div>

        <Button variant="secondary" onClick={loadAllData} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="report-tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={
                activeTab === tab.id
                  ? "report-tab report-tab--active"
                  : "report-tab"
              }
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <div className="page__header">
          <div>
            <p className="eyebrow">{activeConfig.label}</p>
            <h3>Manage {activeConfig.label}</h3>
            <p className="muted">
              Add, edit, activate, or deactivate records used throughout the
              system.
            </p>
          </div>

          <Button onClick={openCreateForm}>
            <Plus size={17} />
            Add {activeConfig.label.slice(0, -1)}
          </Button>
        </div>

        <div className="toolbar settings-toolbar">
          <div className="search-box">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${activeConfig.label.toLowerCase()}...`}
            />
          </div>
        </div>
      </Card>

      {showForm && (
        <Card>
          <div className="page__header">
            <div>
              <p className="eyebrow">
                {editingRecord ? "Edit Record" : "New Record"}
              </p>
              <h3>
                {editingRecord
                  ? `Edit ${activeConfig.label.slice(0, -1)}`
                  : `Add ${activeConfig.label.slice(0, -1)}`}
              </h3>
            </div>

            <Button variant="ghost" onClick={closeForm}>
              Cancel
            </Button>
          </div>

          <form onSubmit={handleSubmit}>
            {renderFormFields()}

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(event) =>
                  updateField("is_active", event.target.checked)
                }
              />
              <span>Active</span>
            </label>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                {saving
                  ? "Saving..."
                  : editingRecord
                  ? "Save Changes"
                  : "Create Record"}
              </Button>

              <Button type="button" variant="secondary" onClick={closeForm}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="card-header">
          <div>
            <h3>{activeConfig.label}</h3>
            <p className="muted">
              {loading
                ? "Loading records..."
                : `${filteredRecords.length} record(s) found.`}
            </p>
          </div>
        </div>

        <div className="settings-list">
          {!loading && filteredRecords.length === 0 && (
            <p className="muted">No records found.</p>
          )}

          {filteredRecords.map((record) => (
            <div key={record.id} className="settings-item">
              <div>
                <div className="settings-item__title-row">
                  <h4>{getRecordTitle(record)}</h4>
                  <Badge variant={record.is_active ? "success" : "warning"}>
                    {record.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>

                <p className="muted">{getRecordSubtitle(record)}</p>
              </div>

              <div className="settings-item__actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => openEditForm(record)}
                >
                  <Edit size={16} />
                  Edit
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => toggleActive(record)}
                >
                  {record.is_active ? "Deactivate" : "Activate"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default SettingsPage;