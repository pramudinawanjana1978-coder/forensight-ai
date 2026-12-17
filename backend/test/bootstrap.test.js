const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const mongoose = require("mongoose");

test("bootstrap preserves existing locks and users and redacts diagnostics", async t => {
  const port = Number(process.env.FORENSIGHT_TEST_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017);
  const uri = `mongodb://127.0.0.1:${port}/bootstrap_${randomUUID()}`;
  const password = randomUUID();
  const email = "bootstrap@example.test";
  const db = await mongoose.createConnection(uri).asPromise();
  t.after(() => db.close());
  function run(status, pattern, overrides = {}) {
    const result = spawnSync(process.execPath, [path.join(__dirname, "../bootstrap-admin.js")], {
      encoding: "utf8", timeout: 45000,
      env: { ...process.env, MONGO_URI: uri, FORENSIGHT_BOOTSTRAP_EMAIL: email,
        FORENSIGHT_BOOTSTRAP_PASSWORD: password, ...overrides },
    });
    const output = result.stdout + result.stderr;
    assert.ok(![password, email, uri].some(value => output.includes(value)));
    assert.equal(result.status, status);
    assert.match(output, pattern);
  }
  run(1, /configuration/, { MONGO_URI: "" });
  run(1, /invalid MongoDB URI/, { MONGO_URI: "invalid-" + password });
  run(1, /administrator creation/, { FORENSIGHT_BOOTSTRAP_PASSWORD: "short" });
  const locks = db.collection("admin_bootstrap");
  const held = { _id: "initial-admin", owner: randomUUID() };
  await locks.insertOne(held);
  run(1, /lock already held/);
  assert.deepEqual(await locks.findOne({}), held);
  assert.equal(await db.collection("users").countDocuments(), 0);
  await locks.deleteOne(held); // Release only this test's own synthetic lock.
  await db.collection("users").insertOne({ email: "viewer@example.test", role: "Viewer" });
  run(1, /duplicate user email/, { FORENSIGHT_BOOTSTRAP_EMAIL: "viewer@example.test" });
  run(0, /Initial administrator created/);
  run(1, /administrator already exists/i);
  assert.equal(await locks.countDocuments(), 0);
  const admins = await db.collection("users").find({ role: "Administrator" }).toArray();
  assert.equal(admins.length, 1);
  assert.equal(admins[0].email, email);
  assert.ok(admins[0].passwordHash && !admins[0].passwordHash.includes(password));
});
