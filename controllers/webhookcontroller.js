const getStripe = require("../config/stripe");
const Payment = require("../models/Payment");
const config = require("../config/payhere");
const UserSubscription = require("../models/UserSubscription");
const PricingPlan = require("../models/SubscriptionPlan");
const Notification = require('../models/Notification')
const moment = require("moment");
const generatePDF = require("../helpers/GeneratePDF");
const User = require("../models/User");
const crypto = require("crypto");
const sendTemplateEmail = require("../helpers/SendResetLink");
const Setting = require('../models/Setting')
const UserActivity = require("../models/UserActivity");
const gateway = require("../config/braintree");
const { getFinalPrice, createFreshAiUsage } = require("../helpers/SubscriptionPlan");

async function storeUserSubDetails(transactionId, options = {}) {
  const payment = await Payment.findOne({ transactionId });
  if (!payment) return;
  if (payment.status === "success" && !options.force) return;

  let user = null;
  if (payment.userId) {
    const dbUser = await User.findById(payment.userId);
    if (dbUser) {
      user = {
        email: dbUser.email || "",
        firstName: dbUser.firstName || "",
        lastName: dbUser.lastName || "",
        emailNotifications: dbUser.emailNotifications
      };
    }
  }

  const settings = await Setting.findOne({});
  const currencySymbol = settings?.currencySymbol;

  if (payment.type === "ai_topup") {
    if (payment.creditedAt) return;
    const subscription = await UserSubscription.findOne({
      userId: payment.userId,
      status: "active"
    }).sort({ createdAt: -1 });
    if (!subscription) {
      payment.status = "failed";
      await payment.save();
      return;
    }
    subscription.aiUsage = subscription.aiUsage || {};
    subscription.aiUsage.topupCredit =
      Number(subscription.aiUsage.topupCredit || 0) + Number(payment.aiCreditUsd || 0);
    await subscription.save();

    payment.status = "success";
    payment.creditedAt = new Date();
    await payment.save();

    await Notification.create({
      userId: payment.userId || null,
      subject: "AI Usage Added",
      message: `$${Number(payment.aiCreditUsd || 0).toFixed(2)} of AI usage was added to your account.`,
    });

    await UserActivity.create({
      userId: payment.userId,
      action: `AI usage top-up of $${Number(payment.aiCreditUsd || 0).toFixed(2)} added.`,
      target: "AI Usage",
      atypes: "ai_topup",
    });

    const topupPdfData = {
      WebData: [
        {
          "Method": payment.gateway || "-",
          "Transaction ID": payment.transactionId || "-",
          "Username": user
            ? `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Unknown"
            : "Unknown",
          "Email": user?.email || "-",
          "Product / Plan": "AI Usage Top-up",
          "AI Credit": `$${Number(payment.aiCreditUsd || 0).toFixed(2)}`,
          "Amount": payment.amount != null
            ? `${currencySymbol} ${payment.amount.toFixed(2)} ${payment.currency}`
            : "-",
          "Total Amount": payment.totals?.totalAmount != null
            ? `${currencySymbol} ${payment.totals.totalAmount.toFixed(2)} ${payment.currency}`
            : "-",
          "Status": payment.status || "-",
          "Created At": payment.createdAt
            ? new Date(payment.createdAt).toLocaleString()
            : "-"
        }
      ]
    };
    const topupPdfPath = await generatePDF(topupPdfData, "AI USAGE INVOICE", "AI_Usage_Invoice");
    payment.invoiceUrl = topupPdfPath;
    await payment.save();

    if (user?.email && user?.emailNotifications === 1) {
      try {
        await sendTemplateEmail("ai_topup_success", user.email, {
          firstName: user.firstName,
          site_name: settings?.companyName,
          credit: `$${Number(payment.aiCreditUsd || 0).toFixed(2)}`,
          amount: `${currencySymbol} ${payment.totals?.totalAmount ?? payment.amount} ${payment.currency}`,
          site_logo: settings?.logo ? process.env.BASE_URL + settings.logo : "",
          invoice_url: payment.invoiceUrl ? process.env.BASE_URL + payment.invoiceUrl : ""
        });
      } catch (mailErr) {
        console.error("AI top-up email failed:", mailErr.message);
      }
    }
    return;
  }

  payment.status = "success";
  if (payment.gateway === "stripe") {
    payment.stripeCustomerId = options.stripeCustomerId || payment.stripeCustomerId || null;
    payment.stripeSubscriptionId = options.stripeSubscriptionId || payment.stripeSubscriptionId || null;
    if (options.invoiceUrl) payment.invoiceUrl = options.invoiceUrl;
  }
  await payment.save();

  if (payment) {
    let plan = null;
    plan = await PricingPlan.findById(payment.productId);

    if (!plan) {
      return;
    }

        const startDate = new Date();
        let endDate = new Date();

        if (payment.billingType === "monthly") {
          endDate.setMonth(endDate.getMonth() + 1);
        } else if (payment.billingType === "yearly") {
          endDate.setFullYear(endDate.getFullYear() + 1);
        }
        if (options.endDate) endDate = new Date(options.endDate);
        const totalWebsite = payment.billingType === "monthly" ? plan.monthlyWebsiteLimit : plan.yearlyWebsiteLimit;
        // const totalPageLimite = plan.maxPages
        // const totalSectionLimite = plan.maxSectionsPerPage

        const lastActiveSubscription = await UserSubscription.findOne({
          userId: payment.userId,
          status: "active"
        }).sort({ createdAt: -1 });

        if (lastActiveSubscription) {
          lastActiveSubscription.status = "expired";
          lastActiveSubscription.endDate = startDate;
          lastActiveSubscription.expiredAt = startDate;
          await lastActiveSubscription.save();
        }

        // Upsert UserSubscription
        const newSub = await UserSubscription.create({
          userId: payment.userId,
          planId: payment.productId,
          billingType: payment.billingType,
          totalWebsite,
          websiteCreated: 0,
          storageUsage: lastActiveSubscription?.storageUsage || 0,
          aiUsage: createFreshAiUsage(lastActiveSubscription?.aiUsage, payment.billingType),
          // features:plan?.features,
          // totalPageLimite,
          // totalSectionLimite,
          startDate,
          endDate,
          status: "active",
          gateway: payment.gateway || null,
          stripeCustomerId: payment.stripeCustomerId || lastActiveSubscription?.stripeCustomerId || null,
          stripeSubscriptionId: payment.stripeSubscriptionId || null,
          cancelAtPeriodEnd: Boolean(options.cancelAtPeriodEnd),
        });
        

        await Notification.create({
          userId: payment.userId || null,
          subject: "Payment Successful",
          message: `Payment received from ${user.firstName}.`,
        });

        await UserActivity.create({
            userId: payment.userId,
            action: `${plan.name} plan activated. Enjoy your new limits!`,
            target: plan.name,
            atypes: "plan_active",
          });

        const settings = await Setting.findOne({});
        const currencySymbol = settings?.currencySymbol;
        const shortTransactionId = payment.transactionId
          ? `${payment.transactionId.slice(0, 6)}...${payment.transactionId.slice(-4)}`
          : "-";
        const pdfData = {
          WebData: [
            {
              "Method": payment.gateway || "-",

              "Transaction ID": shortTransactionId,

              "Username": user
                ? `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Unknown"
                : "Unknown",

              "Email": user?.email || "-",

              "Product / Plan": plan?.name || "-",

              "Billing Type": payment.billingType || "-",

              // Base Amount
              "Amount": payment.amount != null
                ? `${currencySymbol} ${payment.amount?.toFixed(2)} ${payment.currency}`
                : "-",

              // Charge
              "Charge": payment.totals?.totalCharge != null
                ? `${currencySymbol} ${payment.totals.totalCharge?.toFixed(2)} ${payment.currency}`
                : `${currencySymbol} 0 ${payment.currency}`,

              // Final Total
              "Total Amount": payment.totals?.totalAmount != null
                ? `${currencySymbol} ${payment.totals.totalAmount?.toFixed(2)} ${payment.currency}`
                : payment.amount != null
                  ? `${currencySymbol} ${payment.amount?.toFixed(2)} ${payment.currency}`
                  : "-",

              // "Features": newSub.features || "",
               [
                payment.billingType === "monthly"
                  ? "Website per Month"
                  : "Website per Year"
              ]: newSub.totalWebsite == 0 ? "Unlimited" :newSub.totalWebsite,
              // [
              //   payment.billingType === "monthly"
              //     ? "Monthly Pages Limit"
              //     : "Yearly Pages Limit"
              // ]: newSub.totalPageLimite == 0 ? "Unlimited" : newSub.totalPageLimite,

              // [
              //   payment.billingType === "monthly"
              //     ? "Monthly Section Limit Per Page"
              //     : "Yearly Section Limit Per Page"
              // ]: newSub.totalSectionLimite == 0 ? "Unlimited" :  newSub.totalSectionLimite,

              "Status": payment.status || "-",

              "Created At": payment.createdAt
                ? new Date(payment.createdAt).toLocaleString()
                : "-",

              "Expire date": newSub.endDate
                ? new Date(newSub.endDate).toLocaleString()
                : "-"
            }
          ]
        };

        const pdfPath = await generatePDF(pdfData, "PAYMENT INVOICE", "Payment_Invoice");

        // Update Payment with invoice URL
        payment.invoiceUrl = pdfPath;
        await payment.save();

      

      if (user?.email && user?.emailNotifications === 1) {
    
        const setting = await Setting.findOne({});
        
            const emailVars = {
              firstName: user.firstName,
              site_name: setting?.companyName,
              plan_name: plan.name,
              billingType: plan.billingType,
              amount: `${currencySymbol} ${payment.totals.totalAmount} ${payment.currency}`,
              site_logo:setting?.logo ? process.env.BASE_URL+setting?.logo : "",
              invoice_url:payment.invoiceUrl ? process.env.BASE_URL+payment.invoiceUrl : ""
            };
        

        try {
          await sendTemplateEmail(
            options.renewal ? "subscription_renewal" : "subscription_success",
            user.email,
            emailVars
          );
        } catch (mailErr) {
          console.error("Subscription email failed:", mailErr.message);
        }
      }
      }
}

