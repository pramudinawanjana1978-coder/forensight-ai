
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
if (require.main === module && process.env.FORENSIGHT_LOAD_DOTENV !== "false") {
  require("dotenv").config();
}

const Case = require("./models/Case");
const Evidence = require("./models/Evidence");
const Verification = require("./models/Verification");
const ChainOfCustody = require("./models/ChainOfCustody");
const AnalysisRun = require("./models/AnalysisRun");
const Report = require("./models/Report");
const forensicPdf = require("./utils/forensicPdf");
const { configureAuth, User } = require("./auth");

// Record evidence activity. Actor identity is not authenticated yet.
async function recordCustody(req, evidence, action, details, hash = "") {
  return ChainOfCustody.create({
    evidenceId: evidence._id,
    caseId: evidence.caseId,
    action,
    details,
    hash,
    performedBy: req.user.id,
  });
}

const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 5000;

const production = process.env.NODE_ENV === "production";
const origin = process.env.FRONTEND_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN
  ? "https://" + process.env.RAILWAY_PUBLIC_DOMAIN : "http://localhost:5173");
if (production && !origin.startsWith("https://")) {
  throw new Error("Configure an HTTPS FRONTEND_ORIGIN or generate a Railway public domain");
}
if (production && process.env.RAILWAY_SERVICE_ID) app.set("trust proxy", 1);
const parsedOrigin = new URL(origin);
if (!["http:", "https:"].includes(parsedOrigin.protocol) || parsedOrigin.origin !== origin) {
  throw new Error("FRONTEND_ORIGIN must be a plain HTTP(S) origin");
}
app.use(cors({ origin, credentials: true }));
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Content-Type-Options", "nosniff");
  next();
});
app.use(express.json());
configureAuth(app, origin);

const { isValidObjectId } = mongoose;

function caseScope(req) {
  return req.user.role === "Administrator" ? {} : { members: req.user._id };
}

async function requireCase(req, res, next) {
  const id = req.params.id || req.query.caseId;
  if (typeof id !== "string" || !isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid case ID" });
  }
  req.investigation = await Case.findOne({ _id: id, ...caseScope(req) });
  if (!req.investigation) return res.status(404).json({ message: "Case not found" });
  next();
}

async function requireEvidence(req, res, next) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return res.status(400).json({ message: "Invalid evidence ID" });
  req.evidence = await Evidence.findById(id);
  if (!req.evidence || !(await Case.exists({ _id: req.evidence.caseId, ...caseScope(req) }))) {
    return res.status(404).json({ message: "Evidence record not found" });
  }
  next();
}

// Home route
app.get("/healthz", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ ready });
});
if (process.env.SERVE_FRONTEND !== "true") app.get("/", (req, res) => {
  res.json({
    message: "ForenSight AI Backend is running",
    status: "success",
  });
});

// Case counter
const Counter = mongoose.model(
  "Counter",
  new mongoose.Schema({
    _id: String,
    sequence: { type: Number, default: 0 },
  })
);

// Get all cases
app.get("/api/cases", async (req, res) => {
  try {
    const archivedAt = req.query.archived === "true" ? { $ne: null } : null;
    const cases = await Case.find({ ...caseScope(req), archivedAt }).sort({ createdAt: -1 });
    res.json(cases);
  } catch {
    res.status(500).json({ message: "Failed to load cases" });
  }
});

// Create case
app.post("/api/cases", async (req, res) => {
  try {
    const title = req.body?.title;
    const description = req.body?.description;

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({
        message: "Case title is required",
      });
    }

    if (
      description !== undefined &&
      typeof description !== "string"
    ) {
      return res.status(400).json({
        message: "Description must be text",
      });
    }

    const year = new Date().getFullYear();

    const counter = await Counter.findOneAndUpdate(
      { _id: `cases-${year}` },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: "after" }
    );

    const caseNumber = `FS-${year}-${String(
      counter.sequence
    ).padStart(4, "0")}`;

    const newCase = await Case.create({
      caseNumber,
      title: title.trim(),
      description: description?.trim() || "",
      status: "Open",
      members: [req.user._id],
    });

    res.status(201).json(newCase);
  } catch (error) {
    console.error("Create case error:", error);
    res.status(500).json({
      message: "Failed to create case",
    });
  }
});

