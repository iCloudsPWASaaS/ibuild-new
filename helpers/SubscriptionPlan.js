const PRICING = require("../config/aimodelpricing.json");

function getFinalPrice(plan, billingType = "monthly") {
  const price = Number((billingType === "yearly" ? plan?.yearlyPrice : plan?.monthlyPrice) || 0);
  const discount = Number((billingType === "yearly" ? plan?.yearlyDiscount : plan?.monthlyDiscount) || 0);
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (!Number.isFinite(discount) || discount <= 0) return price;
  return Math.max(0, Math.round(price - (price * discount) / 100));
}

function getAiAllowanceUsd(plan, billingType = "monthly") {
  return Number((getFinalPrice(plan, billingType) * 0.8).toFixed(2));
}

function estimateCostFromUsage(usage, model = "") {
  if (!usage) return 0;
  const rates = PRICING[model] || PRICING.default || {};
  const promptTokens = Number(usage.promptTokens || 0);
  const completionTokens = Number(usage.completionTokens || 0);
  const promptRate = Number(rates.promptPer1k || 0);
  const completionRate = Number(rates.completionPer1k || 0);
  if (!Number.isFinite(promptTokens) || !Number.isFinite(completionTokens)) return 0;
  return Number(
    ((promptTokens / 1000) * promptRate + (completionTokens / 1000) * completionRate).toFixed(6)
  );
}

function createFreshAiUsage(previous, billingType = "monthly") {
  const now = new Date();
  const isYearly = billingType === "yearly";
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cost: 0,
    planSpend: 0,
    topupSpend: 0,
    topupCredit: Number(previous?.topupCredit || 0),
    requests: 0,
    lastUsedAt: previous?.lastUsedAt || null,
    periodStart: isYearly
      ? new Date(now.getFullYear(), 0, 1)
      : new Date(now.getFullYear(), now.getMonth(), 1),
    periodEnd: isYearly
      ? new Date(now.getFullYear() + 1, 0, 1)
      : new Date(now.getFullYear(), now.getMonth() + 1, 1),
  };
}

module.exports = {
  getFinalPrice,
  getAiAllowanceUsd,
  estimateCostFromUsage,
  createFreshAiUsage,
};
