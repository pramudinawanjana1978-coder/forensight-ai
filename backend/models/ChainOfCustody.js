
const mongoose = require("mongoose");

const chainOfCustodySchema = new mongoose.Schema({
  evidenceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Evidence",
    required: true
  },

  caseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Case",
    required: true
  },

  action: {
    type: String,
    enum: [
      "EVIDENCE_UPLOADED",
      "HASH_GENERATED",
      "INTEGRITY_VERIFIED",
      "INTEGRITY_FAILED",
      "EVIDENCE_MISSING",
      "ANALYSIS_COMPLETED",
      "ANOMALY_DETECTED",
      "REPORT_GENERATED",
      "CUSTODY_HANDOFF"
    ],
    required: true
  },

  performedBy: {
    type: String,
    default: "Unauthenticated"
  },

  details: {
    type: String,
    required: true
  },

  hash: {
    type: String,
    default: ""
  },

  timestamp: {
    type: Date,
    default: Date.now
  }
});

chainOfCustodySchema.index({
  evidenceId: 1,
  timestamp: 1
});

module.exports = mongoose.model(
  "ChainOfCustody",
  chainOfCustodySchema
);