// Update case status
app.patch("/api/cases/:id", requireCase, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid Case ID",
      });
    }

    const allowedStatuses = ["Open", "In Progress", "Closed"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: "Invalid case status",
      });
    }

    const updatedCase = await Case.findOneAndUpdate(
      { _id: id, ...caseScope(req), archivedAt: null },
      { status },
      { returnDocument: "after", runValidators: true }
    );

    if (!updatedCase) {
      return res.status(404).json({
        message: "Case not found",
      });
    }

    res.json(updatedCase);
  } catch (error) {
    console.error("Update case error:", error);
    res.status(500).json({
      message: "Failed to update case",
    });
  }
});

// Delete case
app.delete("/api/cases/:id", requireCase, async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid Case ID",
      });
    }

    const deletedCase = await Case.findOneAndUpdate(
      { _id: id, ...caseScope(req), archivedAt: null },
      { archivedAt: new Date() }
    );

    if (!deletedCase) {
      return res.status(404).json({
        message: "Case not found",
      });
    }

    res.json({
      message: "Case archived successfully",
    });
  } catch (error) {
    console.error("Delete case error:", error);
    res.status(500).json({
      message: "Failed to delete case",
    });
  }
});

app.patch("/api/cases/:id/members", requireCase, async (req, res) => {
  if (req.user.role !== "Administrator") return res.sendStatus(403);
  const { members } = req.body || {};
  if (!Array.isArray(members) || members.length > 100 ||
      !members.every(id => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id))) {
    return res.status(400).json({ message: "Invalid case members" });
  }
  const ids = [...new Set(members.map(id => id.toLowerCase()))];
  if (await User.countDocuments({ _id: { $in: ids } }) !== ids.length) {
    return res.status(400).json({ message: "Unknown case member" });
  }
  res.json(await Case.findByIdAndUpdate(req.investigation.id, { members: ids }, {
    returnDocument: "after",
    runValidators: true,
  }));
});

// Evidence upload configuration
const uploadDir = path.resolve(process.env.EVIDENCE_DIRECTORY || path.join(__dirname, "uploads"));

async function readEvidence(evidence) {
  const stored = path.resolve(evidence.storagePath);
  const root = await fs.promises.realpath(uploadDir);
  const resolved = await fs.promises.realpath(stored);
  const relative = path.relative(root, resolved);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("Evidence storage path is outside the configured directory");
  }
  const handle = await fs.promises.open(resolved, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > 10 * 1024 * 1024) throw new Error("Invalid stored file");
    const buffer = Buffer.alloc(info.size + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      const chunk = await handle.read(buffer, bytesRead, buffer.length - bytesRead, bytesRead);
      if (!chunk.bytesRead) break;
      bytesRead += chunk.bytesRead;
    }
    if (bytesRead !== info.size) throw new Error("Evidence size changed while reading");
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [".log", ".txt", ".csv", ".json"];
    const ext = path.extname(file.originalname).toLowerCase();

    if (!allowed.includes(ext)) {
      return cb(new Error("Unsupported file type"));
    }

    cb(null, true);
  },
});

