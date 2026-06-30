import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

function AppLayout() {
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  function openSidebar() {
    setIsSidebarOpen(true);
  }

  function closeSidebar() {
    setIsSidebarOpen(false);
  }

  useEffect(() => {
    const closeTimer = window.setTimeout(closeSidebar, 0);

    window.scrollTo({
      top: 0,
      left: 0,
      behavior: "instant",
    });

    return () => window.clearTimeout(closeTimer);
  }, [location.pathname]);

  useEffect(() => {
    function handleEscape(event) {
      if (event.key === "Escape") {
        closeSidebar();
      }
    }

    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    if (isSidebarOpen) {
      document.body.classList.add("mobile-nav-open");
    } else {
      document.body.classList.remove("mobile-nav-open");
    }

    return () => {
      document.body.classList.remove("mobile-nav-open");
    };
  }, [isSidebarOpen]);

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
        aria-expanded={isSidebarOpen}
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
