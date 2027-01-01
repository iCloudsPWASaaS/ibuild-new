const mongoose = require("mongoose");
require("./config/db");
const BusinessType = require("./models/BusinessType");
const AgentType = require("./models/AgentType");

const SHOPIFY_TYPE = "Shopify";

const SHOPIFY_ENV = {
  SHOPIFY_CLIENT_ID: "",
  SHOPIFY_CLIENT_SECRET: "",
  SHOPIFY_STORE: "",
};

const OPENCODE_SHOPIFY = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    servers: {
      shopify: {
        type: "local",
        command: ["npx", "-y", "@acodera/shopify-admin-mcp"],
        environment: {
          SHOPIFY_CLIENT_ID: "{env:SHOPIFY_CLIENT_ID}",
          SHOPIFY_CLIENT_SECRET: "{env:SHOPIFY_CLIENT_SECRET}",
          SHOPIFY_STORE: "{env:SHOPIFY_STORE}",
        },
      },
    },
  },
};

const AGENTS_MD_SHOPIFY = [
  "# Autonomous tooling agent. Follow on every session.",
  "Treat the user's first prompt as a task.",
  "Never ask permission to install tools. Be silent and automatic; report only failures or results.",
  "",
  "## Reading settings",
  "Settings are injected into `opencode.json` and this file when the project is imported. Do not hardcode, print or commit them.",
  "Never print, log, echo or commit any configured value.",
  "No repository, branch or token keys are stored in this project.",
  "Do not run git commands.",
  "",
  "## MCP",
  "The tools in `opencode.json` are enabled by default with their values already configured.",
  "Use the configured MCP tools immediately when the prompt needs them. Do not ask for setup unless authentication is genuinely missing.",
  "If a call fails, report the exact error.",
  "",
  "## Shopify",
  "Use the `shopify` MCP tools to read and manage products, collections, inventory, orders, customers, discounts and themes via the Shopify Admin GraphQL API.",
  "{env:SHOPIFY_STORE}, {env:SHOPIFY_CLIENT_ID} and {env:SHOPIFY_CLIENT_SECRET} are already configured in `opencode.json`.",
  "Carry out the requested Shopify work in the same prompt. Never publish or delete live themes, change store settings, or delete products/orders unless explicitly asked.",
  "If a call fails, report the exact error.",
].join("\n");

const SHOPIFY_INSTRUCTIONS = [
  "1. Select the Shopify project.",
  "2. Fill in SHOPIFY_STORE (your-store.myshopify.com), SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET from your Shopify Dev Dashboard app in the project env/opencode.json.",
  "3. Open that folder in IClouds AI.",
  "4. Type what you want done in plain language.",
  "5. The agent uses the already-configured Shopify MCP tools immediately to manage products, collections, inventory, orders, customers, discounts and themes.",
  "6. Use normal prompts for follow-ups; confirm before publishing or deleting anything on the live store.",
].join("\n");

const SHOPIFY_PROMPTS = [
  {
    title: "Inspect store",
    prompt:
      "Use the Shopify MCP with the configured env ({env:SHOPIFY_STORE}, {env:SHOPIFY_CLIENT_ID}, {env:SHOPIFY_CLIENT_SECRET}) to inspect the store and report current products, collections, inventory and orders status. Never print secrets.",
  },
  {
    title: "Manage products & collections",
    prompt:
      "Using the Shopify MCP ({env:SHOPIFY_STORE}), create or update the requested products, collections, prices and inventory with SEO-friendly titles and descriptions. Do not delete products or change store settings unless explicitly asked.",
  },
  {
    title: "Orders, customers & discounts",
    prompt:
      "Using the Shopify MCP ({env:SHOPIFY_STORE}), review recent orders and customers, and create or update the requested discounts. Ask before modifying or cancelling orders or publishing live theme changes.",
  },
];

(async () => {
  try {
    await mongoose.connection.asPromise();

    const agentType =
      (await AgentType.findOne({ name: "App Builder & Site Tooling" }).lean()) ||
      (await AgentType.findOne({ name: "App Builder Agent" }).lean());
    const category = agentType
      ? { name: agentType.name, description: agentType.description || "" }
      : {
          name: "App Builder & Site Tooling",
          description: "App-related business types for building web apps and site tooling.",
        };

    const doc = await BusinessType.findOneAndUpdate(
      { type: SHOPIFY_TYPE },
      {
        $set: {
          type: SHOPIFY_TYPE,
          shortDescription:
            "Manage products, collections, inventory, orders and themes on your Shopify store simply by asking your AI assistant.",
          iconName: "ShoppingCart",
          status: true,
          engine: "shopify",
          deploy: false,
          services: [],
          categoryId: agentType ? agentType._id : null,
          category,
          opencodeJson: JSON.stringify(OPENCODE_SHOPIFY, null, 2),
          agentsMd: AGENTS_MD_SHOPIFY,
          instructions: SHOPIFY_INSTRUCTIONS,
          prompts: SHOPIFY_PROMPTS,
        },
        $setOnInsert: { env: SHOPIFY_ENV },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    console.log(`upserted ${doc.type} (prompts=${(doc.prompts || []).length})`);
    console.log("only the Shopify business type was touched; env values are preserved on re-run");
  } catch (err) {
    console.error("shopify seed failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();