// Upload evidence
app.post("/api/evidence", (req, res) => {
  upload.single("file")(req, res, async (uploadError) => {
    if (uploadError) {
      return res.status(400).json({
        message: uploadError.message,
      });
    }

    let savedPath;
    let reserved = false;
    let inserting = false;

    try {
      const { caseId } = req.body;

      if (!mongoose.isValidObjectId(caseId)) {
        return res.status(400).json({
          message: "Invalid case ID",
        });
      }

      const existingCase = await Case.findOne({ _id: caseId, ...caseScope(req), archivedAt: null });

      if (!existingCase) {
        return res.status(404).json({
          message: "Case not found",
        });
      }

      if (!req.file) {
        return res.status(400).json({
          message: "Please select a file",
        });
      }

      const hash = crypto
        .createHash("sha256")
        .update(req.file.buffer)
        .digest("hex");

      const duplicateEvidence = await Evidence.findOne({
        caseId,
        hash,
      });

      if (duplicateEvidence) {
        return res.status(409).json({
          message:
            "Duplicate evidence detected. This file already exists in this case.",
        });
      }

      const extension = path
        .extname(req.file.originalname)
        .toLowerCase();

      const filename = `${crypto.randomUUID()}${extension}`;

      savedPath = path.join(uploadDir, filename);

      await fs.promises.mkdir(uploadDir, { recursive: true });
      const handle = await fs.promises.open(savedPath, "wx");
      reserved = true;
      try {
        await handle.writeFile(req.file.buffer);
        await handle.sync();
      } finally {
        await handle.close();
      }

      await Evidence.init();
      inserting = true;
      const record = await Evidence.create({
        caseId,
        name: req.file.originalname,
        size: req.file.size,
        type: extension,
        hash,
        storagePath: savedPath,
        managedUpload: true,
        uploadActor: req.user.id,
        uploadAuditPending: true,
      });

      // The evidence is already stored.
      // Do not remove its file if audit logging fails.
      savedPath = undefined;

      try {
        await completeUploadAudit(record);
      } catch (auditError) {
        console.error("Custody logging error:", auditError);

        return res.status(201).json({
          ...publicEvidence(record),
          custodyWarning:
            "Evidence saved, but custody logging is incomplete",
        });
      }

      return res.status(201).json(publicEvidence(record));
    } catch (error) {
      if (savedPath && reserved && (!inserting || error.code === 11000)) {
        await fs.promises.unlink(savedPath).catch(() => {});
      }

      if (error.code === 11000) {
        return res.status(409).json({ message: "Duplicate evidence in this case" });
      }
      console.error("Evidence upload error:", error.code || error.name);

      return res.status(500).json({
        message: "Evidence upload failed",
      });
    }
  });
});

async function completeUploadAudit(evidence) {
  for (const [action, details] of [
    ["EVIDENCE_UPLOADED", "Evidence file stored successfully"],
    ["HASH_GENERATED", "Original SHA-256 hash recorded"],
  ]) {
    const id = crypto.createHash("sha256").update(evidence.id + action).digest("hex").slice(0, 24);
    await ChainOfCustody.updateOne({ _id: id }, { $setOnInsert: {
      evidenceId: evidence._id, caseId: evidence.caseId, action, details,
      performedBy: evidence.uploadActor, hash: evidence.hash, timestamp: evidence.createdAt,
    } }, { upsert: true, runValidators: true });
  }
  await Evidence.updateOne({ _id: evidence._id }, { $set: { uploadAuditPending: false } });
}

app.post("/api/evidence/:id/reconcile-upload", requireEvidence, async (req, res) => {
  if (req.user.role !== "Administrator") return res.sendStatus(403);
  const evidence = await Evidence.findById(req.evidence._id).select("+uploadAuditPending +uploadActor");
  if (evidence.uploadAuditPending) await completeUploadAudit(evidence);
  res.sendStatus(204);
});

// Get evidence records
function publicEvidence(record) {
  const fields = record.toObject();
  delete fields.storagePath;
  delete fields.uploadActor;
  delete fields.uploadAuditPending;
  return fields;
}

app.get("/api/evidence", requireCase, async (req, res) => {
  try {
    const { caseId } = req.query;

    if (!mongoose.isValidObjectId(caseId)) {
      return res.status(400).json({
        message: "Invalid case ID",
      });
    }

    const records = await Evidence.find({ caseId })
      .select("-storagePath")
      .sort({ createdAt: -1 });

    res.json(records);
  } catch (error) {
    console.error("Evidence fetch error:", error);

    res.status(500).json({
      message: "Failed to load evidence",
    });
  }
});

