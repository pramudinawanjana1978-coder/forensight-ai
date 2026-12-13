import { apiFetch } from "./api";
import { HashValue, PageHeading, Status } from "./ui";

import { useEffect, useState, useRef } from "react";
import {
  Upload,
  FileText,
  FileJson,
  Table2,
  ShieldCheck,
  XCircle,
  RefreshCw,
  History,
  Link,
  Fingerprint,
  ShieldAlert,
  User,
} from "lucide-react";



// Chain of Custody action labels
const custodyActions = {
  EVIDENCE_UPLOADED: {
    label: "Evidence Uploaded",
    icon: Upload,
    color: "text-blue-600",
    background: "bg-blue-100",
  },
  HASH_GENERATED: {
    label: "SHA-256 Hash Generated",
    icon: Fingerprint,
    color: "text-purple-600",
    background: "bg-purple-100",
  },
  INTEGRITY_VERIFIED: {
    label: "Integrity Verified",
    icon: ShieldCheck,
    color: "text-green-600",
    background: "bg-green-100",
  },
  INTEGRITY_FAILED: {
    label: "Integrity Check Failed",
    icon: ShieldAlert,
    color: "text-red-600",
    background: "bg-red-100",
  },
  EVIDENCE_MISSING: {
    label: "Evidence Missing",
    icon: XCircle,
    color: "text-red-600",
    background: "bg-red-100",
  },
  ANALYSIS_COMPLETED: { label: "Analysis completed", icon: FileText, color: "text-blue-700", background: "bg-blue-100" },
  ANOMALY_DETECTED: { label: "ML anomaly flagged", icon: ShieldAlert, color: "text-amber-700", background: "bg-amber-100" },
  REPORT_GENERATED: { label: "Report generated", icon: FileText, color: "text-gray-700", background: "bg-gray-100" },
  CUSTODY_HANDOFF: { label: "Custody handoff", icon: User, color: "text-purple-700", background: "bg-purple-100" },
};

