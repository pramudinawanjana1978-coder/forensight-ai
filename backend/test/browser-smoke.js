const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const mongoose = require("mongoose");

async function waitFor(check, description) {
  let last;
  for (let attempt = 0; attempt < 150; attempt++) {
    try { const result = await check(); if (result) return result; } catch (error) { last = error; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Timed out: " + description + (last ? " (" + last.message + ")" : ""));
}

async function run() {
  const chrome = process.env.FORENSIGHT_CHROME;
  const port = Number(process.env.FORENSIGHT_TEST_MONGO_PORT);
  assert.ok(chrome && Number.isInteger(port) && port > 1024 && port !== 27017);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "forensight-browser-"));
  process.env.EVIDENCE_DIRECTORY = path.join(root, "uploads");
  process.env.SERVE_FRONTEND = "true";
  const fixture = path.join(root, "synthetic.log");
  const content = Array.from({ length: 100 }, (_, index) =>
    new Date(Date.UTC(2024, 0, 1, 0, 0, index * 6)).toISOString() +
    (index > 30 && index < 51 ? " login failed" : " request completed")).join("\n");
  await fs.writeFile(fixture, content);
  const server = await new Promise(resolve => {
    const instance = http.createServer();
    instance.listen(0, "127.0.0.1", () => resolve(instance));
  });
  process.env.FRONTEND_ORIGIN = `http://127.0.0.1:${server.address().port}`;
  const app = require("../server");
  server.on("request", app);
  const { createUser } = require("../auth");
  const Evidence = require("../models/Evidence");
  await mongoose.connect(`mongodb://127.0.0.1:${port}/browser_${Date.now()}`, { serverSelectionTimeoutMS: 8000 });
  const password = "synthetic-browser-password";
  for (const [email, role] of [["admin", "Administrator"], ["owner", "Investigator"], ["viewer", "Viewer"]]) {
    await createUser(email + "@example.test", password, role);
  }
  const browser = spawn(chrome, ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-sync", "--remote-debugging-port=0",
    "--user-data-dir=" + path.join(root, "profile"), "about:blank"], { stdio: "ignore", windowsHide: true });
  let socket;
  try {
    const cdpPort = await waitFor(async () => Number((await fs.readFile(path.join(root, "profile", "DevToolsActivePort"), "utf8")).split("\n")[0]), "Chrome debugger");
    const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    socket = new WebSocket(tabs.find(tab => tab.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
    let serial = 0;
    const pending = new Map();
    socket.addEventListener("message", ({ data }) => {
      const payload = JSON.parse(data);
      const callback = pending.get(payload.id);
      if (!callback) return;
      pending.delete(payload.id);
      if (payload.error) callback.reject(new Error(JSON.stringify(payload.error)));
      else callback.resolve(payload.result);
    });
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    async function js(expression) {
      const answer = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description || answer.exceptionDetails.text);
      return answer.result.value;
    }
    const literal = JSON.stringify;
    const text = expected => waitFor(() => js(`document.body.innerText.includes(${literal(expected)})`), expected);
    const button = label => waitFor(() => js(`(() => {
      const el = [...document.querySelectorAll("button")].find(x => x.innerText.trim() === ${literal(label)} && !x.disabled);
      if (!el) return false; el.click(); return true; })()`), "button " + label);
    const field = (selector, value) => waitFor(() => js(`(() => {
      const el = document.querySelector(${literal(selector)}); if (!el) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${literal(value)});
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true; })()`), selector);
    async function selectFirst(selector) {
      const value = await waitFor(() => js(`[...document.querySelector(${literal(selector)}).options].find(x => x.value && !x.disabled)?.value`), selector);
      await field(selector, value);
    }
    async function login(role) {
      await field('input[autocomplete="username"]', role + "@example.test");
      await field('input[autocomplete="current-password"]', password);
      await button("Sign in");
      await text(role + "@example.test");
      console.log("PASS browser session:", role);
    }
    await cdp("Page.enable");
    await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
    await field('input[name="email"]', "admin@example.test");
    await field('input[name="password"]', "synthetic-incorrect-password");
    await button("Sign in");
    await text("Invalid email or password");
    await login("admin");
    await text("Investigation Overview");
    await text("Recent custody activity");
    await button("Investigation Cases");
    await button("New Case");
    await field('input[placeholder="Enter investigation title"]', "Synthetic browser case");
    await button("Create Case");
    await text("Synthetic browser case");
    await button("User Management");
    await selectFirst("form select:not([name])");
    await waitFor(() => js(`(() => { const values = [...document.querySelectorAll('input[type="checkbox"]')].filter(x => /owner@example.test|viewer@example.test/.test(x.parentElement.innerText)); if(values.length !== 2) return false; for(const x of values) if(!x.checked) x.click(); return true; })()`), "case members");
    await button("Save members");
    await text("Case membership updated.");
    console.log("PASS browser case creation and membership assignment");
    await button("Sign out");
    await login("owner");
    await text("Investigation Overview");
    await button("Evidence Manager");
    await selectFirst("select");
    async function upload() {
      const root = (await cdp("DOM.getDocument")).root.nodeId;
      const file = await cdp("DOM.querySelector", { nodeId: root, selector: 'input[type="file"]' });
      await cdp("DOM.setFileInputFiles", { files: [fixture], nodeId: file.nodeId });
    }
    await upload();
    await text("synthetic.log");
    await upload();
    await text("Duplicate evidence");
    console.log("PASS browser synthetic upload and duplicate rejection");
    await button("Verify Integrity");
    await text("Integrity Verified");
    await button("Verification History");
    await text("Previous Verification Checks");
    await button("Chain of Custody History");
    await text("Evidence Uploaded");
    console.log("PASS browser verification and custody history");
    await button("Analyze evidence");
    await button("Analyze evidence");
    await text("Machine learning anomaly score");
    await text("Analysis history");
    await waitFor(() => js('Boolean(document.querySelector("meter"))'), "anomaly score meter");
    console.log("PASS browser analysis, saved history and anomaly score");
    await button("Reports");
    await selectFirst("select");
    const selects = await js("document.querySelectorAll('select').length");
    assert.equal(selects, 3);
    const evidenceValue = await waitFor(() => js("document.querySelectorAll('select')[1]?.options[1]?.value"), "report evidence");
    await js(`(() => {const el=document.querySelectorAll('select')[1];el.value=${literal(evidenceValue)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await button("Generate PDF");
    await text("Report generated.");
    const downloadPath = path.join(root, "downloads");
    await fs.mkdir(downloadPath);
    await cdp("Page.setDownloadBehavior", { behavior: "allow", downloadPath });
    await button("Download PDF");
    const pdf = await waitFor(async () => (await fs.readdir(downloadPath)).find(file => file.endsWith(".pdf")), "downloaded PDF");
    assert.equal((await fs.readFile(path.join(downloadPath, pdf))).subarray(0, 5).toString(), "%PDF-");
    await js(`(() => {
      const original = window.fetch;
      window.fetch = async (input, options) => {
        if (String(input).endsWith("/api/dashboard/stats")) await new Promise(resolve => setTimeout(resolve, 900));
        return original(input, options);
      };
    })()`);
    await button("Dashboard");
    await text("Loading investigation statistics");
    await text("Latest analysis events");
    await waitFor(() => js('Boolean(document.querySelector(".recharts-surface"))'), "live chart");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await waitFor(() => js("document.documentElement.scrollWidth <= window.innerWidth"), "mobile dashboard without horizontal overflow");
    console.log("PASS browser PDF download, live charts and mobile width");
    await button("Evidence Manager");
    await selectFirst("select");
    const evidence = await Evidence.findOne({ name: "synthetic.log" });
    assert.equal(path.dirname(evidence.storagePath), process.env.EVIDENCE_DIRECTORY);
    await fs.appendFile(evidence.storagePath, "\nsynthetic test modification");
    await button("Verify Integrity");
    await text("Integrity Check Failed");
    await button("Analyze evidence");
    await button("Analyze evidence");
    await text("Analysis blocked because evidence integrity check failed");
    await button("Sign out");
    await login("viewer");
    await text("Investigation Overview");
    await button("Investigation Cases");
    await text("Synthetic browser case");
    assert.ok(await js('document.querySelector("select[aria-label=\'Case status\']").disabled'));
    assert.ok(await js('![...document.querySelectorAll("button")].some(x=>x.innerText.trim()==="New Case")'));
    await button("Evidence Manager");
    await selectFirst("select");
    await text("synthetic.log");
    assert.ok(await js('!document.querySelector("input[type=file]") && ![...document.querySelectorAll("button")].some(x=>x.innerText.trim()==="Verify Integrity")'));
    await button("Sign out");
    await login("admin");
    await button("Investigation Cases");
    await text("Synthetic browser case");
    socket.addEventListener("message", ({ data }) => {
      if (JSON.parse(data).method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", { accept: true });
    });
    await js('document.querySelector("button[title=\'Archive case\']").click()');
    await text("No investigation cases found.");
    console.log("PASS: browser login/logout, roles, cases and membership, upload/duplicate, SHA-256, history, custody, analysis/anomaly, PDF download, dashboard charts, mobile width and error states");
  } finally {
    socket?.close();
    browser.kill();
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
