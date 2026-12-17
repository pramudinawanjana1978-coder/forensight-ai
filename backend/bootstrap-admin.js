const mongoose = require("mongoose");
const { createUser, User } = require("./auth");
const { randomUUID } = require("node:crypto");

let stage = "configuration";

// Driver messages and stack traces can contain credentials or duplicate key values.
function report(error, step = stage) {
  const codes = [error.code, error.cause?.code, error.errorResponse?.code];
  for (const server of error.reason?.servers?.values?.() ?? []) {
    codes.push(server.error?.code, server.error?.cause?.code);
  }
  let reason = "unexpected failure";
  if (step === "configuration") reason = "missing MONGO_URI or bootstrap email/password";
  else if (codes.includes(18)) reason = "MongoDB authentication failed, check credentials and authSource";
  else if (codes.includes(13)) reason = "MongoDB permission denied";
  else if (codes.includes("ENOTFOUND") || codes.includes("EAI_AGAIN")) reason = "MongoDB DNS lookup failed";
  else if (codes.includes("ECONNREFUSED")) reason = "MongoDB connection refused";
  else if (codes.includes("ETIMEDOUT")) reason = "MongoDB connection timed out";
  else if (codes.includes(11000)) {
    reason = step === "lock acquisition" ? "bootstrap lock already held, do not remove it automatically"
      : step === "administrator creation" ? "duplicate user email" : "duplicate database key";
  } else if (error.name === "MongoParseError" || error.name === "MongoInvalidArgumentError") {
    reason = "invalid MongoDB URI or connection options";
  } else if (error.name === "MongooseServerSelectionError" || error.name === "MongoServerSelectionError" ||
      error.name === "MongoNetworkError") {
    reason = "MongoDB unreachable, check private DNS, port, TLS and database readiness";
  } else if (step === "administrator creation" && error instanceof RangeError) {
    reason = "check email (maximum 254 characters) and password (12–128 characters)";
  } else if (error.name === "ValidationError" || codes.includes(121)) reason = "document validation failed";
  else if (codes.includes(85) || codes.includes(86)) reason = "index conflict";
  const code = codes.find(Number.isInteger);
  console.error(`Administrator bootstrap failed [${step}]: ${reason}${code === undefined ? "" : " (code " + code + ")"}`);
  process.exitCode = 1;
}

async function main() {
  const { MONGO_URI, FORENSIGHT_BOOTSTRAP_EMAIL, FORENSIGHT_BOOTSTRAP_PASSWORD } = process.env;
  if (!MONGO_URI || !FORENSIGHT_BOOTSTRAP_EMAIL || !FORENSIGHT_BOOTSTRAP_PASSWORD) {
    throw new RangeError("Set MONGO_URI, FORENSIGHT_BOOTSTRAP_EMAIL and FORENSIGHT_BOOTSTRAP_PASSWORD");
  }
  stage = "connection";
  await mongoose.connect(MONGO_URI);
  stage = "user index initialization";
  await User.init();
  stage = "lock acquisition";
  const lock = mongoose.connection.collection("admin_bootstrap");
  const lease = { _id: "initial-admin", owner: randomUUID() };
  await lock.insertOne({ ...lease, startedAt: new Date() });
  try {
    stage = "administrator lookup";
    if (await User.exists({ role: "Administrator" })) {
      console.error("Administrator bootstrap stopped: an administrator already exists.");
      process.exitCode = 1;
      return;
    }
    stage = "administrator creation";
    await createUser(FORENSIGHT_BOOTSTRAP_EMAIL, FORENSIGHT_BOOTSTRAP_PASSWORD, "Administrator");
    console.log("Initial administrator created.");
  } finally {
    try {
      const result = await lock.deleteOne(lease);
      if (result.deletedCount !== 1) report(new Error(), "lock release: ownership no longer matches");
    } catch (error) {
      report(error, "lock release");
    }
  }
}

main().catch(error => report(error))
  .finally(() => mongoose.disconnect().catch(error => report(error, "disconnect")));
