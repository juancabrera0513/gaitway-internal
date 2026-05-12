import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

function AppLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  function openSidebar() {
    setIsSidebarOpen(true);
  }

  function closeSidebar() {
    setIsSidebarOpen(false);
  }

  return (
    <div className="app-shell">
      <button
        type="button"
        className={
          isSidebarOpen
            ? "mobile-menu-toggle mobile-menu-toggle--open"
            : "mobile-menu-toggle"
        }
        onClick={isSidebarOpen ? closeSidebar : openSidebar}
        aria-label={isSidebarOpen ? "Close menu" : "Open menu"}
      >
        {isSidebarOpen ? <X size={22} /> : <Menu size={22} />}
      </button>

      <button
        type="button"
        className={
          isSidebarOpen
            ? "mobile-sidebar-backdrop mobile-sidebar-backdrop--open"
            : "mobile-sidebar-backdrop"
        }
        onClick={closeSidebar}
        aria-label="Close menu overlay"
      />

      <Sidebar isOpen={isSidebarOpen} onNavigate={closeSidebar} />

      <div className="app-main">
        <Topbar />

        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AppLayout;