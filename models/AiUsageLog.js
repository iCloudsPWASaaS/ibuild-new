const mongoose = require("mongoose");

const aiUsageLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserSubscription",
      required: true,
      index: true,
    },
    // OpenRouter generation id. It is the idempotency key for one billed request.
    generationId: {
      type: String,
      required: true,
      unique: true,
    },
    model: {
      type: String,
      default: "",
    },
    promptTokens: {
      type: Number,
      default: 0,
    },
    completionTokens: {
      type: Number,
      default: 0,
    },
    totalTokens: {
      type: Number,
      default: 0,
    },
    // OpenRouter cost in USD credits.
    cost: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["completed", "aborted", "unknown"],
      default: "completed",
    },
  },
  { timestamps: true }
);

aiUsageLogSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("AiUsageLog", aiUsageLogSchema);