async function handleStripeRenewal(invoice) {
  const stripeSubscriptionId = invoice.subscription;
  if (!stripeSubscriptionId) return;
  const existingPayment = await Payment.findOne({ transactionId: invoice.id });
  if (existingPayment?.status === "success") return;

  const currentSub = await UserSubscription.findOne({ stripeSubscriptionId }).sort({ createdAt: -1 });
  if (!currentSub) return;
  const plan = await PricingPlan.findById(currentSub.planId);
  if (!plan) return;

  const amount = getFinalPrice(plan, currentSub.billingType);
  const totalAmount = Number(invoice.amount_paid || 0) / 100;
  const periodEnd = invoice.lines?.data?.[0]?.period?.end
    ? new Date(invoice.lines.data[0].period.end * 1000)
    : new Date(Date.now() + (currentSub.billingType === "yearly" ? 365 : 30) * 86400000);
  const alreadyRenewed = currentSub.endDate && new Date(currentSub.endDate) >= periodEnd;

  const payment = await Payment.findOneAndUpdate(
    { transactionId: invoice.id },
    {
      $setOnInsert: {
        gateway: "stripe",
        userId: currentSub.userId,
        amount,
        currency: (invoice.currency || "usd").toUpperCase(),
        type: "plan",
        mode: "subscription",
        productId: currentSub.planId,
        billingType: currentSub.billingType,
        stripeCustomerId: currentSub.stripeCustomerId || invoice.customer || null,
        stripeSubscriptionId,
        totals: {
          totalAmount,
          totalCharge: Math.max(0, Number((totalAmount - amount).toFixed(2))),
        },
        status: "success",
        invoiceUrl: invoice.hosted_invoice_url || null,
      },
    },
    { upsert: true, new: true }
  );
  if (payment.status !== "success") {
    payment.status = "success";
    await payment.save();
  }
  if (alreadyRenewed) return;

  await storeUserSubDetails(invoice.id, {
    force: true,
    renewal: true,
    stripeCustomerId: currentSub.stripeCustomerId || invoice.customer,
    stripeSubscriptionId,
    invoiceUrl: invoice.hosted_invoice_url,
    endDate: periodEnd,
    cancelAtPeriodEnd: currentSub.cancelAtPeriodEnd,
  });
}

