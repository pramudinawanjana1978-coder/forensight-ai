
const mongoose = require("mongoose");

const verificationSchema = new mongoose.Schema({
  evidenceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Evidence",
    required: true,
  },

  originalHash: {
    type: String,
    required: true,
  },

  currentHash: {
    type: String,
    required: true,
  },

  status: {
    type: String,
    enum: ["verified", "failed"],
    required: true,
  },

  message: {
    type: String,
    default: "",
  },

  verifiedAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model(
  "Verification",
  verificationSchema
);
