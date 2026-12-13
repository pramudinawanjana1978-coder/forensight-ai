const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;
module.exports = mongoose.model("Report", new mongoose.Schema({
  caseId: { type: ObjectId, ref: "Case", required: true, index: true },
  generatedBy: { type: ObjectId, ref: "User", required: true },
  digest: { type: String, required: true },
  pdf: { type: Buffer, required: true, select: false },
}, { timestamps: true }));
