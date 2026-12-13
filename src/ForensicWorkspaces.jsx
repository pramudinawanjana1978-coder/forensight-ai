import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiFetch } from "./api";
import { HashValue, PageHeading, Status } from "./ui";

async function request(path, options) {
  const response = await apiFetch(path, options);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${response.status})`);
  }
  return response;
}

function useResource(path) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request(path, { signal: controller.signal })
      .then(response => response.json())
      .then(data => setResult({ path, revision, data }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ path, revision, error: error.message });
      });
    return () => controller.abort();
  }, [path, revision]);
  const current = result?.path === path && result.revision === revision ? result : null;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current),
    refresh: () => setRevision(value => value + 1) };
}

const input = "field mt-1";
const button = "button-primary";
const card = "panel panel-pad";
const colors = Array.from({ length: 5 }, (_, index) => `var(--chart-${index + 1})`);
const axis = { fill: "var(--muted)", fontSize: 11 };
const tooltip = { background: "var(--surface)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 6 };
const riskTone = { High: "danger", Medium: "warning", Low: "success" };
const chartTone = { High: "danger", Medium: "warning", Low: "success", verified: "success", failed: "danger", Flagged: "warning" };
const labels = { totalEvents: "Total events", successfulLogins: "Successful logins", failedLogins: "Failed logins",
  unauthorizedAccess: "Access denial", errorEvents: "System errors", otherEvents: "Other events" };
const displayDate = value => new Date(value).toLocaleString();
const jsonOptions = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function ResourceState({ resource }) {
  return resource.error ? <p className="notice" role="alert">{resource.error}</p>
    : resource.loading ? <p className="notice" role="status">Loading…</p> : null;
}

export function EvidenceCharts({ entries, pie = false, total }) {
  const displayedTotal = total ?? entries.reduce((sum, entry) => sum + entry.value, 0);
  if (!entries.some(entry => entry.value > 0)) return pie
    ? <div className="chart-frame empty-donut" role="img" aria-label={`${displayedTotal} total events`}>
      <div className="donut-total" aria-hidden="true"><strong>{displayedTotal.toLocaleString()}</strong><span>Events</span></div>
    </div>
    : <p className="text-neutral-600">No events recorded.</p>;
  return <div>
  <div className="chart-frame" role="img" aria-label={`${pie ? `${displayedTotal} total events. ` : ""}${entries.map(entry => `${entry.name}: ${entry.value}`).join(", ")}`}>
    <ResponsiveContainer width="100%" height="100%">
      {pie ? <PieChart><Pie data={entries} dataKey="value" nameKey="name" innerRadius={42} outerRadius={72}
        stroke="var(--surface)" isAnimationActive={false}>
        {entries.map((entry, index) => <Cell key={entry.name} fill={colors[index % colors.length]} />)}
      </Pie><Tooltip contentStyle={tooltip} itemStyle={{ color: "var(--ink)" }} /></PieChart>
        : <BarChart data={entries} layout="vertical" margin={{ right: 12 }}>
          <CartesianGrid horizontal={false} stroke="var(--line)" />
          <XAxis type="number" allowDecimals={false} tick={axis} />
          <YAxis type="category" dataKey="name" width={105} tick={axis} tickLine={false} />
          <Tooltip contentStyle={tooltip} itemStyle={{ color: "var(--ink)" }} cursor={{ fill: "var(--surface-muted)" }} />
          <Bar dataKey="value" fill={colors[0]} isAnimationActive={false} radius={[0, 3, 3, 0]}>
            {entries.map(entry => <Cell key={entry.name} fill={chartTone[entry.name] ? `var(--${chartTone[entry.name]})` : colors[0]} />)}
          </Bar></BarChart>}
    </ResponsiveContainer>
    {pie && <div className="donut-total" aria-hidden="true"><strong>{displayedTotal.toLocaleString()}</strong><span>Events</span></div>}
  </div>
  {pie && <ul className="chart-legend">{entries.map((entry, index) => <li key={entry.name}>
    <span aria-hidden="true" style={{ background: colors[index % colors.length] }} />{entry.name} <strong>{entry.value}</strong>
  </li>)}</ul>}
  </div>;
}

function EvidencePicker({ caseId, evidenceId, onCase, onEvidence, analysis }) {
  const cases = useResource("/api/cases");
  const evidence = useResource(caseId && `/api/evidence?caseId=${caseId}`);
  return <div className="grid gap-4 sm:grid-cols-2">
    <label>Case<select className={input} value={caseId} onChange={event => onCase(event.target.value)}>
      <option value="">Select a case</option>
      {(cases.data || []).map(item => <option key={item._id} value={item._id}>{item.caseNumber} · {item.title}</option>)}
    </select><ResourceState resource={cases} /></label>
    <label>Evidence<select className={input} value={evidenceId} onChange={event => onEvidence(event.target.value)} disabled={!caseId}>
      <option value="">Select evidence</option>
      {(evidence.data || []).map(item => {
        const uploadOnly = analysis && ![".log", ".txt"].includes(item.type);
        return <option key={item._id} value={item._id} disabled={uploadOnly}>{item.name}{uploadOnly ? " (upload only)" : ""}</option>;
      })}
    </select><ResourceState resource={evidence} /></label>
  </div>;
}

export function AnalysisWorkspace({ readOnly, initiallySelected }) {
  const [caseId, setCase] = useState(initiallySelected?.caseId || "");
  const [evidenceId, setEvidence] = useState(initiallySelected?.evidenceId || "");
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestKey, setRequestKey] = useState("");
  const history = useResource(evidenceId && `/api/evidence/${evidenceId}/analyses?page=${page}`);
  const run = selection?.evidenceId === evidenceId ? selection : history.data?.runs[0];
  function selectEvidence(id) {
    setEvidence(id);
    setPage(1);
    setSelection(null);
    setRequestKey("");
    setMessage("");
  }
  async function analyze() {
    setBusy(true);
    setMessage("");
    const key = requestKey || crypto.randomUUID();
    setRequestKey(key);
    try {
      const response = await request(`/api/evidence/${evidenceId}/analyze`, { method: "POST", headers: { "Idempotency-Key": key } });
      const result = await response.json();
      setSelection(result);
      setRequestKey("");
      setMessage(result.custodyWarning || "");
      setPage(1);
      history.refresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-5">
    <PageHeading title="Log Analysis" description="Analyze UTF-8 LOG and TXT evidence. CSV and JSON support upload and integrity verification." />
    <fieldset className={card} disabled={busy}><EvidencePicker analysis caseId={caseId} evidenceId={evidenceId}
      onCase={id => { setCase(id); selectEvidence(""); }} onEvidence={selectEvidence} /></fieldset>
    {!readOnly && <button className={button} onClick={analyze} disabled={!evidenceId || busy}>{busy ? "Analyzing…" : "Analyze evidence"}</button>}
    {message && <p className="notice" role="alert">{message}</p>}
    {run && <AnalysisResult run={run} />}
    <ResourceState resource={history} />
    {history.data?.runs.length === 0 && <p>No saved analysis runs.</p>}
    {history.data?.runs.length > 0 && <div className={card}>
      <h2 className="panel-title">Analysis history</h2>
      <div className="table-scroll mt-2" tabIndex={0} aria-label="Analysis history table"><table className="data-table">
        <thead><tr><th scope="col">Run date</th><th scope="col">Risk</th><th scope="col">Analyzer</th></tr></thead>
        <tbody>{history.data.runs.map(item => <tr key={item._id}><td><button className="text-link" aria-pressed={run?._id === item._id} onClick={() => setSelection(item)}>
          {displayDate(item.analyzedAt)}
        </button></td><td><Status tone={riskTone[item.riskLevel]}>{item.riskLevel}</Status></td><td>{item.analyzerVersion}</td></tr>)}</tbody>
      </table></div>
      <div className="mt-3 flex gap-4">
        <button className={button} disabled={page <= 1} onClick={() => { setSelection(null); setPage(page - 1); }}>Previous</button>
        <button className={button} disabled={!history.data.hasMore} onClick={() => { setSelection(null); setPage(page + 1); }}>Next</button>
      </div>
    </div>}
    {!evidenceId && <p>Select evidence to view its analysis history.</p>}
  </section>;
}

function AnalysisResult({ run }) {
  const entries = Object.entries(run.statistics).filter(([key]) => key !== "totalEvents")
    .map(([key, value]) => ({ name: labels[key] || key, value }));
  const anomaly = run.anomaly;
  return <div className={card + " space-y-4"}>
    <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">Rule-based findings</h2>
      <Status tone={riskTone[run.riskLevel]}>{run.riskLevel} risk</Status></div>
    <p className="text-neutral-600">Integrity verified for this run · {displayDate(run.analyzedAt)} · {run.analyzerVersion}</p>
    <dl className="panel metric-strip">{Object.entries(run.statistics).map(([key, value]) =>
      <div key={key}><dt>{labels[key] || key}</dt><dd>{value}</dd></div>)}</dl>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><EvidenceCharts entries={entries} pie /><EvidenceCharts entries={entries} /></div>
    <section className="finding-section" aria-label="Security alerts">
    <h3 className="font-semibold">Security alerts</h3>
    {run.alerts.length ? <ul className="divide-y divide-neutral-300">{run.alerts.map(alert => <li className="flex flex-wrap items-center gap-2 py-2" key={alert.type}>
      <Status tone={riskTone[alert.severity]}>{alert.severity}</Status>{alert.message}</li>)}</ul> : <p>No alerts.</p>}
    </section>
    <section className="finding-section" aria-label="Suspicious events">
    <h3 className="font-semibold">Suspicious events</h3>
    {run.suspiciousEventCount > run.suspiciousEvents.length &&
      <p>Showing {run.suspiciousEvents.length} of {run.suspiciousEventCount} line references.</p>}
    {run.suspiciousEvents.length ? <div className="table-scroll max-h-64" tabIndex={0} aria-label="Suspicious events table">
      <table className="data-table"><thead><tr><th scope="col">Line</th><th scope="col">Event</th><th scope="col">Severity</th></tr></thead>
        <tbody>{run.suspiciousEvents.map((event, index) => <tr key={index}><td>{event.lineNumber}</td><td>{event.type}</td>
          <td><Status tone={riskTone[event.severity]}>{event.severity}</Status></td></tr>)}</tbody></table></div> : <p>No suspicious events.</p>}
    </section>
    <section className="finding-section" aria-label="Machine learning findings">
    <h3 className="font-semibold">Machine learning anomaly score</h3>
    {anomaly?.status === "scored" ? <>
      <p><Status tone={anomaly.flagged ? "warning" : "neutral"}>{anomaly.flagged ? "Flagged for review" : "Below threshold"}</Status>
        {" "}<strong>{anomaly.score.toFixed(3)}</strong> · Threshold {anomaly.threshold.toFixed(3)} · {anomaly.version}</p>
      <p className="text-neutral-600">This normalized deviation score does not estimate attack probability or model accuracy. The model was evaluated on synthetic logs.</p>
      <meter className="w-full" min="0" max="1" value={anomaly.score} aria-label="Anomaly score" />
      <ul>{anomaly.contributions.filter(feature => feature.scoreDecrease > 0).slice(0, 3).map(feature =>
        <li key={feature.feature}>{feature.feature} · score decreases by {feature.scoreDecrease.toFixed(3)} at the baseline</li>)}</ul>
    </> : <p>{anomaly?.status === "insufficient_data" ? `At least ${anomaly.minimumEvents} events are required.` : "No score available."}</p>}
    </section>
  </div>;
}

export function ReportsWorkspace({ readOnly }) {
  const [caseId, setCase] = useState("");
  const [evidenceId, setEvidence] = useState("");
  const [runId, setRun] = useState("");
  const [runLabel, setRunLabel] = useState("");
  const [runPage, setRunPage] = useState(1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const reports = useResource(caseId && `/api/cases/${caseId}/reports`);
  const analyses = useResource(evidenceId && `/api/evidence/${evidenceId}/analyses?page=${runPage}`);
  function selectEvidence(id) {
    setEvidence(id);
    setRun("");
    setRunLabel("");
    setRunPage(1);
  }
  async function generate() {
    setBusy(true);
    setMessage("");
    try {
      const result = await (await request(`/api/cases/${caseId}/reports`, jsonOptions("POST", { evidenceId, runId }))).json();
      setMessage(result.custodyWarning || "Report generated.");
      reports.refresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function download(id) {
    try {
      const response = await request(`/api/cases/${caseId}/reports/${id}`);
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `ForenSight-${id}.pdf`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setMessage(error.message);
    }
  }
  return <section className="space-y-5">
    <PageHeading title="Forensic Reports" description="Generate a PDF for an evidence item or download an existing report." />
    <fieldset className={card} disabled={busy}><EvidencePicker caseId={caseId} evidenceId={evidenceId}
      onCase={id => { setCase(id); selectEvidence(""); }} onEvidence={selectEvidence} /></fieldset>
    {!readOnly && <>
      <div className="panel panel-pad report-options">
      <label className="block">Saved analysis (optional)<select className={input} value={runId} onChange={event => {
        setRun(event.target.value);
        setRunLabel(event.target.selectedOptions[0]?.textContent || "");
      }} disabled={busy || !evidenceId || analyses.loading}>
        <option value="">Do not include an analysis</option>
        {runId && !analyses.data?.runs.some(run => run._id === runId) && <option value={runId}>{runLabel}</option>}
        {(analyses.data?.runs || []).map(run => <option key={run._id} value={run._id}>{displayDate(run.analyzedAt)} · {run.riskLevel}</option>)}
      </select></label>
      <ResourceState resource={analyses} />
      {analyses.data?.runs.length === 0 && <p className="text-neutral-600">No saved runs for this evidence.</p>}
      {(runPage > 1 || analyses.data?.hasMore) && <div className="flex flex-wrap gap-2">
        <button type="button" className="button-secondary" disabled={busy || analyses.loading || runPage === 1} onClick={() => setRunPage(page => page - 1)}>Newer runs</button>
        <button type="button" className="button-secondary" disabled={busy || analyses.loading || !analyses.data?.hasMore} onClick={() => setRunPage(page => page + 1)}>Older runs</button>
      </div>}
      <button className={button} disabled={!evidenceId || busy} onClick={generate}>{busy ? "Generating…" : "Generate PDF"}</button>
      </div>
    </>}
    {message && <p className="notice" role="status">{message}</p>}
    <ResourceState resource={reports} />
    {reports.data?.length === 0 && <p>No reports for this case.</p>}
    {Boolean(reports.data?.length) && <div className="panel">
      <h2 className="panel-title panel-pad">Report history</h2>
      <div className="table-scroll" tabIndex={0} aria-label="Report history table"><table className="data-table">
        <thead><tr><th scope="col">Report</th><th scope="col">SHA-256 digest</th><th scope="col">Download</th></tr></thead>
        <tbody>{reports.data.map(report => <tr key={report._id}>
          <td><time dateTime={report.createdAt}>{displayDate(report.createdAt)}</time><p className="break-all text-xs text-neutral-600">{report._id}</p></td>
          <td><HashValue value={report.digest} /></td><td><button className="button-secondary whitespace-nowrap" onClick={() => download(report._id)}>Download PDF</button></td>
        </tr>)}</tbody>
      </table></div>
    </div>}
  </section>;
}

export function UserWorkspace() {
  const users = useResource("/api/users");
  const cases = useResource("/api/cases");
  const [caseId, setCase] = useState("");
  const [message, setMessage] = useState("");
  async function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await request("/api/users", jsonOptions("POST", Object.fromEntries(new FormData(form))));
      form.reset();
      users.refresh();
      setMessage("Account created.");
    } catch (error) { setMessage(error.message); }
  }
  async function assign(event) {
    event.preventDefault();
    try {
      const members = new FormData(event.currentTarget).getAll("members");
      await request(`/api/cases/${caseId}/members`, jsonOptions("PATCH", { members }));
      cases.refresh();
      setMessage("Case membership updated.");
    } catch (error) { setMessage(error.message); }
  }
  return <section className="space-y-5">
    <PageHeading title="User Management" description="Create accounts and control access to individual investigations." />
    <div className="panel">
      <h2 className="panel-title panel-pad">Accounts</h2>
      <ResourceState resource={users} />
      {users.data && <div className="table-scroll" tabIndex={0} aria-label="User accounts table">
        <table className="data-table"><thead><tr><th scope="col">Email</th><th scope="col">Role</th></tr></thead>
          <tbody>{users.data.map(user => <tr key={user.id}><td>{user.email}</td><td><Status
            tone={user.role === "Administrator" ? "info" : "neutral"}>{user.role}</Status></td></tr>)}</tbody></table>
      </div>}
      {users.data?.length === 0 && <p className="panel-pad text-neutral-600">Create an account to give someone access to investigations.</p>}
    </div>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
    <form onSubmit={create} className={card + " grid content-start gap-3"}>
      <h2 className="panel-title">Create account</h2>
      <label>Email<input name="email" type="email" className={input} required /></label>
      <label>Temporary password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} className={input} required /></label>
      <label>Role<select name="role" className={input}><option>Viewer</option><option>Investigator</option><option>Administrator</option></select></label>
      <button className={button + " justify-self-start"}>Create account</button>
    </form>
    <form onSubmit={assign} className={card + " grid content-start gap-3"}>
      <h2 className="panel-title">Assign case membership</h2>
      <label>Case<select className={input} value={caseId} onChange={event => setCase(event.target.value)}>
        <option value="">Select a case</option>
        {(cases.data || []).map(item => <option value={item._id} key={item._id}>{item.caseNumber} · {item.title}</option>)}
      </select></label>
      <ResourceState resource={cases} /><ResourceState resource={users} />
      {cases.data?.length === 0 && <p className="text-neutral-600">Create an investigation case before assigning members.</p>}
      {Boolean(cases.data?.length) && !caseId && <p className="text-neutral-600">Select a case to review and update its members.</p>}
      {caseId && cases.data && users.data && <fieldset className="membership-list" key={caseId + JSON.stringify(cases.data.find(item => item._id === caseId)?.members)}>
        <legend>Case members</legend>
        {users.data.map(user => <label className="membership-row" key={user.id}>
          <input type="checkbox" name="members" value={user.id}
            defaultChecked={cases.data.find(item => item._id === caseId)?.members?.includes(user.id)} />
          <span>{user.email}</span><Status>{user.role}</Status>
        </label>)}
      </fieldset>}
      <button className={button + " justify-self-start"} disabled={!caseId || !cases.data || !users.data}>Save members</button>
    </form>
    </div>
    {message && <p className="notice" role="status">{message}</p>}
  </section>;
}
