import { apiFetch } from "./api";

import { useEffect, useRef, useState } from "react";
import { Archive, Plus, Search } from "lucide-react";
import { PageHeading, Status } from "./ui";

const API_URL = "/api/cases";

export default function InvestigationCases({ readOnly }) {
  const [cases, setCases] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showForm, setShowForm] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current) return;
    if (showForm && !dialog.current.open) dialog.current.showModal();
    if (!showForm && dialog.current.open) dialog.current.close();
  }, [showForm]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [form, setForm] = useState({
    title: "",
    description: "",
  });

  useEffect(() => {
    async function loadCases() {
      try {
        setLoading(true);
        setError("");

        const response = await apiFetch(API_URL);

        if (!response.ok) {
          throw new Error("Failed to load cases");
        }

        const data = await response.json();
        setCases(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    loadCases();
  }, []);

  async function createCase(e) {
    e.preventDefault();

    if (!form.title.trim() || saving) return;

    try {
      setSaving(true);
      setError("");
      setNotice("");

      const response = await apiFetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to create case");
      }

      setCases((previous) => [data, ...previous]);

      setForm({
        title: "",
        description: "",
      });

      setShowForm(false);
      setNotice(`Case ${data.caseNumber} created.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(id, status) {
    setError("");
    setNotice("");

    try {
      const response = await apiFetch(`${API_URL}/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to update status");
      }

      setCases((previous) =>
        previous.map((item) =>
          item._id === id ? data : item
        )
      );
      setNotice(`Case ${data.caseNumber} updated.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function archiveCase(id) {
    if (!window.confirm("Archive this investigation case?")) {
      return;
    }

    setError("");
    setNotice("");

    try {
      const response = await apiFetch(`${API_URL}/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("Failed to archive case");
      }

      setCases((previous) =>
        previous.filter((item) => item._id !== id)
      );
      setNotice("Case archived.");
    } catch (err) {
      setError(err.message);
    }
  }

  const filteredCases = cases.filter((item) =>
    (!statusFilter || item.status === statusFilter) && `${item.caseNumber} ${item.title} ${item.description}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return <section>
    <PageHeading title="Investigation Cases" description="Search cases, update their status, and archive completed work."
      action={!readOnly && <button type="button" className="button-primary" aria-expanded={showForm}
        onClick={() => setShowForm(value => !value)}><Plus size={16} />New Case</button>} />
    {error && <p className="notice mb-3" role="alert">{error}</p>}
    {notice && <p className="notice mb-3" data-tone="success" role="status">{notice}</p>}
    {!readOnly && <dialog ref={dialog} className="case-dialog panel panel-pad" aria-labelledby="new-case-heading"
      onClose={() => setShowForm(false)}>
    <form className="grid gap-3" onSubmit={createCase}>
      <h2 id="new-case-heading" className="text-lg font-semibold">New investigation case</h2>
      {error && showForm && <p className="notice" role="alert">{error}</p>}
      <label>Title<input className="field mt-1" required value={form.title}
        placeholder="Enter investigation title" onChange={event => setForm({ ...form, title: event.target.value })} /></label>
      <label>Description<textarea className="field mt-1" rows={3} value={form.description}
        onChange={event => setForm({ ...form, description: event.target.value })} /></label>
      <div className="flex flex-wrap gap-2">
        <button className="button-primary" disabled={saving}>{saving ? "Saving…" : "Create Case"}</button>
        <button type="button" className="button-secondary" onClick={() => setShowForm(false)}>Cancel</button>
      </div>
    </form></dialog>}
    <div className="panel">
      <div className="case-toolbar panel-pad">
        <label className="case-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search investigations</span>
          <input className="field" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search investigations…" /></label>
        <label className="flex items-center gap-2"><span>Status</span><select className="field" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="">All statuses</option><option>Open</option><option>In Progress</option><option>Closed</option>
        </select></label>
        {!loading && <span className="text-neutral-600" aria-live="polite">{filteredCases.length} of {cases.length} cases</span>}
      </div>
      <div className="table-scroll" tabIndex={0} aria-label="Investigation cases table">
        <table className="data-table case-table">
          <thead><tr><th scope="col">Case ID</th><th scope="col">Investigation</th><th scope="col">Created</th><th scope="col">Status</th>{!readOnly && <th scope="col">Actions</th>}</tr></thead>
          <tbody>
            {(loading || !filteredCases.length) && <tr><td colSpan={readOnly ? 4 : 5}>
              <p className="py-4 text-neutral-600" role="status">{loading ? "Loading cases…" : "No investigation cases found."}</p>
            </td></tr>}
            {filteredCases.map(item => <tr key={item._id}>
              <td><code className="whitespace-nowrap text-xs">{item.caseNumber}</code></td>
              <td><strong className="break-words">{item.title}</strong>{item.description && <p className="break-words text-xs text-neutral-600">{item.description}</p>}</td>
              <td><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString()}</time></td>
              <td>{readOnly ? <Status tone={item.status === "In Progress" ? "info" : item.status === "Closed" ? "success" : "neutral"}>{item.status}</Status>
                : <select className="field case-status" data-status={item.status} aria-label={`Case status for ${item.caseNumber}`} value={item.status}
                  onChange={event => updateStatus(item._id, event.target.value)}>
                  <option>Open</option><option>In Progress</option><option>Closed</option>
                </select>}</td>
              {!readOnly && <td><button type="button" className="icon-button" aria-label={`Archive case ${item.caseNumber}`}
                title="Archive case" onClick={() => archiveCase(item._id)}><Archive size={16} /></button></td>}
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  </section>;
}
