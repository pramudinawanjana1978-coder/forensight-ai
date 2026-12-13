import { useEffect, useRef, useState } from "react";
import { FileBarChart, FileSearch, FolderSearch, LayoutDashboard, Menu, PanelLeftClose, PanelLeftOpen, ScrollText, ShieldAlert, Users } from "lucide-react";
import { apiFetch } from "./api";
import InvestigationCases from "./InvestigationCases";
import EvidenceManager from "./EvidenceManager";
import { AnalysisWorkspace, EvidenceCharts, ReportsWorkspace, UserWorkspace } from "./ForensicWorkspaces";
import { Brand, PageHeading, ThemeToggle } from "./ui";

const menu = [
  ["Dashboard", LayoutDashboard], ["Investigation Cases", FolderSearch], ["Evidence Manager", FileSearch],
  ["Log Analysis", ScrollText], ["Reports", FileBarChart], ["User Management", Users],
];
const eventLabels = { successfulLogins: "Successful logins", failedLogins: "Failed logins",
  unauthorizedAccess: "Access denied", errorEvents: "System errors", otherEvents: "Other" };

function chartEntries(values) {
  return Object.entries(values).map(([name, value]) => ({ name: eventLabels[name] || name, value }));
}

function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/api/dashboard/stats", { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Failed to load dashboard statistics.");
      return response.json();
    }).then(setStats).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, []);
  const cards = stats && [
    ["Cases", stats.totalCases, FolderSearch], ["Open", stats.caseStatus.Open || 0],
    ["In progress", stats.caseStatus["In Progress"] || 0], ["Closed", stats.caseStatus.Closed || 0],
    ["Evidence files", stats.totalEvidence, FileSearch], ["Analyzed evidence", stats.analyzedEvidence],
    ["Reports", stats.reports, FileBarChart], ["ML anomalies", stats.anomalies.flagged, ShieldAlert],
  ];
  return <section className="space-y-6">
    <PageHeading title="Investigation Overview" />
    {error && <p className="notice" role="alert">{error}</p>}
    {!stats && !error && <p className="notice" role="status">Loading investigation statistics…</p>}
    {stats && <>
      <dl className="panel metric-strip">
        {cards.map(([title, value, Icon]) => <div key={title}>
          <dt className="metric-label">{title}{Icon && <Icon size={15} aria-hidden="true" />}</dt><dd>{value}</dd>
        </div>)}
      </dl>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {[
          ["Latest analysis events", chartEntries(Object.fromEntries(Object.entries(stats.events).filter(([name]) => name !== "totalEvents"))), true],
          ["Latest evidence risk", chartEntries(stats.risk), false],
          ["Integrity checks", chartEntries(stats.verification), false],
          ["Machine learning results", chartEntries({ Scored: stats.anomalies.scored, Flagged: stats.anomalies.flagged }), false],
        ].map(([title, entries, pie]) => <div key={title} className="panel panel-pad">
          <h2 className="panel-title mb-2">{title}</h2><EvidenceCharts entries={entries} pie={pie} total={pie ? stats.events.totalEvents ?? 0 : undefined} />
        </div>)}
      </div>
      <section className="panel">
        <h2 className="panel-title panel-pad">Recent custody activity</h2>
        {stats.recent.length ? <div className="table-scroll" tabIndex={0} aria-label="Recent custody activity table">
          <table className="data-table"><thead><tr><th scope="col">Action</th><th scope="col">Recorded at</th></tr></thead>
          <tbody>{stats.recent.map(event => <tr key={event._id}>
            <td className="capitalize">{event.action.toLowerCase().replaceAll("_", " ")}</td>
            <td><time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleString()}</time></td>
          </tr>)}</tbody></table></div> : <p className="panel-pad text-neutral-600">No custody activity has been recorded.</p>}
      </section>
    </>}
  </section>;
}

export default function App({ user, signOut, sessionMessage }) {
  const [page, setPage] = useState("Dashboard");
  const [analysisSelection, setAnalysisSelection] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef(null);
  const navigation = useRef(null);
  const workspace = useRef(null);
  const readOnly = user.role === "Viewer";
  function navigate(name) {
    setAnalysisSelection(null);
    setPage(name);
    setMobileOpen(false);
    workspace.current?.focus();
  }
  useEffect(() => {
    if (mobileOpen) navigation.current?.querySelector("button[aria-current='page']")?.focus();
  }, [mobileOpen]);
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return <div className="app-shell" data-collapsed={collapsed}>
    <a className="skip-link" href="#workspace-content">Skip to workspace</a>
    <aside className="sidebar" id="workspace-navigation" data-mobile-open={mobileOpen} onKeyDown={event => {
      if (event.key === "Escape" && mobileOpen) {
        setMobileOpen(false);
        menuButton.current?.focus();
      }
    }}>
      <div className="sidebar-head">
        <Brand />
        <button type="button" className="icon-button desktop-toggle" title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} aria-controls="workspace-links"
          onClick={() => setCollapsed(value => !value)}><CollapseIcon size={17} /></button>
      </div>
      <nav ref={navigation} id="workspace-links" aria-label="Investigation modules" className="sidebar-nav">
        {menu.filter(([name]) => name !== "User Management" || user.role === "Administrator").map(([name, Icon]) => (
          <button key={name} onClick={() => navigate(name)} aria-current={page === name ? "page" : undefined}
            aria-label={name} title={collapsed ? name : undefined} className="sidebar-link">
            <Icon size={17} aria-hidden="true" /><span className={collapsed ? "nav-label-collapsed" : undefined}>{name}</span>
          </button>
        ))}
      </nav>
    </aside>
    <div className="app-body min-w-0">
    <header className="app-topbar">
      <div className="topbar-controls">
        <button ref={menuButton} type="button" className="icon-button mobile-menu" aria-label="Toggle navigation" aria-expanded={mobileOpen}
          aria-controls="workspace-navigation" onClick={() => setMobileOpen(value => !value)}><Menu size={18} /></button>
        <span className="font-semibold">{page}</span>
      </div>
      <div className="topbar-controls">
        <span className="topbar-identity">{user.email}<small>{user.role}</small></span>
        <ThemeToggle />
        <button className="button-secondary" onClick={signOut}>Sign out</button>
      </div>
    </header>
    <main ref={workspace} className="app-main" id="workspace-content" tabIndex={-1}>
      {sessionMessage && <p className="notice mb-3" role="alert">{sessionMessage}</p>}
      {page === "Dashboard" && <Dashboard />}
      {page === "Investigation Cases" && <InvestigationCases readOnly={readOnly} />}
      {page === "Evidence Manager" && <EvidenceManager readOnly={readOnly} onAnalyze={(caseId, evidenceId) => {
        setAnalysisSelection({ caseId, evidenceId });
        setPage("Log Analysis");
      }} />}
      {page === "Log Analysis" && <AnalysisWorkspace readOnly={readOnly} initiallySelected={analysisSelection} />}
      {page === "Reports" && <ReportsWorkspace readOnly={readOnly} />}
      {page === "User Management" && user.role === "Administrator" && <UserWorkspace />}
    </main>
    </div>
  </div>;
}
