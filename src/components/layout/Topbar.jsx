function Topbar() {
  return (
    <header className="topbar">
      <div>
        <p className="topbar__eyebrow">Internal Operations</p>
        <h1 className="topbar__title">Attendance & Service Reporting</h1>
      </div>

      <div className="topbar__user">
        <span className="topbar__status"></span>
        <span>Staff</span>
      </div>
    </header>
  );
}

export default Topbar;