const test = require("node:test");
const assert = require("node:assert/strict");
const analyze = require("../utils/evidenceAnalyzer");
const score = require("../utils/anomalyDetector");
const pdf = require("../utils/forensicPdf");

test("rule findings preserve source line numbers across empty lines", () => {
  const result = analyze("login successful\n\npermission denied\nlogin failed\nlogin failed\nlogin failed");
  assert.equal(result.statistics.totalEvents, 5);
  assert.equal(result.suspiciousEvents[0].lineNumber, 3);
  assert.equal(result.riskLevel, "High");
  assert.equal(result.alerts.length, 2);
});

test("the tail detector produces reproducible, finite timestamp and rate features", () => {
  const input = Array.from({ length: 35 }, (_, index) =>
    `${new Date(Date.UTC(2024, 0, 1, 0, 0, index)).toISOString()} login failed`).join("\n");
  const statistics = analyze(input).statistics;
  const result = score(input, statistics);
  assert.equal(result.status, "scored");
  assert.ok(result.score > 0 && result.score < 1);
  assert.equal(result.contributions.length, 8);
  assert.deepEqual(score(input, statistics), result);
  assert.equal(score("login failed", analyze("login failed").statistics).status, "insufficient_data");
});

test("records concentrated failed logins even when ordinary events interrupt the burst", () => {
  const log = Array.from({ length: 80 }, (_, index) => index >= 28 && index < 48 && index % 2
    ? "failed password" : "request completed").join("\n");
  const result = score(log);
  assert.equal(result.contributions.find(item => item.feature === "Peak failed logins per 20 events").value, 10);
  assert.equal(result.contributions.find(item => item.feature === "Failed login rate").value, 0.125);
});

test("PDF escapes embedded text and writes cross references", () => {
  const result = pdf(["Name (case) \\ café", ...Array(60).fill("record")]).toString("ascii");
  assert.ok(result.includes("Name \\(case\\) \\\\ cafe"));
  const xref = Number(result.match(/startxref\n(\d+)/)[1]);
  assert.equal(result.slice(xref, xref + 4), "xref");
  assert.match(result, /\/Count 2\b/);
});
