const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

test("actual API enforces case and role access while preserving evidence workflows", async (t) => {
  const port = Number(process.env.FORENSIGHT_TEST_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
    "Supply the port of a dedicated loopback MongoDB test instance");
  const uploads = await fs.mkdtemp(path.join(os.tmpdir(), "forensight-test-"));
  process.env.EVIDENCE_DIRECTORY = uploads;
  const database = "forensight_test_" + crypto.randomBytes(8).toString("hex");
  t.after(async () => {
    await mongoose.disconnect();
    await fs.rm(uploads, { recursive: true, force: true });
  });
  await mongoose.connect(`mongodb://127.0.0.1:${port}/${database}`, { serverSelectionTimeoutMS: 8000 });
  const app = require("../server");
  const Case = require("../models/Case");
  const { createUser } = require("../auth");
  const password = "synthetic-test-password";
  await createUser("admin@example.test", password, "Administrator");
  const owner = await createUser("owner@example.test", password, "Investigator");
  await createUser("other@example.test", password, "Investigator");
  const viewer = await createUser("viewer@example.test", password, "Viewer");
  const legacy = await Case.create({ caseNumber: "SYN-LEGACY", title: "Synthetic legacy case" });
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(route, expected, { cookie, method = "GET", json, body } = {}) {
    const headers = cookie ? { cookie } : {};
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    }
    const response = await fetch(base + route, { method, headers, body });
    assert.equal(response.status, expected, method + " " + route);
    return response;
  }
  async function login(email) {
    const response = await request("/auth/login", 200, { method: "POST", json: { email, password } });
    return response.headers.get("set-cookie").split(";")[0];
  }
  await request("/cases", 401);
  const admin = await login("admin@example.test");
  const investigator = await login("owner@example.test");
  const outsider = await login("other@example.test");
  const reviewer = await login("viewer@example.test");
  const otherUser = await mongoose.model("User").findOne({ email: "other@example.test" });
  await request(`/cases/${legacy.id}/members`, 404, {
    cookie: outsider, method: "PATCH", json: { members: [otherUser.id] },
  });
  const cases = await (await request("/cases", 200, { cookie: admin })).json();
  assert.ok(cases.some(item => item._id === legacy.id));
  await request(`/cases/${legacy.id}/members`, 200, {
    cookie: admin, method: "PATCH", json: { members: [owner.id, viewer.id] },
  });
  await request(`/cases/${legacy.id}`, 403, {
    cookie: reviewer, method: "PATCH", json: { status: "Closed" },
  });
  await request(`/cases/${legacy.id}`, 200, {
    cookie: investigator, method: "PATCH", json: { status: "In Progress" },
  });
  const form = new FormData();
  const content = "failed login\n";
  form.append("caseId", legacy.id);
  form.append("file", new Blob([content]), "synthetic.log");
  const evidence = await (await request("/evidence", 201, {
    cookie: investigator, method: "POST", body: form,
  })).json();
  assert.equal(evidence.storagePath, undefined);
  assert.equal(evidence.hash, crypto.createHash("sha256").update(content).digest("hex"));
  const duplicate = new FormData();
  duplicate.append("caseId", legacy.id);
  duplicate.append("file", new Blob([content]), "duplicate.log");
  await request("/evidence", 409, { cookie: investigator, method: "POST", body: duplicate });
  await request(`/evidence?caseId=${legacy.id}`, 404, { cookie: outsider });
  await request(`/evidence/${evidence._id}/history`, 404, { cookie: outsider });
  await request(`/evidence/${evidence._id}/verify`, 404, { cookie: outsider, method: "POST" });
  await request(`/evidence/${evidence._id}/analyze`, 404, { cookie: outsider, method: "POST" });
  await request(`/evidence/${evidence._id}/verify`, 403, { cookie: reviewer, method: "POST" });
  const checked = await (await request(`/evidence/${evidence._id}/verify`, 200, {
    cookie: investigator, method: "POST",
  })).json();
  assert.equal(checked.status, "verified");
  const history = await (await request(`/evidence/${evidence._id}/history`, 200, { cookie: reviewer })).json();
  assert.equal(history.length, 1);
  const custody = await (await request(`/evidence/${evidence._id}/custody`, 200, { cookie: admin })).json();
  assert.equal(custody.length, 3);
  assert.ok(custody.every(item => item.performedBy === owner.id));
  const handoff = `/evidence/${evidence._id}/custody/handoff`;
  await request(handoff, 403, { cookie: reviewer, method: "POST", json: { recipientId: owner.id, reason: "Synthetic test" } });
  const recipients = await (await request(`/evidence/${evidence._id}/custody/recipients`, 200, { cookie: investigator })).json();
  assert.ok(recipients.some(user => user._id === viewer.id));
  assert.ok(!recipients.some(user => user.email === "other@example.test"));
  const custodyEvent = await (await request(handoff, 201, { cookie: investigator, method: "POST",
    json: { recipientId: viewer.id, reason: "Synthetic handoff" } })).json();
  assert.equal(custodyEvent.action, "CUSTODY_HANDOFF");
  await request(`/evidence/${evidence._id}/reconcile-upload`, 204, { cookie: admin, method: "POST" });

  const analysisUrl = `/evidence/${evidence._id}/analyze`;
  const analyze = () => fetch(base + analysisUrl, {
    method: "POST", headers: { cookie: investigator, "Idempotency-Key": "synthetic-retry" },
  });
  const first = await analyze();
  assert.equal(first.status, 200);
  const run = await first.json();
  assert.equal(run.statistics.failedLogins, 1);
  assert.equal(run.suspiciousEvents[0].lineNumber, 1);
  assert.equal(run.suspiciousEvents[0].description, undefined);
  assert.equal(run.anomaly.status, "insufficient_data");
  const retry = await analyze();
  assert.equal(retry.status, 200);
  assert.equal((await retry.json())._id, run._id);
  const analysisList = `/evidence/${evidence._id}/analyses`;
  await request(analysisList, 404, { cookie: outsider });
  const saved = await (await request(analysisList, 200, { cookie: reviewer })).json();
  assert.deepEqual(saved.runs.map(item => item._id), [run._id]);
  await request(analysisList + "/" + run._id, 200, { cookie: reviewer });

  const reports = `/cases/${legacy.id}/reports`;
  await request(reports, 403, { cookie: reviewer, method: "POST", json: { evidenceId: evidence._id } });
  const report = await (await request(reports, 201, { cookie: investigator, method: "POST",
    json: { evidenceId: evidence._id, runId: run._id } })).json();
  await request(reports + "/" + report._id, 404, { cookie: outsider });
  const pdf = await request(reports + "/" + report._id, 200, { cookie: reviewer });
  assert.match(pdf.headers.get("content-type"), /^application\/pdf/);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.match(bytes.toString("ascii"), /^%PDF-1.4/);
  assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), report.digest);
  const stats = await (await request("/dashboard/stats", 200, { cookie: investigator })).json();
  assert.equal(stats.totalCases, 1);
  assert.equal(stats.analyzedEvidence, 1);
  assert.equal(stats.events.failedLogins, 1);
  assert.equal(stats.reports, 1);
  const outsiderStats = await (await request("/dashboard/stats", 200, { cookie: outsider })).json();
  assert.equal(outsiderStats.totalEvidence, 0);

  const evidenceRecord = await mongoose.model("Evidence").findById(evidence._id);
  assert.equal(path.dirname(evidenceRecord.storagePath), uploads);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "forensight-outside-test-"));
  const outsideFile = path.join(outside, "synthetic.txt");
  await fs.writeFile(outsideFile, content, { flag: "wx" });
  t.after(async () => {
    await fs.unlink(outsideFile);
    await fs.rmdir(outside);
  });
  const evidenceModel = mongoose.model("Evidence");
  await evidenceModel.updateOne({ _id: evidence._id }, { storagePath: outsideFile });
  const refused = await request(`/evidence/${evidence._id}/verify`, 500, { cookie: investigator, method: "POST" });
  assert.doesNotMatch(await refused.text(), /synthetic\.txt/);
  await evidenceModel.updateOne({ _id: evidence._id }, { storagePath: evidenceRecord.storagePath });
  await fs.writeFile(evidenceRecord.storagePath, "synthetic replacement");
  await request(analysisUrl, 409, { cookie: investigator, method: "POST" });
  await fs.unlink(evidenceRecord.storagePath);
  await request(`/evidence/${evidence._id}/verify`, 404, { cookie: investigator, method: "POST" });

  for (const [filename, fixture] of [["upload.csv", "event,login"], ["invalid.txt", Uint8Array.of(0xff)]]) {
    const form = new FormData();
    form.append("caseId", legacy.id);
    form.append("file", new Blob([fixture]), filename);
    const uploaded = await (await request("/evidence", 201, { cookie: investigator, method: "POST", body: form })).json();
    await request(`/evidence/${uploaded._id}/analyze`, 400, { cookie: investigator, method: "POST" });
  }
  await request(`/cases/${legacy.id}`, 200, { cookie: admin, method: "DELETE" });
  const archived = await (await request("/cases?archived=true", 200, { cookie: admin })).json();
  assert.equal(archived[0]._id, legacy.id);
  await request(analysisList, 200, { cookie: reviewer });
});
