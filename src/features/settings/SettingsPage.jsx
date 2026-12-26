import { useEffect, useState } from "react";
import { RefreshCcw, Save } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Badge from "../../components/ui/Badge";
import { useAuth } from "../../context/useAuth";
import AttendanceAutomationPanel from "./AttendanceAutomationPanel";
import UserAccessPanel from "./UserAccessPanel";

const baseSettingTabs = [
  {
    id: "programs",
    label: "Programs",
  },
  {
    id: "categories",
    label: "Service Categories",
  },
  {
    id: "topics",
    label: "Lesson Topics",
  },
  {
    id: "staff",
    label: "Staff",
  },
];

const emptyProgramForm = {
  name: "",
  description: "",
};

const emptyCategoryForm = {
  name: "",
  description: "",
};

const emptyTopicForm = {
  name: "",
  description: "",
};

const emptyStaffForm = {
  full_name: "",
  title: "",
  email: "",
  phone: "",
};

function SettingsPage() {
  const { canManageUserAccess, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState("programs");

  const [programs, setPrograms] = useState([]);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [lessonTopics, setLessonTopics] = useState([]);
  const [staffMembers, setStaffMembers] = useState([]);

  const [programForm, setProgramForm] = useState(emptyProgramForm);
  const [categoryForm, setCategoryForm] = useState(emptyCategoryForm);
  const [topicForm, setTopicForm] = useState(emptyTopicForm);
  const [staffForm, setStaffForm] = useState(emptyStaffForm);

  const [editingProgram, setEditingProgram] = useState(null);
  const [editingCategory, setEditingCategory] = useState(null);
  const [editingTopic, setEditingTopic] = useState(null);
  const [editingStaff, setEditingStaff] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const settingTabs = [...baseSettingTabs];
  if (isAdmin) settingTabs.push({ id: "automation", label: "Attendance Automation" });
  if (canManageUserAccess) settingTabs.push({ id: "user-access", label: "User Access" });

  useEffect(() => {
    document.title = "Settings | GaitWay Internal";
    loadSettings();
  }, []);

  async function loadSettings() {
    setLoading(true);

    const [programsResult, categoriesResult, topicsResult, staffResult] =
      await Promise.all([
        supabase
          .from("programs")
          .select("id, name, description, is_active, created_at")
          .order("name", { ascending: true }),

        supabase
          .from("service_categories")
          .select("id, name, description, is_active, created_at")
          .order("name", { ascending: true }),

        supabase
          .from("lesson_topics")
          .select("id, name, description, is_active, created_at")
          .order("name", { ascending: true }),

        supabase
          .from("staff_members")
          .select("id, full_name, title, email, phone, is_active, created_at")
          .order("full_name", { ascending: true }),
      ]);

    if (programsResult.error) {
      console.error("Error loading programs:", programsResult.error);
      alert(programsResult.error.message);
    } else {
      setPrograms(programsResult.data || []);
    }

    if (categoriesResult.error) {
      console.error("Error loading service categories:", categoriesResult.error);
      alert(categoriesResult.error.message);
    } else {
      setServiceCategories(categoriesResult.data || []);
    }

    if (topicsResult.error) {
      console.error("Error loading lesson topics:", topicsResult.error);
      alert(topicsResult.error.message);
    } else {
      setLessonTopics(topicsResult.data || []);
    }

    if (staffResult.error) {
      console.error("Error loading staff:", staffResult.error);
      alert(staffResult.error.message);
    } else {
      setStaffMembers(staffResult.data || []);
    }

    setLoading(false);
  }

  function resetForms() {
    setProgramForm(emptyProgramForm);
    setCategoryForm(emptyCategoryForm);
    setTopicForm(emptyTopicForm);
    setStaffForm(emptyStaffForm);

    setEditingProgram(null);
    setEditingCategory(null);
    setEditingTopic(null);
    setEditingStaff(null);
  }

  function updateProgramField(field, value) {
    setProgramForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateCategoryField(field, value) {
    setCategoryForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateTopicField(field, value) {
    setTopicForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateStaffField(field, value) {
    setStaffForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function editProgram(program) {
    setActiveTab("programs");
    setEditingProgram(program);
    setProgramForm({
      name: program.name || "",
      description: program.description || "",
    });
  }

  function editCategory(category) {
    setActiveTab("categories");
    setEditingCategory(category);
    setCategoryForm({
      name: category.name || "",
      description: category.description || "",
    });
  }

  function editTopic(topic) {
    setActiveTab("topics");
    setEditingTopic(topic);
    setTopicForm({
      name: topic.name || "",
      description: topic.description || "",
    });
  }

  function editStaff(staff) {
    setActiveTab("staff");
    setEditingStaff(staff);
    setStaffForm({
      full_name: staff.full_name || "",
      title: staff.title || "",
      email: staff.email || "",
      phone: staff.phone || "",
    });
  }

  async function saveProgram(event) {
    event.preventDefault();

    if (!programForm.name.trim()) {
      alert("Program name is required.");
      return;
    }

    setSaving(true);

    const payload = {
      name: programForm.name.trim(),
      description: programForm.description.trim() || null,
      is_active: true,
    };

    const result = editingProgram
      ? await supabase.from("programs").update(payload).eq("id", editingProgram.id)
      : await supabase.from("programs").insert(payload);

    setSaving(false);

    if (result.error) {
      console.error("Error saving program:", result.error);
      alert(result.error.message);
      return;
    }

    resetForms();
    await loadSettings();
  }

  async function saveCategory(event) {
    event.preventDefault();

    if (!categoryForm.name.trim()) {
      alert("Service category name is required.");
      return;
    }

    setSaving(true);

    const payload = {
      name: categoryForm.name.trim(),
      description: categoryForm.description.trim() || null,
      is_active: true,
    };

    const result = editingCategory
      ? await supabase
          .from("service_categories")
          .update(payload)
          .eq("id", editingCategory.id)
      : await supabase.from("service_categories").insert(payload);

    setSaving(false);

    if (result.error) {
      console.error("Error saving service category:", result.error);
      alert(result.error.message);
      return;
    }

    resetForms();
    await loadSettings();
  }

  async function saveTopic(event) {
    event.preventDefault();

    if (!topicForm.name.trim()) {
      alert("Lesson topic name is required.");
      return;
    }

    setSaving(true);

    const payload = {
      name: topicForm.name.trim(),
      description: topicForm.description.trim() || null,
      is_active: true,
    };

    const result = editingTopic
      ? await supabase
          .from("lesson_topics")
          .update(payload)
          .eq("id", editingTopic.id)
      : await supabase.from("lesson_topics").insert(payload);

    setSaving(false);

    if (result.error) {
      console.error("Error saving lesson topic:", result.error);
      alert(result.error.message);
      return;
    }

    resetForms();
    await loadSettings();
  }

  async function saveStaff(event) {
    event.preventDefault();

    if (!staffForm.full_name.trim()) {
      alert("Staff name is required.");
      return;
    }

    setSaving(true);

    const payload = {
      full_name: staffForm.full_name.trim(),
      title: staffForm.title.trim() || null,
      email: staffForm.email.trim() || null,
      phone: staffForm.phone.trim() || null,
      is_active: true,
    };

    const result = editingStaff
      ? await supabase
          .from("staff_members")
          .update(payload)
          .eq("id", editingStaff.id)
      : await supabase.from("staff_members").insert(payload);

    setSaving(false);

    if (result.error) {
      console.error("Error saving staff member:", result.error);
      alert(result.error.message);
      return;
    }

    resetForms();
    await loadSettings();
  }

  async function toggleActive(tableName, row) {
    const nextStatus = !row.is_active;

    const confirmed = window.confirm(
      nextStatus
        ? "Reactivate this item?"
        : "Archive this item? Existing records will keep their history."
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from(tableName)
      .update({ is_active: nextStatus })
      .eq("id", row.id);

    if (error) {
      console.error(`Error updating ${tableName}:`, error);
      alert(error.message);
      return;
    }

    await loadSettings();
  }

  function renderStatusBadge(row) {
    return row.is_active ? (
      <Badge variant="success">Active</Badge>
    ) : (
      <Badge variant="warning">Archived</Badge>
    );
  }

  function renderPrograms() {
    return (
      <>
        <Card>
          <div className="card-header">
            <div>
              <h3>{editingProgram ? "Edit Program" : "Add Program"}</h3>
            </div>
          </div>

          <form onSubmit={saveProgram}>
            <div className="form-grid">
              <Input
                id="program-name"
                label="Program Name"
                value={programForm.name}
                onChange={(event) =>
                  updateProgramField("name", event.target.value)
                }
                placeholder="Example: DCA"
                required
              />

              <Input
                id="program-description"
                label="Description"
                value={programForm.description}
                onChange={(event) =>
                  updateProgramField("description", event.target.value)
                }
                placeholder="Optional"
              />
            </div>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                <Save size={17} />
                {saving
                  ? "Saving..."
                  : editingProgram
                  ? "Save Changes"
                  : "Add Program"}
              </Button>

              {editingProgram && (
                <Button type="button" variant="secondary" onClick={resetForms}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>

        <SettingsList
          title="Programs"
          rows={programs}
          nameField="name"
          emptyText="No programs found."
          onEdit={editProgram}
          onToggle={(row) => toggleActive("programs", row)}
          renderStatusBadge={renderStatusBadge}
        />
      </>
    );
  }

  function renderCategories() {
    return (
      <>
        <Card>
          <div className="card-header">
            <div>
              <h3>
                {editingCategory ? "Edit Service Category" : "Add Service Category"}
              </h3>
            </div>
          </div>

          <form onSubmit={saveCategory}>
            <div className="form-grid">
              <Input
                id="category-name"
                label="Category Name"
                value={categoryForm.name}
                onChange={(event) =>
                  updateCategoryField("name", event.target.value)
                }
                placeholder="Example: Horsemanship"
                required
              />

              <Input
                id="category-description"
                label="Description"
                value={categoryForm.description}
                onChange={(event) =>
                  updateCategoryField("description", event.target.value)
                }
                placeholder="Optional"
              />
            </div>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                <Save size={17} />
                {saving
                  ? "Saving..."
                  : editingCategory
                  ? "Save Changes"
                  : "Add Category"}
              </Button>

              {editingCategory && (
                <Button type="button" variant="secondary" onClick={resetForms}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>

        <SettingsList
          title="Service Categories"
          rows={serviceCategories}
          nameField="name"
          emptyText="No service categories found."
          onEdit={editCategory}
          onToggle={(row) => toggleActive("service_categories", row)}
          renderStatusBadge={renderStatusBadge}
        />
      </>
    );
  }

  function renderTopics() {
    return (
      <>
        <Card>
          <div className="card-header">
            <div>
              <h3>{editingTopic ? "Edit Lesson Topic" : "Add Lesson Topic"}</h3>
            </div>
          </div>

          <form onSubmit={saveTopic}>
            <div className="form-grid">
              <Input
                id="topic-name"
                label="Topic Name"
                value={topicForm.name}
                onChange={(event) =>
                  updateTopicField("name", event.target.value)
                }
                placeholder="Example: Horse Safety"
                required
              />

              <Input
                id="topic-description"
                label="Description"
                value={topicForm.description}
                onChange={(event) =>
                  updateTopicField("description", event.target.value)
                }
                placeholder="Optional"
              />
            </div>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                <Save size={17} />
                {saving ? "Saving..." : editingTopic ? "Save Changes" : "Add Topic"}
              </Button>

              {editingTopic && (
                <Button type="button" variant="secondary" onClick={resetForms}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>

        <SettingsList
          title="Lesson Topics"
          rows={lessonTopics}
          nameField="name"
          emptyText="No lesson topics found."
          onEdit={editTopic}
          onToggle={(row) => toggleActive("lesson_topics", row)}
          renderStatusBadge={renderStatusBadge}
        />
      </>
    );
  }

  function renderStaff() {
    return (
      <>
        <Card>
          <div className="card-header">
            <div>
              <h3>{editingStaff ? "Edit Staff Member" : "Add Staff Member"}</h3>
            </div>
          </div>

          <form onSubmit={saveStaff}>
            <div className="form-grid">
              <Input
                id="staff-name"
                label="Full Name"
                value={staffForm.full_name}
                onChange={(event) =>
                  updateStaffField("full_name", event.target.value)
                }
                placeholder="Staff name"
                required
              />

              <Input
                id="staff-title"
                label="Title"
                value={staffForm.title}
                onChange={(event) =>
                  updateStaffField("title", event.target.value)
                }
                placeholder="Optional"
              />

              <Input
                id="staff-email"
                label="Email"
                type="email"
                value={staffForm.email}
                onChange={(event) =>
                  updateStaffField("email", event.target.value)
                }
                placeholder="Optional"
              />

              <Input
                id="staff-phone"
                label="Phone"
                value={staffForm.phone}
                onChange={(event) =>
                  updateStaffField("phone", event.target.value)
                }
                placeholder="Optional"
              />
            </div>

            <div className="form-actions">
              <Button type="submit" disabled={saving}>
                <Save size={17} />
                {saving
                  ? "Saving..."
                  : editingStaff
                  ? "Save Changes"
                  : "Add Staff Member"}
              </Button>

              {editingStaff && (
                <Button type="button" variant="secondary" onClick={resetForms}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>

        <SettingsList
          title="Staff Members"
          rows={staffMembers}
          nameField="full_name"
          emptyText="No staff members found."
          onEdit={editStaff}
          onToggle={(row) => toggleActive("staff_members", row)}
          renderStatusBadge={renderStatusBadge}
          renderMeta={(row) => (
            <>
              {row.title && <span>{row.title}</span>}
              {row.email && <span>{row.email}</span>}
              {row.phone && <span>{row.phone}</span>}
            </>
          )}
        />
      </>
    );
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">System Setup</p>
          <h2>Settings</h2>
          <p className="muted">Manage programs, services, lesson topics, and staff.</p>
        </div>

        <Button variant="secondary" onClick={loadSettings} disabled={loading}>
          <RefreshCcw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      <Card>
        <div className="report-tabs">
          {settingTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={
                activeTab === tab.id
                  ? "report-tab report-tab--active"
                  : "report-tab"
              }
              onClick={() => {
                setActiveTab(tab.id);
                resetForms();
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      {activeTab === "automation" && isAdmin && <AttendanceAutomationPanel key={String(loading)} />}
      {activeTab === "programs" && renderPrograms()}
      {activeTab === "categories" && renderCategories()}
      {activeTab === "topics" && renderTopics()}
      {activeTab === "staff" && renderStaff()}
      {activeTab === "user-access" && canManageUserAccess && (
        <UserAccessPanel />
      )}
    </div>
  );
}

function SettingsList({
  title,
  rows,
  nameField,
  emptyText,
  onEdit,
  onToggle,
  renderStatusBadge,
  renderMeta,
}) {
  return (
    <Card>
      <div className="card-header">
        <div>
          <h3>{title}</h3>
          <p className="muted">{rows.length} item(s) found.</p>
        </div>
      </div>

      <div className="settings-list">
        {rows.length === 0 && (
          <div className="empty-state">
            <p>{emptyText}</p>
          </div>
        )}

        {rows.map((row) => (
          <div key={row.id} className="settings-list-card">
            <div>
              <strong>{row[nameField]}</strong>

              {row.description && <span>{row.description}</span>}

              {renderMeta && <div className="settings-list-meta">{renderMeta(row)}</div>}
            </div>

            <div className="settings-list-actions">
              {renderStatusBadge(row)}

              <Button variant="secondary" onClick={() => onEdit(row)}>
                Edit
              </Button>

              <Button variant="ghost" onClick={() => onToggle(row)}>
                {row.is_active ? "Archive" : "Reactivate"}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export default SettingsPage;
