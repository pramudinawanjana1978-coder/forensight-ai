const mongoose = require("mongoose");
const { ObjectId, Mixed } = mongoose.Schema.Types;
const finding = new mongoose.Schema({
  lineNumber: Number, type: { type: String }, severity: String,
}, { _id: false });
const alert = new mongoose.Schema({
  type: { type: String }, severity: String, message: String,
}, { _id: false });

const analysisRun = new mongoose.Schema({
  evidenceId: { type: ObjectId, ref: "Evidence", required: true },
  caseId: { type: ObjectId, ref: "Case", required: true },
  verificationId: { type: ObjectId, ref: "Verification", required: true },
  initiatedBy: { type: ObjectId, ref: "User", required: true },
  requestKey: { type: String, required: true, select: false },
  originalHash: { type: String, required: true },
  currentHash: { type: String, required: true },
  analyzerVersion: { type: String, required: true },
  analyzedAt: { type: Date, required: true },
  statistics: { type: Mixed, required: true },
  suspiciousEvents: [finding],
  suspiciousEventCount: Number,
  alerts: [alert],
  riskLevel: { type: String, enum: ["Low", "Medium", "High"], required: true },
  anomaly: Mixed,
}, { timestamps: true });

analysisRun.index({ evidenceId: 1, initiatedBy: 1, requestKey: 1 }, { unique: true });
analysisRun.index({ evidenceId: 1, analyzedAt: -1, _id: -1 });
module.exports = mongoose.model("AnalysisRun", analysisRun);
