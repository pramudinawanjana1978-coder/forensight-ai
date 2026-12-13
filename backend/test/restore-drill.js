const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { MongoClient } = require("mongoose").mongo;

async function start(executable, directory, log) {
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  assert.notEqual(port, 27017);
  const child = spawn(executable, ["--bind_ip", "127.0.0.1", "--port", String(port),
    "--dbpath", directory, "--logpath", log], { windowsHide: true, stdio: "ignore" });
  const stopped = new Promise((resolve, reject) => {
    child.once("exit", resolve);
    child.once("error", reject);
  });
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`,
    { serverSelectionTimeoutMS: 8000 });
  try {
    await client.connect();
  } catch (error) {
    child.kill();
    throw error;
  }
  return { child, client, stopped };
}

async function shutdown(instance) {
  const { child, client, stopped } = instance;
  try {
    await client.db("admin").command({ shutdown: 1, force: false }, { timeoutMS: 5000 });
  } catch (error) {
    if (!["MongoNetworkError", "MongoOperationTimeoutError"].includes(error.name)) throw error;
  } finally {
    await client.close();
  }
  let timer;
  try {
    const code = await Promise.race([stopped, new Promise((_, reject) => {
      timer = setTimeout(() => { child.kill(); reject(new Error("MongoDB did not stop cleanly")); }, 10000);
    })]);
    assert.equal(code, 0, "Snapshot requires a clean MongoDB shutdown");
  } finally {
    clearTimeout(timer);
  }
}

const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
async function run() {
  const executable = process.env.FORENSIGHT_MONGOD;
  assert.ok(executable, "Set FORENSIGHT_MONGOD to the mongod executable");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "forensight-restore-drill-"));
  const [database, originals, backup, restored] = ["source-db", "source-evidence", "backup", "restored"]
    .map(name => path.join(root, name));
  await Promise.all([database, originals, backup, restored].map(dir => fs.mkdir(dir)));
  const fixture = Buffer.from("synthetic backup fixture\n");
  const sourceFile = path.join(originals, "fixture.log");
  const digest = sha256(fixture);
  const source = await start(executable, database, path.join(root, "source.log"));
  try {
    const db = source.client.db("forensight_restore_drill");
    await fs.writeFile(sourceFile, fixture, { flag: "wx" });
    await db.collection("cases").insertOne({ _id: "synthetic-case", caseNumber: "SYN-BACKUP" });
    await db.collection("evidences").insertOne({ _id: "synthetic-evidence", caseId: "synthetic-case", storagePath: sourceFile, hash: digest });
    await db.collection("chainofcustodies").insertOne({ evidenceId: "synthetic-evidence", action: "EVIDENCE_UPLOADED" });
    await db.collection("evidences").createIndex({ caseId: 1, hash: 1 });
  } finally {
    await shutdown(source);
  }
  await fs.cp(database, path.join(backup, "db"), { recursive: true });
  await fs.cp(originals, path.join(backup, "evidence"), { recursive: true });
  await fs.cp(backup, restored, { recursive: true });
  const replica = await start(executable, path.join(restored, "db"), path.join(root, "restored.log"));
  try {
    const db = replica.client.db("forensight_restore_drill");
    assert.equal(await db.collection("cases").countDocuments(), 1);
    assert.equal(await db.collection("evidences").countDocuments(), 1);
    assert.equal(await db.collection("chainofcustodies").countDocuments(), 1);
    const evidence = await db.collection("evidences").findOne({ _id: "synthetic-evidence" });
    assert.ok(await db.collection("cases").findOne({ _id: evidence.caseId }));
    assert.ok(await db.collection("chainofcustodies").findOne({ evidenceId: evidence._id }));
    assert.ok((await db.collection("evidences").indexes()).some(index => index.name === "caseId_1_hash_1"));
    assert.equal(path.dirname(evidence.storagePath), originals);
    const restoredFile = path.join(restored, "evidence", path.basename(evidence.storagePath));
    assert.equal(sha256(await fs.readFile(restoredFile)), evidence.hash);
    assert.equal(evidence.hash, digest);
    await db.collection("evidences").updateOne({ _id: evidence._id }, { $set: { storagePath: restoredFile } });
    assert.equal((await db.collection("evidences").findOne({ _id: evidence._id })).storagePath, restoredFile);
    assert.equal(sha256(await fs.readFile(sourceFile)), digest);
    console.log("PASS: clean snapshot restored into a separate MongoDB instance; counts, references, index, custody and SHA-256 verified");
  } finally {
    await shutdown(replica);
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