// Verify evidence integrity AND save history
app.post("/api/evidence/:id/verify", requireEvidence, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid evidence ID",
      });
    }

    const evidence = await Evidence.findById(id);

    if (!evidence) {
      return res.status(404).json({
        message: "Evidence record not found",
      });
    }

    let fileBuffer;
    try {
      fileBuffer = await readEvidence(evidence);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await recordCustody(req,
        evidence,
        "EVIDENCE_MISSING",
        "Evidence file is missing from storage"
      );

      return res.status(404).json({
        status: "missing",
        message: "Evidence file is missing",
      });
    }

    const currentHash = crypto
      .createHash("sha256")
      .update(fileBuffer)
      .digest("hex");

    const isValid = currentHash === evidence.hash;

    const status = isValid ? "verified" : "failed";

    const message = isValid
      ? "Evidence integrity verified successfully"
      : "Evidence integrity check failed";

    // Save verification history
    const verification = await Verification.create({
      evidenceId: evidence._id,
      originalHash: evidence.hash,
      currentHash,
      status,
      message,
    });

    // Save Chain of Custody record
    await recordCustody(req,
      evidence,
      isValid ? "INTEGRITY_VERIFIED" : "INTEGRITY_FAILED",
      message,
      currentHash
    );

    return res.json({
      evidenceId: evidence._id,
      verificationId: verification._id,
      originalHash: evidence.hash,
      currentHash,
      status,
      message,
      verifiedAt: verification.verifiedAt,
    });
  } catch (error) {
    console.error("Evidence verification error:", error.code || error.name);

    res.status(500).json({
      message: "Failed to verify evidence integrity",
    });
  }
});

// Get dashboard statistics
app.get("/api/dashboard/stats", async (req, res) => {
  try {
    const cases = await Case.find({ ...caseScope(req), archivedAt: null }).select("status");
    const ids = cases.map(item => item._id);
    const scope = { caseId: { $in: ids } };
    const evidenceIds = await Evidence.distinct("_id", scope);
    const [verification, analyses, reports, recent] = await Promise.all([
      Verification.aggregate([{ $match: { evidenceId: { $in: evidenceIds } } },
        { $group: { _id: "$status", count: { $sum: 1 } } }]),
      AnalysisRun.aggregate([{ $match: scope }, { $sort: { analyzedAt: -1, _id: -1 } },
        { $group: { _id: "$evidenceId", result: { $first: "$$ROOT" } } },
        { $project: { _id: 0, risk: "$result.riskLevel", anomaly: "$result.anomaly.status",
          flagged: "$result.anomaly.flagged", events: "$result.statistics" } }]),
      Report.countDocuments(scope),
      ChainOfCustody.find(scope).select("action caseId evidenceId timestamp").sort({ timestamp: -1, _id: -1 }).limit(10),
    ]);
    const group = (items, field) => items.reduce((counts, item) => {
      const name = item[field];
      counts[name] = (counts[name] || 0) + 1;
      return counts;
    }, {});
    const events = {};
    for (const { events: counts } of analyses) {
      for (const [name, value] of Object.entries(counts)) events[name] = (events[name] || 0) + value;
    }
    res.json({ totalCases: cases.length, totalEvidence: evidenceIds.length, reports,
      caseStatus: group(cases, "status"), verification: Object.fromEntries(verification.map(row => [row._id, row.count])),
      analyzedEvidence: analyses.length, risk: group(analyses, "risk"), events, recent,
      anomalies: { scored: analyses.filter(run => run.anomaly === "scored").length,
        flagged: analyses.filter(run => run.flagged).length } });
  } catch (error) {
    console.error("Dashboard stats error:", error);

    res.status(500).json({
      message: "Failed to load dashboard statistics",
    });
  }
});

// Get verification history for one evidence file
app.get("/api/evidence/:id/history", requireEvidence, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid evidence ID",
      });
    }

    const evidence = await Evidence.findById(id);

    if (!evidence) {
      return res.status(404).json({
        message: "Evidence record not found",
      });
    }

    const history = await Verification.find({
      evidenceId: id,
    }).sort({ verifiedAt: -1 });

    res.json(history);
  } catch (error) {
    console.error("Verification history error:", error);

    res.status(500).json({
      message: "Failed to load verification history",
    });
  }
});

// Get chain of custody for one evidence file
app.get("/api/evidence/:id/custody", requireEvidence, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid evidence ID",
      });
    }

    if (!(await Evidence.exists({ _id: id }))) {
      return res.status(404).json({
        message: "Evidence record not found",
      });
    }

    const history = await ChainOfCustody.find({
      evidenceId: id,
    }).sort({
      timestamp: 1,
      _id: 1,
    });

    res.json(history);
  } catch (error) {
    console.error("Custody history error:", error);

    res.status(500).json({
      message: "Failed to load chain of custody",
    });
  }
});