async function handleStripePaymentFailed(invoice) {
  const stripeSubscriptionId = invoice.subscription;
  if (!stripeSubscriptionId) return;
  const currentSub = await UserSubscription.findOne({ stripeSubscriptionId }).sort({ createdAt: -1 });
  if (!currentSub) return;

  const payment = await Payment.findOneAndUpdate(
    { transactionId: invoice.id },
    {
      $setOnInsert: {
        gateway: "stripe",
        userId: currentSub.userId,
        amount: Number(invoice.amount_due || 0) / 100,
        currency: (invoice.currency || "usd").toUpperCase(),
        type: "plan",
        mode: "subscription",
        productId: currentSub.planId,
        billingType: currentSub.billingType,
        stripeCustomerId: currentSub.stripeCustomerId || invoice.customer || null,
        stripeSubscriptionId,
        status: "failed",
        invoiceUrl: invoice.hosted_invoice_url || null,
      },
    },
    { upsert: true, new: true }
  );
  if (payment.status === "failed") return;
  payment.status = "failed";
  await payment.save();

  const dbUser = await User.findById(currentSub.userId).select("firstName");
  await Notification.create({
    userId: currentSub.userId,
    subject: "Renewal Payment Failed",
    message: `Renewal payment failed for ${dbUser?.firstName || "your account"}. Stripe will retry automatically.`,
  });
}

