const mongoose = require("mongoose");

const AgentTypeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    description: { type: String, trim: true, default: "" },
    iconName: { type: String, trim: true, default: "" },
    safetyNote: { type: String, trim: true, default: "" },
    order: { type: Number, default: 0 },
    examplePrompt: { type: String, trim: true, default: "" },
    exampleOutputs: { type: [String], default: [] },
    status: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AgentType", AgentTypeSchema);