app.post("/api/evidence/:id/custody/handoff", requireEvidence, async (req, res) => {
  const { recipientId, reason } = req.body || {};
  if (typeof recipientId !== "string" || !isValidObjectId(recipientId) ||
      typeof reason !== "string" || !reason.trim() || reason.length > 500) {
    return res.status(400).json({ message: "A valid recipient and reason are required" });
  }
  const recipient = await User.findById(recipientId);
  if (!recipient || recipient.id === req.user.id || (recipient.role !== "Administrator" &&
      !(await Case.exists({ _id: req.evidence.caseId, members: recipient._id })))) {
    return res.status(400).json({ message: "Recipient does not have access to the case" });
  }
  const event = await recordCustody(req, req.evidence, "CUSTODY_HANDOFF",
    `Handoff to user ${recipient.id}: ${reason.trim()}`, req.evidence.hash);
  res.status(201).json(event);
});

app.get("/api/evidence/:id/custody/recipients", requireEvidence, async (req, res) => {
  if (req.user.role === "Viewer") return res.sendStatus(403);
  const investigation = await Case.findById(req.evidence.caseId).select("members");
  const users = await User.find({
    _id: { $ne: req.user._id },
    $or: [{ role: "Administrator" }, { _id: { $in: investigation.members } }],
  }).select("email role").sort({ email: 1 });
  res.json(users);
});

// ==========================================
// DIGITAL EVIDENCE ANALYSIS API
// ==========================================

const analyzeEvidence = require("./utils/evidenceAnalyzer");
const detectAnomalies = require("./utils/anomalyDetector");

app.get("/api/evidence/:id/analyses", requireEvidence, async (req, res) => {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) {
    return res.status(400).json({ message: "Invalid page" });
  }
  const runs = await AnalysisRun.find({ evidenceId: req.evidence._id })
    .sort({ analyzedAt: -1, _id: -1 }).skip((page - 1) * 20).limit(21);
  res.json({ runs: runs.slice(0, 20), page, hasMore: runs.length > 20 });
});

app.get("/api/evidence/:id/analyses/:runId", requireEvidence, async (req, res) => {
  if (!isValidObjectId(req.params.runId)) return res.sendStatus(400);
  const run = await AnalysisRun.findOne({ _id: req.params.runId, evidenceId: req.evidence._id });
  if (!run) return res.sendStatus(404);
  res.json(run);
});

