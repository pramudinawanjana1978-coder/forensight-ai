const mongoose = require("mongoose");
const { createUser, User } = require("./auth");

async function main() {
  const { MONGO_URI, FORENSIGHT_BOOTSTRAP_EMAIL, FORENSIGHT_BOOTSTRAP_PASSWORD } = process.env;
  if (!MONGO_URI || !FORENSIGHT_BOOTSTRAP_EMAIL || !FORENSIGHT_BOOTSTRAP_PASSWORD) {
    throw new RangeError("Set MONGO_URI, FORENSIGHT_BOOTSTRAP_EMAIL and FORENSIGHT_BOOTSTRAP_PASSWORD");
  }
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  await User.init();
  const lock = mongoose.connection.collection("admin_bootstrap");
  await lock.insertOne({ _id: "initial-admin", startedAt: new Date() });
  try {
    if (await User.exists({ role: "Administrator" })) {
      throw new RangeError("An administrator already exists");
    }
    await createUser(FORENSIGHT_BOOTSTRAP_EMAIL, FORENSIGHT_BOOTSTRAP_PASSWORD, "Administrator");
    console.log("Initial administrator created.");
  } finally {
    await lock.deleteOne({ _id: "initial-admin" });
  }
}

main().catch(error => {
  console.error(error instanceof RangeError ? error.message : "Administrator bootstrap failed. Check configuration and bootstrap lock.");
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
