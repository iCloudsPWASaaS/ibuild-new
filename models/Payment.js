const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    gateway: { type: String, required: true }, // Razorpay / Stripe / PayPal
    transactionId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "USD" },
    type: { type: String, enum: ["plan", "ai_topup"], default: "plan" },
    mode: { type: String, enum: ["payment", "subscription"], default: "payment" },
    aiCreditUsd: { type: Number, default: 0 },
    stripeCustomerId: { type: String, default: null },
    stripeSubscriptionId: { type: String, default: null },
    creditedAt: { type: Date, default: null },

    
     totals: {
      totalAmount: { type: Number }, 
      totalCharge: { type: Number } 
    },

    status: {
      type: String,
      enum: ["open", "success", "failed"],
      default: ""
    },
    

    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true
    },

    billingType: {
      type: String,
      enum: ["monthly", "yearly"],
      required: true
    },
    invoiceUrl: { type: String },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Payment", paymentSchema);