app.post("/api/evidence/:id/analyze", requireEvidence, async (req, res) => {
  const key = req.get("Idempotency-Key") || crypto.randomUUID();
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(key)) {
    return res.status(400).json({ message: "Invalid analysis request key" });
  }
  const request = { evidenceId: req.evidence._id, initiatedBy: req.user._id, requestKey: key };
  try {
    await AnalysisRun.init();
    const existing = await AnalysisRun.findOne(request);
    if (existing) return res.json(existing);
    const { id } = req.params;

    // Validate evidence ID
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid evidence ID",
      });
    }

    // Find evidence in MongoDB
    const evidence = await Evidence.findById(id);

    if (!evidence) {
      return res.status(404).json({
        message: "Evidence record not found",
      });
    }

    // Supported analysis file formats
    const allowedTypes = [".log", ".txt"];

    if (!allowedTypes.includes(evidence.type)) {
      return res.status(400).json({
        message: "Analysis currently supports LOG and TXT files only",
      });
    }

    // Check whether the stored file exists
    let fileBuffer;

    try {
      fileBuffer = await readEvidence(evidence);
    } catch (error) {
      if (error.code === "ENOENT") {
        await recordCustody(req,
          evidence,
          "EVIDENCE_MISSING",
          "Evidence file is missing from storage"
        );

        return res.status(404).json({
          message: "Evidence file is missing",
        });
      }

      throw error;
    }

    // Generate current SHA-256 hash
    const currentHash = crypto
      .createHash("sha256")
      .update(fileBuffer)
      .digest("hex");

    // Compare original and current hashes
    const isValid = currentHash === evidence.hash;

    const status = isValid ? "verified" : "failed";

    const message = isValid
      ? "Evidence integrity verified successfully"
      : "Evidence integrity check failed";

    // Save verification history
    const verification = await Verification.create({
      evidenceId: evidence._id,
      originalHash: evidence.hash,
      currentHash,
      status,
      message,
    });

    // Save Chain of Custody activity
    await recordCustody(req,
      evidence,
      isValid
        ? "INTEGRITY_VERIFIED"
        : "INTEGRITY_FAILED",
      message,
      currentHash
    );

    // Block analysis if evidence has been modified
    if (!isValid) {
      return res.status(409).json({
        status: "failed",
        message:
          "Analysis blocked because evidence integrity check failed",
        originalHash: evidence.hash,
        currentHash,
      });
    }

    // Convert verified evidence into text
    const content = new TextDecoder("utf-8", {
      fatal: true,
    });

    let evidenceText;

    try {
      evidenceText = content.decode(fileBuffer);
    } catch {
      return res.status(400).json({
        message: "Evidence must contain valid UTF-8 text",
      });
    }

    // Analyze evidence content
    const { statistics, suspiciousEvents, alerts, riskLevel, analyzedAt } = analyzeEvidence(evidenceText);
    const anomaly = detectAnomalies(evidenceText, statistics);
    const record = await AnalysisRun.create({
      ...request,
      caseId: evidence.caseId,
      verificationId: verification._id,
      originalHash: evidence.hash,
      currentHash,
      analyzerVersion: "rules-1",
      analyzedAt,
      statistics,
      suspiciousEvents: suspiciousEvents.slice(0, 5000).map(({ lineNumber, type, severity }) => ({ lineNumber, type, severity })),
      suspiciousEventCount: suspiciousEvents.length,
      alerts,
      riskLevel,
      anomaly,
    });
    try {
      await recordCustody(req, evidence, "ANALYSIS_COMPLETED", `Analysis run ${record.id}`, currentHash);
      if (anomaly.status === "scored" && anomaly.flagged) {
        await recordCustody(req, evidence, "ANOMALY_DETECTED", `Analysis run ${record.id}`, currentHash);
      }
    } catch {
      return res.json({ ...await AnalysisRun.findById(record.id).lean(), custodyWarning: "Analysis saved; custody recording incomplete" });
    }

    return res.json(await AnalysisRun.findById(record.id));

  } catch (error) {
    if (error.code === 11000) {
      const existing = await AnalysisRun.findOne(request);
      if (existing) return res.json(existing);
    }
    console.error("Evidence analysis error:", error.code || error.name);

    return res.status(500).json({
      status: "error",
      message: "Failed to analyze evidence",
    });
  }
});

// ==========================================
// END DIGITAL EVIDENCE ANALYSIS API
// ==========================================

app.get("/api/cases/:id/reports", requireCase, async (req, res) => {
  res.json(await Report.find({ caseId: req.investigation._id }).sort({ createdAt: -1 }).limit(100));
});

