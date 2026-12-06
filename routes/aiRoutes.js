const express = require("express");
const verifyToken = require("../middewares/jwtverify");
const UserSubscription = require("../models/UserSubscription");
const AiUsageLog = require("../models/AiUsageLog");
const Setting = require("../models/Setting");
const {
  getAiAllowanceUsd,
  getCurrencyToUsdRate,
  estimateCostFromUsage,
  createFreshAiUsage,
} = require("../helpers/SubscriptionPlan");


const router = express.Router();

const OPENROUTER_URL = "https://openrouter.ai/api/v1";
const RETRY_ATTEMPTS = 5;
const RETRY_DELAY_MS = 1000;

router.use(verifyToken);
router.use(proxy);

async function proxy(req, res) {
  const openRouterKey = process.env.OPENROUTER_KEY;
  if (!openRouterKey) {
    res.status(503).json({ success: false, message: "OpenRouter is not configured" });
    return;
  }

  const path = req.originalUrl.slice(req.baseUrl.length).split("?")[0] || "/";
  if (req.method !== "POST" || path !== "/chat/completions") {
    res.status(404).json({ success: false, message: "Not found" });
    return;
  }

  const subscription = await UserSubscription.findOne({
    userId: req.user._id,
    status: "active",
  }).populate(
    "planId",
    "name monthlyPrice yearlyPrice monthlyDiscount yearlyDiscount aiAllowancePercentMonthly aiAllowancePercentYearly isFree"
  );
  if (!subscription) {
    res.status(403).json({ success: false, message: "No active subscription" });
    return;
  }
  if (!subscription.isFree && subscription.endDate && subscription.endDate < new Date()) {
    subscription.status = "expired";
    await subscription.save();
    res.status(403).json({ success: false, message: "Subscription expired" });
    return;
  }
  if (subscription.isFree || subscription.planId?.isFree) {
    res.status(403).json({ success: false, message: "OpenRouter models are available on paid plans only." });
    return;
  }

  await ensureAiPeriod(subscription);

  const setting = await Setting.findOne({}, { currencyToUsdRate: 1 }).lean();
  const currencyToUsdRate = getCurrencyToUsdRate(setting);

  // 0 means unlimited, matching the website and storage limit semantics.
  const isYearly = subscription.billingType === "yearly";
  const costLimit = getAiAllowanceUsd(subscription.planId, subscription.billingType, currencyToUsdRate);
  const aiCost = Number(subscription.aiUsage?.cost || 0);
  const planSpend = Number(subscription.aiUsage?.planSpend ?? aiCost);
  const topupCredit = Number(subscription.aiUsage?.topupCredit || 0);
  if (costLimit > 0 && planSpend >= costLimit && topupCredit <= 0) {
    res.status(402).json({
      success: false,
      code: "AI_QUOTA_EXCEEDED",
      message: `Your ${isYearly ? "yearly" : "monthly"} AI limit is reached. Buy more AI usage to continue.`,
      usage: { costUsd: aiCost, planSpendUsd: planSpend, topupCreditUsd: topupCredit },
      limitUsd: costLimit,
      resetAt: subscription.aiUsage?.periodEnd || null,
    });
    return;
  }

  const controller = new AbortController();
  let clientClosed = false;
  res.on("close", () => {
    if (res.writableEnded) return;
    clientClosed = true;
    controller.abort();
  });

  let upstream;
  try {
    upstream = await fetch(`${OPENROUTER_URL}${path}`, {
      method: req.method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${openRouterKey}`,
        "http-referer": "https://builder.iclouds.co.uk",
        "x-title": "IClouds AI",
      },
      body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(req.body ?? {}),
      signal: controller.signal,
    });
  } catch (error) {
    if (clientClosed) return;
    res.status(502).json({ success: false, message: "OpenRouter request failed" });
    return;
  }

  res.status(upstream.status);
  res.setHeader("content-type", upstream.headers.get("content-type") || "application/json");
  res.setHeader("cache-control", "no-cache, no-transform");
  res.setHeader("x-accel-buffering", "no");

  const model = typeof req.body?.model === "string" ? req.body.model : "";
  const result = { generationId: "", usage: undefined, status: "completed" };

  if (!upstream.body) {
    res.end();
    await recordUsage(subscription, model, result, currencyToUsdRate);
    return;
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded && !clientClosed) {
        try {
          res.write(value);
        } catch {
          clientClosed = true;
          controller.abort();
        }
      }

      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        try {
          const parsed = JSON.parse(data);
          if (!result.generationId && typeof parsed.id === "string") result.generationId = parsed.id;
          if (parsed.usage) result.usage = parsed.usage;
        } catch {
          // Partial or non-JSON SSE line; the next chunk completes it.
        }
      }
    }
  } catch (error) {
    result.status = clientClosed ? "aborted" : "unknown";
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Already released by the abort path.
    }
    try {
      if (!res.writableEnded) res.end();
    } catch {
      // The client is already gone; recording below still runs.
    }
  }

  await recordUsage(subscription, model, result, currencyToUsdRate);
}

async function ensureAiPeriod(subscription) {
  const now = new Date();
  const isYearly = subscription.billingType === "yearly";
  const current = subscription.aiUsage || {};
  const start = current.periodStart ? new Date(current.periodStart) : null;
  const samePeriod = start && (isYearly
    ? start.getFullYear() === now.getFullYear()
    : start.getMonth() === now.getMonth() && start.getFullYear() === now.getFullYear());
  if (samePeriod) {
    if (!current.periodEnd) {
      subscription.aiUsage.periodEnd = isYearly
        ? new Date(now.getFullYear() + 1, 0, 1)
        : new Date(now.getFullYear(), now.getMonth() + 1, 1);
      await subscription.save();
    }
    return;
  }

  subscription.aiUsage = createFreshAiUsage(current, subscription.billingType);
  await subscription.save();
}

async function recordUsage(subscription, model, result, currencyToUsdRate = 1) {
  try {
    const generation = result.generationId ? await lookupGeneration(result.generationId) : undefined;
    const usage = normalizeUsage(generation, model) ?? normalizeUsage(result.usage, model);

    if (!usage) return;

    const costLimit = getAiAllowanceUsd(subscription.planId, subscription.billingType, currencyToUsdRate);
    const currentPlanSpend = Number(subscription.aiUsage?.planSpend ?? subscription.aiUsage?.cost ?? 0);
    const currentTopupCredit = Number(subscription.aiUsage?.topupCredit || 0);
    const remainingPlan = costLimit === 0 ? usage.cost : Math.max(0, costLimit - currentPlanSpend);
    const fromPlan = Math.min(usage.cost, remainingPlan);
    const fromTopup = Math.min(Math.max(0, usage.cost - fromPlan), currentTopupCredit);

    const generationId =
      result.generationId || `unknown-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const inserted = await AiUsageLog.updateOne(
      { generationId },
      {
        $setOnInsert: {
          userId: subscription.userId,
          subscriptionId: subscription._id,
          generationId,
          model,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          cost: usage.cost,
          status: result.status,
        },
      },
      { upsert: true }
    );

    // The unique generation id means a retried lookup cannot double-charge the counters.
    if (!inserted.upsertedCount) return;

    await UserSubscription.updateOne(
      { _id: subscription._id },
      {
        $inc: {
          "aiUsage.promptTokens": usage.promptTokens,
          "aiUsage.completionTokens": usage.completionTokens,
          "aiUsage.totalTokens": usage.totalTokens,
          "aiUsage.cost": usage.cost,
          "aiUsage.planSpend": fromPlan,
          "aiUsage.topupSpend": fromTopup,
          "aiUsage.topupCredit": -fromTopup,
          "aiUsage.requests": 1,
        },
        $set: { "aiUsage.lastUsedAt": new Date() },
        $setOnInsert: { "aiUsage.periodStart": new Date() },
      }
    );
  } catch (error) {
    console.error("AI usage recording failed:", error);
  }
}

async function lookupGeneration(generationId) {
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(
        `${OPENROUTER_URL}/generation?id=${encodeURIComponent(generationId)}`,
        { headers: { authorization: `Bearer ${process.env.OPENROUTER_KEY}` } }
      );
      if (response.ok) {
        const body = await response.json();
        if (body && body.data) return body.data;
      }
    } catch {
      // Retry; the generation record may not be visible yet.
    }
    if (attempt < RETRY_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
  return undefined;
}

function normalizeUsage(usage, model) {
  if (!usage) return undefined;
  const promptTokens = toNumber(usage.tokens_prompt ?? usage.prompt_tokens ?? usage.native_tokens_prompt);
  const completionTokens = toNumber(
    usage.tokens_completion ?? usage.completion_tokens ?? usage.native_tokens_completion
  );
  const reportedCost = toNumber(usage.total_cost ?? usage.cost);
  const cost = reportedCost > 0
    ? reportedCost
    : estimateCostFromUsage({ promptTokens, completionTokens }, model);
  return {
    promptTokens,
    completionTokens,
    totalTokens: toNumber(usage.total_tokens ?? promptTokens + completionTokens),
    cost,
  };
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

module.exports = router;


