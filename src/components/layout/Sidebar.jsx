import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  Clock,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  Settings,
} from "lucide-react";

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
      </nav>
    </aside>
  );
}

export default Sidebar;