app.post("/api/cases/:id/reports", requireCase, async (req, res) => {
  const { evidenceId, runId } = req.body || {};
  if (!isValidObjectId(evidenceId) || (runId && !isValidObjectId(runId))) {
    return res.status(400).json({ message: "Select a valid evidence item and optional analysis" });
  }
  const evidence = await Evidence.findOne({ _id: evidenceId, caseId: req.investigation._id });
  if (!evidence) return res.sendStatus(404);
  const [checks, custody, run] = await Promise.all([
    Verification.find({ evidenceId }).sort({ verifiedAt: -1 }).limit(100),
    ChainOfCustody.find({ evidenceId }).sort({ timestamp: -1 }).limit(100),
    runId ? AnalysisRun.findOne({ _id: runId, caseId: evidence.caseId, evidenceId }) : null,
  ]);
  if (runId && !run) return res.sendStatus(404);
  const report = new Report({ caseId: evidence.caseId, generatedBy: req.user._id });
  const investigation = req.investigation;
  const lines = [
    `Report ID: ${report.id} | Generated UTC: ${new Date().toISOString()}`,
    `Investigator: ${req.user.email} (${req.user.role})`,
    `Case: ${investigation.caseNumber} - ${investigation.title}`,
    `Status: ${investigation.status}`, investigation.description.slice(0, 2000),
    `Evidence: ${evidence.name} (${evidence.type}, ${evidence.size} bytes) | ${evidence.id}`,
    `Original SHA-256: ${evidence.hash}`,
    `Last recorded SHA-256: ${checks[0]?.currentHash || "No verification recorded"}`,
    "", "Verification history (up to 100 latest checks)",
    ...checks.map(check => `${check.verifiedAt.toISOString()} ${check.status} SHA-256 ${check.currentHash}`),
    "", "Custody history (up to 100 latest events)",
    ...custody.map(event => `${event.timestamp.toISOString()} ${event.action} ${event.performedBy} ${event.details}`),
    "", "Analysis findings",
  ];
  if (run) {
    lines.push(`${run.analyzedAt.toISOString()} ${run.analyzerVersion} risk: ${run.riskLevel}`,
      ...Object.entries(run.statistics).map(([name, count]) => `${name}: ${count}`),
      ...run.alerts.map(alert => `${alert.severity}: ${alert.type} - ${alert.message}`),
      `Suspicious event references (up to 100 displayed of ${run.suspiciousEvents.length})`,
      ...run.suspiciousEvents.slice(0, 100).map(event => `Line ${event.lineNumber}: ${event.type} (${event.severity})`),
      `Anomaly model: ${run.anomaly?.version || "unavailable"}; status: ${run.anomaly?.status || "unavailable"}`);
    if (run.anomaly?.status === "scored") {
      lines.push(`Score: ${run.anomaly.score.toFixed(4)}; threshold: ${run.anomaly.threshold}; flagged: ${run.anomaly.flagged}`);
    }
  } else {
    lines.push("No saved analysis selected.");
  }
  lines.push("", "Limitations: History reflects saved records at generation time. The report did not rerun integrity verification.",
    "Rule indicators require investigator review. Synthetic model evaluation does not establish forensic accuracy.",
    "Custody is an application audit record and is subject to database administrator access.");
  report.pdf = forensicPdf(lines);
  report.digest = crypto.createHash("sha256").update(report.pdf).digest("hex");
  await report.save();
  const metadata = { _id: report._id, digest: report.digest, createdAt: report.createdAt };
  try {
    await recordCustody(req, evidence, "REPORT_GENERATED", `Report ${report.id} SHA-256 ${report.digest}`, evidence.hash);
  } catch {
    metadata.custodyWarning = "Report saved; custody recording incomplete";
  }
  res.status(201).json(metadata);
});

app.get("/api/cases/:id/reports/:reportId", requireCase, async (req, res) => {
  if (!isValidObjectId(req.params.reportId)) return res.sendStatus(400);
  const report = await Report.findOne({ _id: req.params.reportId, caseId: req.investigation._id }).select("+pdf");
  if (!report) return res.sendStatus(404);
  res.set("Cache-Control", "no-store").attachment(`ForenSight-${report.id}.pdf`).send(report.pdf);
});

app.use("/api", (req, res) => res.status(404).json({ message: "Unknown API endpoint" }));
if (process.env.SERVE_FRONTEND === "true") {
  const dist = path.join(__dirname, "..", "dist");
  app.use(express.static(dist));
  app.get("/{*path}", (req, res, next) => {
    if (path.extname(req.path) || !req.accepts("html")) return next();
    res.sendFile(path.join(dist, "index.html"));
  });
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status([400, 413].includes(error.status) ? error.status : 500)
    .json({ message: "Request could not be completed" });
});

// Start server
async function startServer() {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB Connected Successfully!");

    const host = process.env.FORENSIGHT_BIND_HOST || "0.0.0.0";
    app.listen(PORT, host, () => {
      console.log(`Server listening on ${host}:${PORT}`);
    });
  } catch (error) {
    console.error("MongoDB connection failed:", error.code || error.name);

    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