//stripe webhook
module.exports.handleWebhook = async (req, res) => {

  const { stripe, webhookSecret } = await getStripe();
  const sig = req.headers["stripe-signature"];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret.trim());
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    // -------------------------------
    // Payment Success
    // -------------------------------
    
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      if (session.mode === "subscription" && session.subscription) {
        const stripeSubscription = await stripe.subscriptions.retrieve(session.subscription);
        const periodEnd = stripeSubscription.current_period_end
          ? new Date(stripeSubscription.current_period_end * 1000)
          : null;
        const alreadyHandled = periodEnd && await UserSubscription.findOne({
          stripeSubscriptionId: session.subscription,
          status: "active",
          endDate: { $gte: periodEnd },
        });
        if (alreadyHandled) {
          const payment = await Payment.findOne({ transactionId: session.id });
          if (payment && payment.status !== "success") {
            payment.status = "success";
            payment.stripeCustomerId = session.customer || payment.stripeCustomerId;
            payment.stripeSubscriptionId = session.subscription;
            await payment.save();
          }
        } else {
          await storeUserSubDetails(session.id, {
            stripeCustomerId: session.customer,
            stripeSubscriptionId: session.subscription,
            endDate: periodEnd || undefined,
            cancelAtPeriodEnd: Boolean(stripeSubscription.cancel_at_period_end),
          });
        }
      } else {
        await storeUserSubDetails(session.id);
      }
    }
    if (event.type === "invoice.paid") {
      await handleStripeRenewal(event.data.object);
    }
    if (event.type === "invoice.payment_failed") {
      await handleStripePaymentFailed(event.data.object);
    }
    if (event.type === "customer.subscription.updated") {
      const stripeSubscription = event.data.object;
      await UserSubscription.updateMany(
        { stripeSubscriptionId: stripeSubscription.id },
        {
          cancelAtPeriodEnd: Boolean(stripeSubscription.cancel_at_period_end),
          stripeCustomerId: stripeSubscription.customer || null,
        }
      );
    }
    if (event.type === "customer.subscription.deleted") {
      const stripeSubscription = event.data.object;
      await UserSubscription.updateMany(
        { stripeSubscriptionId: stripeSubscription.id, status: "active" },
        { status: "expired", expiredAt: new Date() }
      );
    }
    // ------------------------------------------------
    // PAYMENT FAILED 
    // ------------------------------------------------
    if (
      event.type === "payment_intent.payment_failed" ||
      event.type === "charge.failed"
    ) {
      let paymentIntentId = null;

      if (event.type === "payment_intent.payment_failed") {
        paymentIntentId = event.data.object.id;
      }

      if (event.type === "charge.failed") {
        paymentIntentId = event.data.object.payment_intent;
      }

      if (paymentIntentId) {
        const sessions = await stripe.checkout.sessions.list({
          payment_intent: paymentIntentId,
          limit: 1,
        });

        if (sessions.data.length) {
          const payment = await Payment.findOne({ transactionId: sessions.data[0].id });

          //  already failed hai toh kuch mat karo
          if (payment && payment.status === "failed") {
            return;
          }
          const updatedPayment = await Payment.findOneAndUpdate(
            { transactionId: sessions.data[0].id },
            { status: "failed", statusTimeAgo: "just now" }
          );

          if (updatedPayment && updatedPayment.userId) {
            const dbUser = await User.findById(updatedPayment.userId).select("firstName");
            await Notification.create({
              userId: updatedPayment.userId,
              subject: "Payment Failed",
              message: `Payment attempt failed for ${dbUser.firstName}.`,
            });
          }

        }
      }
    }
    // Respond to Stripe
    res.json({ received: true });
  } catch (err) {
    console.error("Webhook processing error:", err);
    res.status(500).send("Webhook processing error");
  }
};