function Handoff({ evidenceId, refresh }) {
  const [recipients, setRecipients] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/api/evidence/${evidenceId}/custody`;

  async function load() {
    setBusy(true);
    setMessage("");
    try {
      const response = await apiFetch(base + "/recipients");
      if (!response.ok) throw new Error("Unable to load custody recipients");
      setRecipients(await response.json());
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage("");
    try {
      const response = await apiFetch(base + "/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (!response.ok) throw new Error("Unable to record handoff");
      setRecipients(null);
      setMessage("Custody handoff recorded.");
      await refresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="mt-4 space-y-2">
    {!recipients && <button className="underline" onClick={load} disabled={busy}>Record custody handoff</button>}
    {recipients?.length === 0 && <p>No other authorized recipients.</p>}
    {Boolean(recipients?.length) && <form className="grid gap-2" onSubmit={submit}>
      <label>Recipient<select className="field" name="recipientId" required>
        <option value="">Select a recipient</option>
        {recipients.map(user => <option key={user._id} value={user._id}>{user.email} · {user.role}</option>)}
      </select></label>
      <label>Reason<input className="field" maxLength={500} name="reason" required /></label>
      <button className="button-primary justify-self-start" disabled={busy}>Record handoff</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>;
}

export default function EvidenceManager({ readOnly, onAnalyze }) {
  const [cases, setCases] = useState([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [evidence, setEvidence] = useState([]);
  const [message, setMessage] = useState("");
  const [caseError, setCaseError] = useState("");
  const [casesReady, setCasesReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadedCase, setLoadedCase] = useState("");
  const [recordedChecks, setRecordedChecks] = useState({});

  // Verification states
  const [verifyingId, setVerifyingId] = useState("");
  const [verificationResults, setVerificationResults] =
    useState({});

  // Verification History states
  const [historyResults, setHistoryResults] = useState({});
  const [historyLoading, setHistoryLoading] = useState({});
  const [historyErrors, setHistoryErrors] = useState({});
  const [expandedHistory, setExpandedHistory] = useState({});

  // Chain of Custody states
  const [custodyResults, setCustodyResults] = useState({});
  const [custodyLoading, setCustodyLoading] = useState({});
  const [custodyErrors, setCustodyErrors] = useState({});
  const [expandedCustody, setExpandedCustody] = useState({});

  const selectedCaseRef = useRef("");

  // Load investigation cases
  useEffect(() => {
    const controller = new AbortController();
    async function loadCases() {
      try {
        const response = await apiFetch(`/api/cases`, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("Failed to load cases");
        }

        setCases(await response.json());
      } catch (error) {
        if (!controller.signal.aborted) setCaseError(error.message);
      } finally {
        if (!controller.signal.aborted) setCasesReady(true);
      }
    }

    loadCases();
    return () => controller.abort();
  }, []);

  // Load evidence for selected case
  useEffect(() => {
    setEvidence([]);
    setRecordedChecks({});
    setVerificationResults({});
    setHistoryResults({});
    setHistoryLoading({});
    setHistoryErrors({});
    setExpandedHistory({});
    setCustodyResults({});
    setCustodyLoading({});
    setCustodyErrors({});
    setExpandedCustody({});

    if (!selectedCase) return;

    let cancelled = false;
    const controller = new AbortController();

    async function loadRecordedChecks(records) {
      const queue = records[Symbol.iterator]();
      async function worker() {
        for (const item of queue) {
          if (controller.signal.aborted) return;
          try {
            const response = await apiFetch(`/api/evidence/${item._id}/history`, { signal: controller.signal });
            if (!response.ok) throw new Error("Verification history unavailable");
            const [record] = await response.json();
            if (!cancelled) setRecordedChecks(previous => ({ ...previous, [item._id]: { record } }));
          } catch {
            if (!cancelled) setRecordedChecks(previous => ({ ...previous, [item._id]: { unavailable: true } }));
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, records.length) }, worker));
    }

    async function loadEvidence() {
      try {
        const response = await apiFetch(
          `/api/evidence?caseId=${selectedCase}`
        );

        if (!response.ok) {
          throw new Error("Failed to load evidence");
        }

        const data = await response.json();

        if (!cancelled) {
          setEvidence(data);
          void loadRecordedChecks(data);
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(error.message);
        }
      } finally {
        if (!cancelled) setLoadedCase(selectedCase);
      }
    }

    loadEvidence();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedCase]);

  // Upload evidence
  async function uploadEvidence(event) {
    const input = event.target;
    const file = input.files?.[0];

    if (!file || !selectedCase) {
      setMessage("Please select a case and file.");
      return;
    }

    const allowed = [".log", ".txt", ".csv", ".json"];

    const extension = file.name
      .slice(file.name.lastIndexOf("."))
      .toLowerCase();

    if (!allowed.includes(extension)) {
      setMessage("Unsupported file type.");
      input.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Maximum file size is 10 MB.");
      input.value = "";
      return;
    }

    const caseId = selectedCase;

    setLoading(true);
    setMessage("");

    try {
      const formData = new FormData();

      formData.append("caseId", caseId);
      formData.append("file", file);

      const response = await apiFetch(`/api/evidence`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Upload failed");
      }

      if (selectedCaseRef.current === caseId) {
        setEvidence((previous) => [data, ...previous]);
        setRecordedChecks(previous => ({ ...previous, [data._id]: {} }));

        setMessage(
          data.custodyWarning ||
            "Evidence uploaded successfully."
        );
      }
    } catch (error) {
      if (selectedCaseRef.current === caseId) {
        setMessage(error.message);
      }
    } finally {
      setLoading(false);
      input.value = "";
    }
  }

  // Verify evidence integrity
  async function verifyEvidence(id) {
    setVerifyingId(id);
    setMessage("");

    setVerificationResults((previous) => ({
      ...previous,
      [id]: null,
    }));

    try {
      const response = await apiFetch(
        `/api/evidence/${id}/verify`, { method: "POST" }
      );

      const data = await response.json();

      if (!response.ok) {
        setVerificationResults((previous) => ({
          ...previous,
          [id]: {
            status: data.status || "error",
            message: data.message || "Verification failed",
          },
        }));

        setMessage(data.message || "Verification failed");
      } else {
        setVerificationResults((previous) => ({
          ...previous,
          [id]: data,
        }));

        setMessage(data.message);
      }
    } catch (error) {
      setVerificationResults((previous) => ({
        ...previous,
        [id]: {
          status: "error",
          message: error.message,
        },
      }));

      setMessage(error.message);
    } finally {
      // Refresh history panels after verification
      await Promise.all([
        loadVerificationHistory(id),

        expandedCustody[id]
          ? loadCustodyHistory(id)
          : Promise.resolve(),
      ]);

      setVerifyingId("");
    }
  }

  // Load verification history
  async function loadVerificationHistory(id) {
    setHistoryLoading((previous) => ({
      ...previous,
      [id]: true,
    }));

    setHistoryErrors((previous) => ({
      ...previous,
      [id]: "",
    }));

    try {
      const response = await apiFetch(
        `/api/evidence/${id}/history`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Failed to load history"
        );
      }

      setHistoryResults((previous) => ({
        ...previous,
        [id]: data,
      }));
    } catch (error) {
      setHistoryErrors((previous) => ({
        ...previous,
        [id]: error.message,
      }));
    } finally {
      setHistoryLoading((previous) => ({
        ...previous,
        [id]: false,
      }));
    }
  }

  // Show or hide verification history
  async function toggleHistory(id) {
    const isOpen = expandedHistory[id];

    setExpandedHistory((previous) => ({
      ...previous,
      [id]: !isOpen,
    }));

    if (!isOpen) {
      await loadVerificationHistory(id);
    }
  }

  // Load Chain of Custody history
  async function loadCustodyHistory(id) {
    setCustodyLoading((previous) => ({
      ...previous,
      [id]: true,
    }));

    setCustodyErrors((previous) => ({
      ...previous,
      [id]: "",
    }));

    try {
      const response = await apiFetch(
        `/api/evidence/${id}/custody`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Failed to load custody history"
        );
      }

      setCustodyResults((previous) => ({
        ...previous,
        [id]: data,
      }));
    } catch (error) {
      setCustodyErrors((previous) => ({
        ...previous,
        [id]: error.message,
      }));
    } finally {
      setCustodyLoading((previous) => ({
        ...previous,
        [id]: false,
      }));
    }
  }

  // Show or hide Chain of Custody
  async function toggleCustody(id) {
    const isOpen = expandedCustody[id];

    setExpandedCustody((previous) => ({
      ...previous,
      [id]: !isOpen,
    }));

    if (!isOpen) {
      await loadCustodyHistory(id);
    }
  }

  const checking = Boolean(selectedCase && loadedCase !== selectedCase);
  return <section>
    <PageHeading title="Evidence Manager" description="Inspect case files, SHA-256 integrity checks, and custody activity." />
    <div className="panel panel-pad evidence-toolbar">
      <label htmlFor="evidence-case">Investigation case
        <select id="evidence-case" className="field mt-1" value={selectedCase} disabled={!casesReady || loading || Boolean(verifyingId)}
          onChange={event => {
            selectedCaseRef.current = event.target.value;
            setSelectedCase(event.target.value);
            setLoadedCase("");
            setMessage("");
          }}>
          <option value="">{casesReady ? "Choose a case" : "Loading cases…"}</option>
          {cases.map(item => <option key={item._id} value={item._id}>{item.caseNumber} · {item.title}</option>)}
        </select>
      </label>
      {!readOnly && <label className="upload-field" htmlFor="evidence-upload">Upload evidence
        <input id="evidence-upload" className="field mt-1" type="file" accept=".log,.txt,.csv,.json"
          onChange={uploadEvidence} disabled={!selectedCase || loading || checking} aria-describedby="upload-constraints" />
        <small id="upload-constraints" className="text-neutral-600">LOG, TXT, CSV, JSON · Maximum 10 MiB</small>
      </label>}
    </div>
    {caseError && <p className="notice mt-3" role="alert">{caseError}</p>}
    {loading && <p className="notice mt-3" role="status">Uploading evidence…</p>}
    {message && <p className="notice mt-3" role="status">{message}</p>}
    <section className="panel mt-4" aria-labelledby="evidence-records">
      <div className="evidence-section-head"><h2 id="evidence-records" className="panel-title">Evidence records</h2>
        <span className="text-neutral-600">{checking ? "Loading…" : `${evidence.length} files`}</span></div>
      {!evidence.length && <p className="panel-pad text-neutral-600" role="status">
        {checking ? "Loading evidence…" : selectedCase ? "No evidence records for this case." : "Select a case to view its evidence."}
      </p>}
      {evidence.map(item => {
        const result = verificationResults[item._id];
        const history = historyResults[item._id] || [];
        const custody = custodyResults[item._id] || [];
        const recorded = recordedChecks[item._id];
        const latest = history[0] || recorded?.record;
        const FileIcon = item.type === ".json" ? FileJson : item.type === ".csv" ? Table2 : FileText;
        return <article key={item._id} className="evidence-record">
          <div className="evidence-row">
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 font-semibold"><FileIcon size={17} className="shrink-0 text-neutral-600" aria-hidden="true" />
                <span className="break-all">{item.name}</span></h3>
              <p className="mt-1 text-xs text-neutral-600">{item.type?.slice(1).toUpperCase()} · {item.size.toLocaleString()} bytes ·{" "}
                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></p>
            </div>
            <div className="recorded-check">
              <span className="text-xs text-neutral-600">Last recorded check</span>
              <Status tone={latest ? latest.status === "verified" ? "success" : "danger" : "neutral"}>
                {latest ? integrityLabel(latest.status) : recorded?.unavailable ? "Unavailable" : recorded ? "No checks recorded" : "Loading history…"}
              </Status>
              {latest && <time className="text-xs text-neutral-600" dateTime={latest.verifiedAt}>{new Date(latest.verifiedAt).toLocaleString()}</time>}
            </div>
          </div>
          <p className="mb-1 mt-3 text-xs font-semibold text-neutral-600">Original SHA-256</p>
          <HashValue value={item.hash} />
          <div className="evidence-actions">
            {!readOnly && <button className="button-primary" onClick={() => verifyEvidence(item._id)} disabled={Boolean(verifyingId)}>
              <ShieldCheck size={16} aria-hidden="true" />{verifyingId === item._id ? "Verifying…" : "Verify Integrity"}
            </button>}
            {[".log", ".txt"].includes(item.type) && <button className="button-secondary" onClick={() => onAnalyze(selectedCase, item._id)}>
              {readOnly ? "View analysis" : "Analyze evidence"}
            </button>}
            <button className="button-secondary" aria-expanded={Boolean(expandedHistory[item._id])} onClick={() => toggleHistory(item._id)}>
              <History size={16} aria-hidden="true" />Verification History
            </button>
            <button className="button-secondary" aria-expanded={Boolean(expandedCustody[item._id])} onClick={() => toggleCustody(item._id)}>
              <Link size={16} aria-hidden="true" />Chain of Custody History
            </button>
          </div>
          {result && <div className="notice mt-3" role={result.status === "verified" ? "status" : "alert"}>
            <strong>Fresh check · {integrityLabel(result.status)}</strong> <span>{result.message}</span>
            {result.currentHash && <div className="mt-2"><p className="mb-1 text-xs font-semibold">Current SHA-256</p><HashValue value={result.currentHash} /></div>}
          </div>}
          {expandedHistory[item._id] && <section className="evidence-detail">
            <h4 className="panel-title mb-2">Previous Verification Checks</h4>
            {historyLoading[item._id] ? <p className="notice" role="status">Loading history…</p>
              : historyErrors[item._id] ? <p className="notice" role="alert">{historyErrors[item._id]}</p>
              : !history.length ? <p className="text-neutral-600">No verification history found.</p>
              : <div className="table-scroll" tabIndex={0} aria-label="Verification history table">
                <table className="data-table verification-table"><thead><tr><th scope="col">Verified at</th><th scope="col">Outcome</th><th scope="col">Digests</th></tr></thead>
                  <tbody>{history.map(record => <tr key={record._id}>
                    <td><time dateTime={record.verifiedAt}>{new Date(record.verifiedAt).toLocaleString()}</time></td>
                    <td><Status tone={record.status === "verified" ? "success" : "danger"}>{integrityLabel(record.status)}</Status>
                      {record.message && <p className="mt-1 text-xs text-neutral-600">{record.message}</p>}</td>
                    <td><details><summary className="text-link">Show original and current SHA-256</summary>
                      <p className="mt-2 text-xs">Original</p><HashValue value={record.originalHash} />
                      <p className="mt-2 text-xs">Current</p><HashValue value={record.currentHash} /></details></td>
                  </tr>)}</tbody>
                </table>
              </div>}
          </section>}
          {expandedCustody[item._id] && <section className="evidence-detail">
            <div className="evidence-row mb-3"><div><h4 className="panel-title">Evidence Activity Timeline</h4>
              <p className="text-xs text-neutral-600">{custody.length} recorded activities · Oldest first</p></div>
              <button className="button-secondary" onClick={() => loadCustodyHistory(item._id)} disabled={custodyLoading[item._id]}>
                <RefreshCw size={15} aria-hidden="true" />Refresh
              </button></div>
            {custodyLoading[item._id] ? <p className="notice" role="status">Loading custody history…</p>
              : custodyErrors[item._id] ? <p className="notice" role="alert">{custodyErrors[item._id]}</p>
              : !custody.length ? <p className="text-neutral-600">No custody records found for this evidence.</p>
              : <ol className="custody-timeline">{custody.map(record => {
                const action = custodyActions[record.action] || { label: record.action, icon: History, color: "text-neutral-600", background: "bg-gray-100" };
                const Icon = action.icon;
                return <li key={record._id}>
                  <span className={`custody-icon ${action.color} ${action.background}`}><Icon size={15} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <div className="evidence-row"><h5 className="font-semibold">{action.label}</h5>
                      <time className="text-xs text-neutral-600" dateTime={record.timestamp}>{new Date(record.timestamp).toLocaleString()}</time></div>
                    <p className="break-words">{record.details}</p>
                    <p className="break-all text-xs text-neutral-600">Actor: {record.performedBy || "Unknown"}</p>
                    {record.hash && <details className="mt-2"><summary className="text-link">Recorded SHA-256</summary><HashValue value={record.hash} /></details>}
                  </div>
                </li>;
              })}</ol>}
            {!readOnly && <Handoff evidenceId={item._id} refresh={() => loadCustodyHistory(item._id)} />}
          </section>}
        </article>;
      })}
    </section>
  </section>;
}

function integrityLabel(status) {
  if (status === "verified") return "Integrity Verified";
  if (status === "failed") return "Integrity Check Failed";
  if (status === "missing") return "Evidence File Missing";
  return "Verification Error";
}
