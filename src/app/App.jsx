import { Navigate, Route, Routes } from "react-router-dom";
import AppLayout from "../components/layout/AppLayout";
import ProtectedRoute from "./ProtectedRoute";

import LoginPage from "../features/auth/LoginPage";
import DashboardPage from "../features/dashboard/DashboardPage";
import ParticipantsPage from "../features/participants/ParticipantsPage";
import ClockPage from "../features/clock/ClockPage";
import SchedulesPage from "../features/schedules/SchedulesPage";
import ScheduleBuilderPage from "../features/schedules/ScheduleBuilderPage";
import ScheduleDetailPage from "../features/schedules/ScheduleDetailPage";
import AttendancePage from "../features/attendance/AttendancePage";
import ReportsPage from "../features/reports/ReportsPage";
import SettingsPage from "../features/settings/SettingsPage";

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />

          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="participants" element={<ParticipantsPage />} />
          <Route path="clock" element={<ClockPage />} />

          <Route path="schedules">
            <Route index element={<SchedulesPage />} />
            <Route path="new" element={<ScheduleBuilderPage />} />
            <Route path=":scheduleId/edit" element={<ScheduleBuilderPage />} />
            <Route path=":scheduleId" element={<ScheduleDetailPage />} />
          </Route>

          <Route path="attendance" element={<AttendancePage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default App;