//paypal webhook
module.exports.paypalWebhook = async (req, res) => {
  try {
    const headers = req.headers;
    const event = JSON.parse(req.body.toString());

    // ------------------------------------------------
    // BASIC VALIDATION (production me PayPal SDK se verify hota hai)
    // ------------------------------------------------
    if (!headers["paypal-transmission-id"]) {
      console.error("Invalid PayPal webhook");
      return res.status(400).send("Invalid webhook");
    }

    // =================================================
    // PAYMENT SUCCESS
    // =================================================
    if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
      const orderId = event.resource.id;
       await storeUserSubDetails(orderId);
    }

    // =================================================
    // PAYMENT FAILED
    // =================================================
    if (
      event.event_type === "CHECKOUT.ORDER.DENIED" ||
      event.event_type === "PAYMENT.CAPTURE.DENIED"
    ) {
      const orderId = event.resource.id;

      const payment = await Payment.findOne({
        transactionId: orderId
      });

      if (!payment) {
        console.error("Failed PayPal payment not found:", orderId);
        return res.json({ received: true });
      }

      // already failed
      if (payment.status === "failed") {
        return res.json({ received: true });
      }

      // update status
      payment.status = "failed";
      payment.statusTimeAgo = "just now";
      await payment.save();

      // Failed notification
      if (payment.userId) {
        await Notification.create({
          userId: payment.userId,
          subject: "Payment Failed",
          message: "Your payment has failed. Please try again.",
        });
      }

    }

    // =================================================
    res.json({ received: true });

  } catch (err) {
    console.error("PayPal webhook error:", err);
    res.status(500).json({ success: false });
  }
};

