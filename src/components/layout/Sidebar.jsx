import { NavLink, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  Settings,
  TimerReset,
  Users,
} from "lucide-react";
import { supabase } from "../../lib/supabaseClient";

const navItems = [
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    label: "Participants",
    to: "/participants",
    icon: Users,
  },
  {
    label: "Clock In / Out",
    to: "/clock",
    icon: Clock,
  },
  {
    label: "Kiosk",
    to: "/kiosk",
    icon: MonitorSmartphone,
  },
  {
    label: "Open Sessions",
    to: "/open-clock-sessions",
    icon: TimerReset,
  },
  {
    label: "Schedules",
    to: "/schedules",
    icon: CalendarDays,
  },
  {
    label: "Attendance",
    to: "/attendance",
    icon: ClipboardCheck,
  },
  {
    label: "Unassigned Hours",
    to: "/unassigned-hours",
    icon: AlertTriangle,
  },
  {
    label: "Reports",
    to: "/reports",
    icon: FileSpreadsheet,
  },
  {
    label: "Settings",
    to: "/settings",
    icon: Settings,
  },
];

function Sidebar({ isOpen = false, onNavigate }) {
  const navigate = useNavigate();

  async function handleSignOut() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Sign out error:", error);
      alert("Unable to sign out. Please try again.");
      return;
    }

    if (typeof onNavigate === "function") {
      onNavigate();
    }

    navigate("/login", { replace: true });
  }

  return (
    <aside className={isOpen ? "sidebar sidebar--open" : "sidebar"}>
      <div className="sidebar__brand">
        <div className="sidebar__logo sidebar__logo--image">
          <img src="/gaitway-logo.png" alt="GaitWay logo" />
        </div>

        <div>
          <p className="sidebar__title">GaitWay</p>
          <p className="sidebar__subtitle">Internal System</p>
        </div>
      </div>

      <nav className="sidebar__nav">
        {navItems.map((item) => {
          const Icon = item.icon;

          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={({ isActive }) =>
                isActive
                  ? "sidebar__link sidebar__link--active"
                  : "sidebar__link"
              }
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}

        <button
          type="button"
          className="sidebar__link sidebar__link--logout"
          onClick={handleSignOut}
        >
          <LogOut size={18} />
          <span>Sign Out</span>
        </button>
      </nav>
    </aside>
  );
}

export default Sidebar;