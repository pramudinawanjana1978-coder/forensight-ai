
const mongoose = require("mongoose");

const evidenceSchema = new mongoose.Schema(
  {
    caseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Case",
      required: true,
    },
    name: { type: String, required: true },
    size: { type: Number, required: true },
    type: { type: String, required: true },
    hash: { type: String, required: true },
    storagePath: { type: String, required: true },
    managedUpload: { type: Boolean },
    uploadActor: { type: String, select: false },
    uploadAuditPending: { type: Boolean, select: false },
  },
  { timestamps: true }
);

evidenceSchema.index({ caseId: 1, hash: 1 }, {
  unique: true,
  partialFilterExpression: { managedUpload: true },
});

module.exports = mongoose.model("Evidence", evidenceSchema);