//paypal webhook
module.exports.braintreeWebhook = async (req, res) => {
  try {
        const btSignature = req.body.bt_signature;
  const btPayload = req.body.bt_payload;
    const gateways = await gateway();

 const webhookNotification = await gateways.webhookNotification.parse(btSignature, btPayload);

    const kind = webhookNotification.kind;

  // =================================================
    // PAYMENT SUCCESS
    // =================================================
  
    if (kind === "transaction_settled") {
      const transaction = webhookNotification.transaction;

        const orderId = transaction.id;
       await storeUserSubDetails(orderId);
      
    }




    // =================================================
    // PAYMENT FAILED
    // =================================================

    if (kind === "transaction_settlement_declined") {
      const transaction = webhookNotification.transaction;

        const orderId = transaction;

      const payment = await Payment.findOne({
        transactionId: orderId
      });

      if (!payment) {
        console.error("Failed PayPal payment not found:", orderId);
        return res.json({ received: true });
      }

      // already failed
      if (payment.status === "failed") {
        return res.json({ received: true });
      }

      // update status
      payment.status = "failed";
      payment.statusTimeAgo = "just now";
      await payment.save();

      // Failed notification
      if (payment.userId) {
        await Notification.create({
          userId: payment.userId,
          subject: "Payment Failed",
          message: "Your payment has failed. Please try again.",
        });
      }

    }
    // =================================================
    res.json({ received: true });

  } catch (err) {
    console.error("PayPal webhook error:", err);
    res.status(500).json({ success: false });
  }
};
//razorpay webhook
module.exports.razorpayWebhook = async (req, res) => {
  try {
    // -------------------------------
    // Verify Signature
    // -------------------------------
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];

    const body = req.body.toString();

    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(body)
      .digest("hex");

    if (expectedSignature !== signature) {
      console.error("Invalid Razorpay Signature");
      return res.status(400).json({ success: false });
    }

    const event = JSON.parse(body);

    // =====================================
    // PAYMENT SUCCESS
    // =====================================
    if (event.event === "payment.captured") {
      const paymentEntity = event.payload.payment.entity;

      const orderId = paymentEntity.order_id;
       await storeUserSubDetails(orderId);
    }

    // =====================================
    // PAYMENT FAILED
    // =====================================
    if (event.event === "payment.failed") {
      const paymentEntity = event.payload.payment.entity;
      const orderId = paymentEntity.order_id;

      const payment = await Payment.findOne({ transactionId: orderId });

      if (!payment) {
        console.error("Failed payment not found:", orderId);
        return res.json({ received: true });
      }

      //  already failed
      if (payment.status === "failed") {
        return res.json({ received: true });
      }

      //  update status
      payment.status = "failed";
      payment.statusTimeAgo = "just now";
      await payment.save();

      //  Failed notification
      if (payment.userId) {
        await Notification.create({
          userId: payment.userId,
          subject: "Payment Failed",
          message: "Your payment has failed. Please try again.",
        });
      }

    }
    res.json({ received: true });

  } catch (err) {
    console.error("Razorpay webhook error:", err);
    res.status(500).json({ success: false });
  }
};
// payhere webhook
module.exports.payhereWebhook = async (req, res) => {
  try {
    const data = req.body;

    // ---------------------------------
    // Verify hash / signature
    // ---------------------------------
    const hashString = `${data.merchant_id}${data.order_id}${data.amount}${data.currency}${config.secret}`;
    const expectedHash = crypto.createHash("md5").update(hashString).digest("hex");

    if (expectedHash !== data.hash) {
      return res.status(400).send("Invalid signature");
    }
    // ---------------------------------
    // Update Payment
    // ---------------------------------

           await storeUserSubDetails(data.order_id);
    // =================================================
    // PAYMENT FAILED
    // =================================================
    if (data.status !== "2") {
    const payment = await Payment.findOneAndUpdate(
      {
        transactionId: data.order_id
      });

    if (!payment) {
      console.error("Payment not found:", data.order_id);
      return res.send("OK");
    }
      // already failed
      if (payment.status !== "failed") {
        payment.status = "failed";
        payment.statusTimeAgo = "just now";
        await payment.save();

        if (payment.userId) {
          await Notification.create({
            userId: payment.userId,
            subject: "Payment Failed",
            message: "Your payment has failed. Please try again.",
          });
        }

      }

      return res.send("OK");
    }
   
    res.send("OK");
  } catch (err) {
    console.error("PayHere webhook error:", err);
    res.status(500).send("Webhook error");
  }
};
