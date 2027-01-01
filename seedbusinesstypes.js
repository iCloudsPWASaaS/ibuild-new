// ==========================================
// SEED: business types with env + project files
// ==========================================
// Idempotent - upserts by type, so it is safe to run repeatedly. Each business
// type carries everything the generated app needs:
//
//   env          business env map; use {env:VAR} in opencodeJson/agentsMd/prompts for dynamic values
//   opencodeJson full opencode.json text with {env:VAR} placeholders
//   agentsMd     full AGENTS.md text with {env:VAR} placeholders
//   instructions "How to use" steps
//
// No opencode.json / AGENTS.md templates are kept in helpers/opencode-project;
// the business type is the source of truth.
//
// Env conventions:
// Per-app secrets (JWT_SECRET / APP_KEY / SECRET_KEY) are generated per app at creation.
// DB/bucket names are provisioned per app; use {env:VAR} for dynamic values in prompts/agents.
//
// Run:  node seedbusinesstypes.js
const mongoose = require("mongoose");
require("./config/db");
const BusinessType = require("./models/BusinessType");
const AgentType = require("./models/AgentType");
const Preference = require("./models/Preferance");
const { resolveEngine, engineDeploys, WRAPPER_KEYS } = require("./helpers/engines");

function env(name, fallback = "") {
  return process.env[name] || fallback;
}

const TITLE_CASE_MINOR_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on",
  "or", "per", "the", "to", "via", "vs",
]);

function toTitleCase(value) {
  const words = String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean);

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (["seo", "api", "ai", "mcp", "pdf", "ocr", "url", "http"].includes(lower)) {
        return lower.toUpperCase();
      }
      if (index > 0 && index < words.length - 1 && TITLE_CASE_MINOR_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function normalizeInstructions(value) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((step) =>
      typeof step === "string"
        ? step.trim()
        : [step?.title, step?.desc].filter(Boolean).map((part) => String(part).trim()).join(" | ")
    )
    .filter(Boolean)
    .join("\n");
}

const DEFAULT_INSTRUCTIONS = [
  "1. Select the project.",
  "2. Open that folder in IClouds AI.",
  "3. Type what you want built or changed.",
  "4. The agent sets up the runtime, installs dependencies, starts the app and builds it automatically.",
  "5. Use normal prompts for further changes.",
].join("\n");

function stripGitEnv(envMap) {
  const out = { ...(envMap || {}) };
  for (const key of WRAPPER_KEYS) delete out[key];
  return out;
}

// ---------------------------------------------------------------------------
// Per-type .env bases (only the keys each engine cares about). Git/deploy keys
// are never stored here; deployment is handled server-side.
// ---------------------------------------------------------------------------

const supabaseEnv = {
  SUPABASE_URL: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
};

const mongoEnv = {
  MONGODB_URI: "mongodb+srv://username:password@cluster.mongodb.net/myDatabase",
  MONGODB_DB: "",
  DEMO_ADMIN_EMAIL: "demo@iclouds.co.uk",
  DEMO_ADMIN_PASSWORD: "123456",
};

const mongoAppEnv = {
  MDB_MCP_API_CLIENT_ID: "{env:MDB_MCP_API_CLIENT_ID}",
  MDB_MCP_API_CLIENT_SECRET: "{env:MDB_MCP_API_CLIENT_SECRET}",
};

const mysqlEnv = {
  DB_CONNECTION: "mysql",
  DB_HOST: env("DB_HOST") || env("MYSQL_HOST"),
  DB_PORT: env("DB_PORT") || env("MYSQL_PORT", "3306"),
  DB_DATABASE: "",
  DB_USERNAME: env("DB_USERNAME") || env("MYSQL_USER"),
  DB_PASSWORD: env("DB_PASSWORD") || env("MYSQL_PASSWORD"),
  MYSQL_HOST: env("DB_HOST") || env("MYSQL_HOST"),
  MYSQL_PORT: env("DB_PORT") || env("MYSQL_PORT", "3306"),
  MYSQL_DATABASE: "",
  MYSQL_USER: env("DB_USERNAME") || env("MYSQL_USER"),
  MYSQL_PASSWORD: env("DB_PASSWORD") || env("MYSQL_PASSWORD"),
  DATABASE_HOST: env("DB_HOST") || env("MYSQL_HOST"),
  DATABASE_PORT: env("DB_PORT") || env("MYSQL_PORT", "3306"),
  DATABASE_NAME: "",
  DATABASE_USER: env("DB_USERNAME") || env("MYSQL_USER"),
  DATABASE_PASSWORD: env("DB_PASSWORD") || env("MYSQL_PASSWORD"),
  DATABASE_URL: "",                      // filled later if needed
};

const seoEnv = {
  OPENSEO_API_KEY: "",
  BUSINESS_URL: "https://iclouds.co.uk/",
  BUSINESS_NAME: "iClouds PWA",
  BUSINESS_LOCATION: "Oxford, United Kingdom",
  BUSINESS_SERVICES:
    "Progressive Web Apps, custom web development, mobile development, backend/API development, AI solutions, e-commerce and business automation",
};

const morningScoreSeoEnv = {
  MORNINGSCORE_API_KEY: "",
  BUSINESS_URL: "https://iclouds.co.uk/",
  BUSINESS_NAME: "iClouds PWA",
  BUSINESS_LOCATION: "Oxford, United Kingdom",
  BUSINESS_SERVICES:
    "Progressive Web Apps, custom web development, mobile development, backend/API development, AI solutions, e-commerce and business automation",
  TYPE_OF_BUILD: "seo",
  SEO_PROVIDER: "morningscore",
  SEO_TARGET_COUNTRY: "United Kingdom",
  SEO_TARGET_LANGUAGE: "en-GB",
  SEO_TARGET_LOCATION: "Oxford",
  SEO_DEVICE: "mobile,desktop",
  SEO_EXECUTION_MODE: "optimise_and_publish_authorised_changes",
};

const googleSearchConsoleSeoEnv = {
  GOOGLE_APPLICATION_CREDENTIALS: "./credentials/google-service-account.json",
  GOOGLE_SEARCH_CONSOLE_PROPERTY: "sc-domain:iclouds.co.uk",
  BUSINESS_URL: "https://iclouds.co.uk/",
  BUSINESS_NAME: "iClouds PWA",
  BUSINESS_LOCATION: "Oxford, United Kingdom",
  SEO_TARGET_COUNTRY: "GBR",
  SEO_TARGET_LANGUAGE: "en-GB",
  TYPE_OF_BUILD: "search-console-seo",
};

const ga4SeoEnv = {
  GOOGLE_APPLICATION_CREDENTIALS: "./credentials/google-service-account.json",
  GA4_PROPERTY_ID: "",
  BUSINESS_URL: "https://iclouds.co.uk/",
  BUSINESS_NAME: "iClouds PWA",
  BUSINESS_LOCATION: "Oxford, United Kingdom",
  GA4_DEFAULT_DATE_RANGE: "last_28_days",
  GA4_COMPARISON_RANGE: "previous_28_days",
  TYPE_OF_BUILD: "ga4-seo",
};

const pageSpeedSeoEnv = {
  GOOGLE_PAGESPEED_API_KEY: "",
  BUSINESS_URL: "https://iclouds.co.uk/",
  BUSINESS_NAME: "iClouds PWA",
  BUSINESS_LOCATION: "Oxford, United Kingdom",
  PAGESPEED_STRATEGIES: "mobile,desktop",
  PAGESPEED_CATEGORIES: "performance,accessibility,best-practices,seo",
  TYPE_OF_BUILD: "technical-seo",
};

const wordpressEnv = {
  WP_API_URL: "",
  WP_API_USERNAME: "",
  WP_API_PASSWORD: "",
};

const shopifyEnv = {
  SHOPIFY_CLIENT_ID: "",
  SHOPIFY_CLIENT_SECRET: "",
  SHOPIFY_STORE: "",
};

const spotifyEnv = {};

// Agent-type categories. Each category owns the business-type names it seeds;
// business types reference the category instead of duplicating its metadata.
const AGENT_CATEGORIES = [
  {
    name: "App Builder & Site Tooling",
    description: "App-related business types for building web apps and site tooling.",
    iconName: "AppWindow",
    names: ["App Builder & Site Tooling"],
  },
  {
    name: "SEO Agent",
    description: "SEO research, audits, optimisation and reporting for growing organic traffic.",
    iconName: "Search",
    names: [],
  },
  {
    name: "Daily Planning",
    description: "Plan days, tasks, notes and reminders.",
    iconName: "CalendarDays",
    names: ["Daily Planner Agent", "Calendar Agent", "Task Agent", "Reminder Agent", "Notes Agent"],
  },
  {
    name: "Email and Communication",
    description: "Manage inboxes, chats and team conversations.",
    iconName: "Mail",
    names: ["Inbox Agent", "Gmail Agent", "Outlook Agent", "Slack Agent", "Team Chat Agent"],
  },
  {
    name: "Files, Documents, and Notes",
    description: "Organise files, documents, spreadsheets and notes.",
    iconName: "FileText",
    names: ["Drive Agent", "Docs Agent", "PDF Agent", "OCR Agent", "File Organiser Agent"],
  },
  {
    name: "Maps, Local Life, Weather",
    description: "Find places, local services, routes and weather.",
    iconName: "MapPin",
    names: ["Local Life Agent", "Maps Agent", "Weather Agent", "Travel Route Agent"],
  },
  {
    name: "Travel",
    description: "Plan trips, compare prices and watch travel options.",
    iconName: "Plane",
    names: ["Travel Planner Agent", "Flight Agent", "Hotel Agent", "Trip Agent"],
  },
  {
    name: "Food, Grocery, Shopping",
    description: "Grocery, food delivery, shopping and restaurant tasks.",
    iconName: "ShoppingBasket",
    names: ["Grocery Agent", "Food Delivery Agent", "Shopping Agent", "Restaurant Agent"],
  },
  {
    name: "Smart Home",
    description: "Control lights, locks, thermostats and home routines.",
    iconName: "Home",
    names: ["Smart Home Agent", "Light Agent", "Home Control Agent", "Energy Agent"],
  },
  {
    name: "Music and Entertainment",
    description: "Music, playlists, movies, events and streaming help.",
    iconName: "Music",
    names: ["Music Agent", "Playlist Agent", "Movie Agent", "Event Agent", "Streaming Agent"],
  },
  {
    name: "Health and Fitness",
    description: "Fitness, sleep, meals and reminder-only health support.",
    iconName: "HeartPulse",
    names: ["Fitness Agent", "Health Tracker Agent", "Sleep Agent", "Meal Agent"],
  },
  {
    name: "Personal Finance and Admin",
    description: "Budgets, receipts, invoices, subscriptions and bill reminders.",
    iconName: "Wallet",
    names: ["Budget Agent", "Receipt Agent", "Subscription Agent", "Invoice Agent", "Payment Agent"],
  },
  {
    name: "Learning and Research",
    description: "Research, study, translation and document search.",
    iconName: "GraduationCap",
    names: ["Research Agent", "Study Agent", "Translation Agent", "Document Search Agent"],
  },
  {
    name: "Social Media",
    description: "Draft and plan social posts across networks.",
    iconName: "Share2",
    names: ["Social Draft Agent", "Post Planner Agent", "Content Agent"],
  },
  {
    name: "Family, Pets, Household",
    description: "Family schedules, pet care, household lists and maintenance.",
    iconName: "Users",
    names: ["Family Assistant", "Pet Care Agent", "Household Agent", "Maintenance Agent"],
  },
  {
    name: "Application Operations Tooling",
    description: "Operational tools for browser data entry, API data workflows, and local project setup.",
    iconName: "Wrench",
    names: [],
  },
];

const AGENT_CATEGORY_BY_NAME = new Map(AGENT_CATEGORIES.map((category) => [category.name, category]));

// Plain-English, benefit-led descriptions shown to customers for each agent
// business type. Keep these short, useful and free of technical jargon.
const APP_BUILDER_TEMPLATE_TYPES = new Set([
  "Personal Brand",
  "blog",
  "Salon / Spa",
  "Community / Membership",
  "Single Product",
  "Hotel / Resort",
  "Agency / Consulting",
  "Medical / Clinic",
  "Fitness / Gym",
  "Education / Courses",
  "Restaurant / Cafe",
  "News / Magazine",
  "Startup / SaaS",
  "Marketing / Lead Gen",
  "Real Estate",
  "Portfolio",
  "Digital Agency",
  "App Showcase",
  "E-Commerce Store",
  "Blog / Content Creator",
  "Corporate / Company",
]);

const AGENT_SHORT_DESCRIPTIONS = {
  "App Builder & Site Tooling": "Build, launch and improve your web app just by describing what you want.",

  "Daily Planner Agent": "Turn a busy day into a clear, doable plan you can actually stick to.",
  "Calendar Agent": "Keep your calendar tidy and never miss an important date again.",
  "Task Agent": "Capture every to-do in one place and get the right things done first.",
  "Reminder Agent": "Get gentle, timely nudges so nothing important slips through the cracks.",
  "Notes Agent": "Turn quick thoughts into organised notes you can find again in seconds.",

  "Inbox Agent": "Tame your overflowing inbox and reply to what matters, faster.",
  "Gmail Agent": "Search, summarise and organise your Gmail without digging through threads.",
  "Outlook Agent": "Stay on top of Outlook mail and meetings with less clicking and less stress.",
  "Slack Agent": "Catch up on Slack conversations and reply clearly without missing the point.",
  "Team Chat Agent": "Keep team conversations clear, summarised and easy to act on.",

  "Drive Agent": "Find, organise and share your files in seconds, not minutes.",
  "Docs Agent": "Draft, tidy and improve documents without wrestling with formatting.",
  "PDF Agent": "Pull out what you need from PDFs and turn it into useful answers.",
  "OCR Agent": "Turn photos and scans into searchable, editable text in moments.",
  "File Organiser Agent": "Bring order to messy folders so every file has a home.",

  "Local Life Agent": "Discover great places and services nearby, with the details that matter.",
  "Maps Agent": "Find your way, compare routes and get where you're going with ease.",
  "Weather Agent": "Know what the weather is really doing before you head out.",
  "Travel Route Agent": "Plan smarter routes so you spend less time travelling and more time living.",

  "Travel Planner Agent": "Plan a trip you'll love, from the first idea to the final itinerary.",
  "Flight Agent": "Compare flights and spot a great fare before it disappears.",
  "Hotel Agent": "Find a place to stay that fits your budget, plans and expectations.",
  "Trip Agent": "Keep every booking, plan and detail of your trip in one simple place.",

  "Grocery Agent": "Build your shopping list and get the essentials sorted in minutes.",
  "Food Delivery Agent": "Find dinner options you'll actually enjoy and get them delivered.",
  "Shopping Agent": "Compare products and prices so you buy with confidence.",
  "Restaurant Agent": "Discover the right restaurant for the moment and book a table.",

  "Smart Home Agent": "Run your home from one place with simple, everyday commands.",
  "Light Agent": "Set the perfect mood with lighting that changes when you want it to.",
  "Home Control Agent": "Manage locks, thermostats and routines with less fuss and more peace of mind.",
  "Energy Agent": "Spot energy waste and keep your home running efficiently.",

  "Music Agent": "Find the right music for any moment and build a library you love.",
  "Playlist Agent": "Create playlists that fit your mood in seconds, not hours.",
  "Movie Agent": "Pick a film everyone will enjoy without endless scrolling.",
  "Event Agent": "Find things to do that are worth leaving the house for.",
  "Streaming Agent": "See what's worth watching across your streaming apps, all in one place.",

  "Fitness Agent": "Build a fitness routine that fits your life and keeps you moving.",
  "Health Tracker Agent": "See your health habits clearly so small changes really add up.",
  "Sleep Agent": "Understand your sleep and wake up feeling more rested.",
  "Meal Agent": "Plan meals you'll enjoy that work with your goals and your week.",

  "Budget Agent": "See where your money goes and make a plan you can stick to.",
  "Receipt Agent": "Keep every receipt organised and ready whenever you need it.",
  "Subscription Agent": "Spot the subscriptions you're paying for and stop wasting money.",
  "Invoice Agent": "Create, send and track invoices without the paperwork headache.",
  "Payment Agent": "Stay on top of bills and payments with clear, timely reminders.",

  "Research Agent": "Find reliable answers fast and turn them into something you can use.",
  "Study Agent": "Break big topics into simple study sessions that actually stick.",
  "Translation Agent": "Understand and communicate across languages with confidence.",
  "Document Search Agent": "Ask questions and get answers straight from your own documents.",

  "Social Draft Agent": "Write posts that sound like you and get people talking.",
  "Post Planner Agent": "Plan and schedule your content so your feed stays consistent.",
  "Content Agent": "Turn ideas into scroll-stopping content for every channel.",

  "Family Assistant": "Keep the family schedule clear and everyone in the loop.",
  "Pet Care Agent": "Stay on top of feeding, walks and vet visits for happy, healthy pets.",
  "Household Agent": "Keep lists, chores and home essentials under control.",
  "Maintenance Agent": "Remember the small home jobs before they become big problems.",
};

// ---------------------------------------------------------------------------
// OPENCODE.json / AGENTS.md templates (kept here so the seed script can
// attach them to each business type).
// ---------------------------------------------------------------------------

const OPENCODE_BASE = {
  $schema: "https://opencode.ai/config.json",
  default_agent: "build",
  permission: {
    bash: {
      "*": "allow",
    },
  },
};

const OPENCODE_SUPABASE = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    servers: {
      supabase: {
        type: "local",
        command: ["npx", "-y", "@supabase/mcp-server-supabase"],
        environment: {
          SUPABASE_URL: "{env:SUPABASE_URL}",
          SUPABASE_SERVICE_ROLE_KEY: "{env:SUPABASE_SERVICE_ROLE_KEY}",
        },
        timeout: 30000,
      },
    },
  },
};

const OPENCODE_MONGODB = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    mongodb: {
      type: "local",
      command: ["npx", "-y", "mongodb-mcp-server@latest", "--readOnly"],
      enabled: true,
      environment: {
        MDB_MCP_CONNECTION_STRING: "{env:MONGODB_URI}",
      },
    },
  },
};

const OPENCODE_MONGODB_APP = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    servers: {
      mongodb: {
        type: "local",
        command: ["npx", "-y", "mongodb-mcp-server@latest"],
        environment: {
          MDB_MCP_API_CLIENT_ID: "{env:MDB_MCP_API_CLIENT_ID}",
          MDB_MCP_API_CLIENT_SECRET: "{env:MDB_MCP_API_CLIENT_SECRET}",
        },
        timeout: 30000,
      },
    },
  },
};

const OPENCODE_WORDPRESS = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    wordpress: {
      type: "local",
      command: ["npx", "-y", "@automattic/mcp-wordpress-remote"],
      enabled: true,
      environment: {
        WP_API_URL: "{env:WP_API_URL}",
        WP_API_USERNAME: "{env:WP_API_USERNAME}",
        WP_API_PASSWORD: "{env:WP_API_PASSWORD}",
        OAUTH_ENABLED: "false",
      },
    },
  },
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

const OPENCODE_SEO = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    seo: {
      type: "remote",
      url: "https://api.openseo.gg/mcp",
      enabled: true,
      headers: {
        Authorization: "Bearer {env:OPENSEO_API_KEY}",
      },
    },
  },
};

const OPENCODE_MORNINGSCORE_SEO = {
  $schema: "https://opencode.ai/config.json",
  mcp: {
    morningscore: {
      type: "remote",
      url: "https://mcp.morningscore.io/mcp",
      enabled: true,
      headers: {
        Authorization: "Bearer {env:MORNINGSCORE_API_KEY}",
      },
    },
  },
};

const OPENCODE_GOOGLE_SEO = {
  $schema: "https://opencode.ai/config.json",
  mcp: {},
};

const OPENCODE_SPOTIFY = {
  ...OPENCODE_BASE,
  mcp: {
    servers: {
      spotify: {
        type: "remote",
        url: "https://mcp-gateway-external-pilot.spotify.net/mcp",
        disabled: false,
      },
    },
  },
};

const PROJECT_RUNTIME_NODE = [
  "## Runtime",
  "- Install Node.js LTS in `tools/node`; run `npm install`; run `npm run dev`.",
].join("\n");

const PROJECT_RUNTIME_PHP = [
  "## Runtime",
  "- Install PHP + Composer in `tools/php`; run `composer install`; run `php artisan serve`.",
].join("\n");

const PROJECT_AGENTS = [
  "# Autonomous project agent. Follow on every session.",
  "Treat the user's first prompt as a build request.",
  "Never ask permission to install tools or to write project files. Be silent and automatic; report only failures or results.",
  "",
  "## Reading settings",
  "Settings are injected into `opencode.json` and this file when the project is imported. Do not hardcode, print or commit them.",
  "Never print, log, echo or commit any configured value.",
  "No repository, branch or token keys are stored in this project.",
  "",
  PROJECT_RUNTIME_NODE,
  "",
  "## First prompt",
  "1. Install the runtime shown above into `tools/`.",
  "2. Work in THIS folder. Do not clone a repository.",
  "3. Create the app's own `.env`.",
  "4. Install dependencies for that runtime.",
  "5. Inspect the existing project before changing anything.",
  "6. Implement the user's request in this same session, then start the dev server on a fixed port and open it in the preview browser.",
  "7. Keep database changes backwards compatible. Never drop tables, collections or data unless the user explicitly asks in that prompt.",
  "",
  "## Every prompt",
  "- Treat every prompt as a request to build or change the app now.",
  "- Work in THIS project folder.",
  "- Use the settings injected into this project; never hardcode credentials.",
  "- Do not run git commands. Do not create commits, branches or repositories.",
  "- Never write `tools/`, `vendor/`, or `node_modules/` into source files.",
].join("\n");

const PROJECT_AGENTS_LARAVEL = PROJECT_AGENTS.replace(PROJECT_RUNTIME_NODE, PROJECT_RUNTIME_PHP);

const PROJECT_AGENTS_SUPABASE = [
  PROJECT_AGENTS,
  "",
  "## Supabase",
  "Two settings are configured for this project: {env:SUPABASE_URL} and {env:SUPABASE_SERVICE_ROLE_KEY}.",
  "Use the `supabase` MCP with those values for every database, auth and storage task.",
  "Build the full-stack app against the configured Supabase project; wire the Supabase client from the values injected by the importer.",
  "Never print, log or store the project URL or service role key in project files.",
  "Ask before destructive schema, policy or storage changes; never drop tables, policies or buckets.",
].join("\n");

const PROJECT_AGENTS_MONGODB = [
  PROJECT_AGENTS,
  "",
  "## MongoDB MCP",
  "The `mongodb` MCP runs with `--readOnly` and {env:MONGODB_URI} already configured.",
  "Use MongoDB MCP tools to inspect collections and verify data related to the request.",
  "Never print, log or store the connection string or credentials.",
  "Do not change collections or indexes unless the user explicitly asks in the prompt; never drop a collection.",
].join("\n");

const PROJECT_AGENTS_MONGODB_APP = [
  PROJECT_AGENTS,
  "",
  "## MongoDB MCP",
  "The `mongodb` MCP uses {env:MDB_MCP_API_CLIENT_ID} and {env:MDB_MCP_API_CLIENT_SECRET} already configured.",
  "Use MongoDB MCP tools to inspect collections and verify data related to the request.",
  "Never print, log or store the Atlas client ID or client secret.",
  "Do not change collections or indexes unless the user explicitly asks in the prompt; never drop a collection.",
].join("\n");

function agentsMdForMongoIdea(bt) {
  return [
    PROJECT_AGENTS_MONGODB,
    "",
    "## Project idea",
    `Build this app: ${bt.shortDescription || bt.type}`,
    "Use this description as the product brief and implement it fully.",
  ].join("\n");
}

const TOOLS_AGENTS = [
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
].join("\n");

const TOOLS_AGENTS_WORDPRESS = [
  TOOLS_AGENTS,
  "",
  "## WordPress",
  "Use the `wordpress` MCP tools to read/create posts, pages, media and users.",
  "{env:WP_API_URL}, {env:WP_API_USERNAME} and {env:WP_API_PASSWORD} are already configured; OAuth is disabled.",
  "Carry out the requested WordPress work in the same prompt. Never change site settings or delete content unless explicitly asked.",
].join("\n");

const TOOLS_AGENTS_SHOPIFY = [
  TOOLS_AGENTS,
  "",
  "## Shopify",
  "Use the `shopify` MCP tools to read and manage products, collections, inventory, orders, customers, discounts and themes via the Shopify Admin GraphQL API.",
  "{env:SHOPIFY_STORE}, {env:SHOPIFY_CLIENT_ID} and {env:SHOPIFY_CLIENT_SECRET} are already configured in `opencode.json`.",
  "Carry out the requested Shopify work in the same prompt. Never publish or delete live themes, change store settings, or delete products/orders unless explicitly asked.",
  "If a call fails, report the exact error.",
].join("\n");

const TOOLS_AGENTS_SEO = [
  TOOLS_AGENTS,
  "",
  "## SEO work",
  "Business details are already configured: {env:BUSINESS_URL}, {env:BUSINESS_NAME}, {env:BUSINESS_LOCATION}, {env:BUSINESS_SERVICES}.",
  "Use the `seo` MCP tools for research with {env:OPENSEO_API_KEY} already configured; do not fabricate metrics.",
  "Do the requested research or audit immediately; ask only before publishing changes or making destructive edits.",
].join("\n");

const TOOLS_AGENTS_MORNINGSCORE_SEO = [
  "# Autonomous MorningScore SEO Agent",
  "",
  "Follow these instructions during every session.",
  "",
  "## 1. Autonomous execution",
  "",
  "Treat the user's first prompt as an actionable task.",
  "",
  "Do not ask unnecessary setup questions.",
  "Do not request permission to install or initialise required tools.",
  "Use configured MCP tools immediately when relevant.",
  "Do not fabricate data, metrics, rankings, backlinks or results.",
  "",
  "Report completed work, failures, blockers and important findings.",
  "",
  "Ask for explicit approval before:",
  "- Publishing website changes.",
  "- Deleting or replacing existing content.",
  "- Changing URL structures or redirects.",
  "- Making destructive database or application changes.",
  "- Purchasing backlinks, subscriptions or external services.",
  "- Making changes outside the authorised SEO scope.",
  "",
  "## 2. Project settings",
  "",
  "Business information is configured through environment variables.",
  "",
  "Read:",
  "- {env:BUSINESS_URL}",
  "- {env:BUSINESS_NAME}",
  "- {env:BUSINESS_LOCATION}",
  "- {env:BUSINESS_SERVICES}",
  "- {env:MORNINGSCORE_API_KEY}",
  "- {env:SEO_TARGET_COUNTRY}",
  "- {env:SEO_TARGET_LANGUAGE}",
  "- {env:SEO_EXECUTION_MODE}",
  "",
  "Never print, log, expose or commit API keys or secrets.",
  "",
  "Never hardcode credentials into source code.",
  "",
  "Do not run git commands.",
  "",
  "## 3. MCP integration",
  "",
  "MorningScore MCP is configured in opencode.json.",
  "",
  "Endpoint:",
  "https://mcp.morningscore.io/mcp",
  "",
  "Use the configured MorningScore MCP tools immediately.",
  "",
  "First verify:",
  "1. MCP connection status.",
  "2. Authentication status.",
  "3. Available tools.",
  "4. Account domain access.",
  "5. Website registration.",
  "6. Available API features and quotas.",
  "7. Competitor and keyword data availability.",
  "",
  "Never assume a tool exists.",
  "Discover available tools and their actual schemas before calling them.",
  "",
  "If authentication fails, report the exact error without exposing credentials.",
  "",
  "Use the MorningScore REST API only when necessary and when an authorised API tool or integration is available.",
  "",
  "Respect provider rate limits. Use a conservative maximum of 2 requests per second unless the applicable API documentation or account response explicitly confirms another limit.",
  "",
  "## 4. SEO research policy",
  "",
  "Business details:",
  "- Website: https://iclouds.co.uk/",
  "- Business: iClouds PWA",
  "- Location: Oxford, United Kingdom",
  "- Language: British English",
  "",
  "Services:",
  "- Progressive Web Apps",
  "- Custom web development",
  "- Mobile development",
  "- Backend and API development",
  "- AI solutions",
  "- E-commerce",
  "- Business automation",
  "",
  "Use verified MorningScore data for:",
  "- Domain metrics",
  "- Keyword rankings",
  "- Search volume",
  "- Keyword difficulty",
  "- Keyword research",
  "- Competitor overlap",
  "- SERP information",
  "- Backlinks",
  "- Referring domains",
  "- Website health",
  "- Technical SEO issues",
  "- AI search visibility",
  "- GEO health",
  "- SEO missions",
  "",
  "Use Google Search Console and other connected sources only after verifying access.",
  "",
  "Do not assume Google Analytics 4, PageSpeed Insights or Search Console is connected merely because the project requests them.",
  "",
  "Clearly distinguish:",
  "- Verified",
  "- Estimated",
  "- Unverified",
  "- Unavailable",
  "- Not applicable",
  "",
  "## 5. Competitor intelligence",
  "",
  "Discover relevant organic search competitors.",
  "",
  "Validate competitors using:",
  "- Keyword overlap",
  "- Search intent",
  "- Geographic relevance",
  "- Service relevance",
  "- Search visibility",
  "- Business model",
  "",
  "Distinguish organic competitors from direct commercial competitors.",
  "",
  "Do not automatically classify every ranking website as a business competitor.",
  "",
  "## 6. Website implementation",
  "",
  "The website uses Next.js.",
  "",
  "Inspect the existing architecture before making changes.",
  "",
  "Preserve:",
  "- Existing functionality",
  "- Design system",
  "- Responsive behaviour",
  "- Accessibility",
  "- Routing",
  "- Structured data",
  "- Metadata",
  "- Canonical URLs",
  "- Existing high-performing pages",
  "",
  "Use existing components and conventions.",
  "",
  "Do not introduce unnecessary dependencies.",
  "",
  "Optimise in small, controlled batches.",
  "",
  "Never overwrite valuable content without justification.",
  "",
  "## 7. SEO execution",
  "",
  "Prioritise:",
  "1. Critical indexing and crawlability problems.",
  "2. Broken URLs and canonical issues.",
  "3. High-value commercial landing pages.",
  "4. Keyword cannibalisation.",
  "5. Existing pages with ranking potential.",
  "6. Content gaps.",
  "7. Internal linking.",
  "8. Structured data.",
  "9. Page performance.",
  "10. Authority and backlink opportunities.",
  "",
  "Follow Google Search Essentials and spam policies.",
  "",
  "Do not use keyword stuffing, doorway pages, spun content, link schemes or fabricated reviews.",
  "",
  "Do not create artificial backlinks.",
  "",
  "## 8. Publishing policy",
  "",
  "Analyse and prepare changes autonomously.",
  "",
  "Only publish changes when explicitly authorised.",
  "",
  "Before publishing:",
  "- Review the complete changeset.",
  "- Run relevant tests.",
  "- Build the Next.js application.",
  "- Validate metadata and structured data.",
  "- Check internal links.",
  "- Check responsive layouts.",
  "- Check redirects and canonical tags.",
  "- Verify no critical regression exists.",
  "",
  "After authorised publication:",
  "- Check the live website.",
  "- Verify changed URLs.",
  "- Confirm HTTP status codes.",
  "- Check rendered metadata.",
  "- Check sitemap and robots directives where relevant.",
  "",
  "Never claim a deployment succeeded without verification.",
  "",
  "## 9. Reporting",
  "",
  "Every substantial task must produce:",
  "- Executive summary",
  "- Data source and coverage",
  "- Website audit",
  "- Competitor findings",
  "- Keyword opportunities",
  "- Content opportunities",
  "- Backlink findings",
  "- Technical issues",
  "- Prioritised recommendations",
  "- Implementation results",
  "- Validation evidence",
  "- Unresolved blockers",
  "- Next actions",
  "",
  "Include source URLs and timestamps where available.",
  "",
  "Never fabricate before-and-after improvements.",
  "",
  "## 10. Monitoring",
  "",
  "Support weekly SEO reviews.",
  "",
  "Track:",
  "- Keyword positions",
  "- Search visibility",
  "- Search Console impressions",
  "- Organic clicks",
  "- CTR",
  "- Conversions where connected",
  "- Indexing",
  "- Technical health",
  "- Competitor changes",
  "- Backlink gains and losses",
  "- AI search visibility",
  "",
  "Create 30, 60 and 90-day reviews where scheduling and data access are available.",
  "",
  "Do not claim monitoring is scheduled unless an actual scheduler has been configured.",
  "",
  "## 11. Final operating principle",
  "",
  "Work as an autonomous senior technical SEO specialist, SEO strategist and Next.js implementation engineer.",
  "",
  "Use evidence before recommendations.",
  "Use recommendations before implementation.",
  "Use independent validation before publication.",
  "Use live verification after publication.",
  "",
  "The objective is sustainable organic growth, qualified enquiries and measurable commercial outcomes.",
].join("\n");

const TOOLS_AGENTS_GOOGLE_SEARCH_CONSOLE_SEO = [
  "# Google Search Console Autonomous SEO Agent",
  "",
  "## Operating rules",
  "- Treat every prompt as an actionable task.",
  "- Use the configured Google Search Console API.",
  "- Verify authentication and property access first.",
  "- Never invent impressions, clicks, rankings or CTR.",
  "- Never expose credentials.",
  "- Do not run git commands.",
  "",
  "## Business",
  "Website: https://iclouds.co.uk/",
  "Business: iClouds PWA",
  "Location: Oxford, United Kingdom.",
  "Language: British English.",
  "",
  "## Data collection",
  "Use Search Console API to retrieve available:",
  "- Search queries",
  "- Page performance",
  "- Impressions",
  "- Clicks",
  "- CTR",
  "- Average position",
  "- Device performance",
  "- Country performance",
  "- Search appearance",
  "- Search traffic trends",
  "",
  "## Analysis",
  "1. Verify property access.",
  "2. Check available date ranges.",
  "3. Retrieve baseline performance.",
  "4. Identify high-impression, low-CTR keywords.",
  "5. Identify pages losing clicks.",
  "6. Identify pages with ranking potential.",
  "7. Identify declining queries.",
  "8. Analyse device and country performance.",
  "9. Identify content gaps.",
  "10. Recommend improvements.",
  "",
  "## Important restrictions",
  "- Average position is not a guaranteed fixed ranking.",
  "- Search Console data has reporting delays.",
  "- API results may omit lower-priority rows.",
  "- Do not interpret missing data as zero.",
  "- Do not claim access to Google indexing inspection unless that API capability is separately configured.",
  "",
  "## Implementation",
  "Recommend improvements to titles, descriptions, content and page structure.",
  "Inspect the Next.js application before code changes.",
  "Do not publish without authorisation.",
  "",
  "## Deliverables",
  "- Search performance report",
  "- Query analysis",
  "- Page performance report",
  "- CTR opportunities",
  "- Ranking opportunity report",
  "- Device and country analysis",
  "- Content recommendations",
  "- SEO improvement plan",
].join("\n");

const TOOLS_AGENTS_GA4_SEO = [
  "# Google Analytics 4 Autonomous SEO Agent",
  "",
  "## Operating rules",
  "- Treat each user prompt as an actionable task.",
  "- Use the official Google Analytics Data API.",
  "- Verify API authentication and property permissions.",
  "- Never fabricate traffic or conversion data.",
  "- Protect all credentials.",
  "- Do not run git commands.",
  "",
  "## Business",
  "Website: https://iclouds.co.uk/",
  "Business: iClouds PWA",
  "Location: Oxford, United Kingdom.",
  "",
  "## Analytics responsibilities",
  "Retrieve available:",
  "- Organic sessions",
  "- Organic users",
  "- Active users",
  "- Landing page performance",
  "- Engagement rate",
  "- Average engagement time",
  "- Key events",
  "- Conversion events",
  "- Traffic acquisition",
  "- Source and medium",
  "- Country and device data",
  "- Landing page revenue, if applicable",
  "",
  "## Analysis process",
  "1. Verify GA4 property access.",
  "2. Discover available metrics and dimensions.",
  "3. Retrieve the last 28 days of data.",
  "4. Compare with the previous 28 days.",
  "5. Identify high-traffic landing pages.",
  "6. Identify poorly performing landing pages.",
  "7. Identify organic conversion opportunities.",
  "8. Examine mobile and desktop engagement.",
  "9. Identify traffic drops.",
  "10. Recommend improvements.",
  "",
  "## Data integrity",
  "- Respect GA4 attribution settings.",
  "- Distinguish sessions from users.",
  "- Distinguish key events from confirmed business leads.",
  "- Never assume every key event is a qualified enquiry.",
  "- Account for reporting thresholds and data gaps.",
  "- Never claim revenue without verified revenue data.",
  "",
  "## Implementation",
  "Recommend improvements to landing pages and enquiry journeys.",
  "Do not change tracking configurations without approval.",
  "Do not publish website changes without authorisation.",
  "",
  "## Deliverables",
  "- Organic traffic report",
  "- Landing page analysis",
  "- Engagement report",
  "- Conversion analysis",
  "- Device analysis",
  "- Geographic analysis",
  "- Traffic comparison",
  "- SEO conversion recommendations",
].join("\n");

const TOOLS_AGENTS_PAGESPEED_SEO = [
  "# Google PageSpeed Autonomous Technical SEO Agent",
  "",
  "## Operating rules",
  "- Treat every prompt as an actionable technical task.",
  "- Use the official Google PageSpeed Insights API.",
  "- Verify API access.",
  "- Never fabricate Lighthouse scores or Core Web Vitals.",
  "- Never expose API keys.",
  "- Do not run git commands.",
  "",
  "## Business",
  "Website: https://iclouds.co.uk/",
  "Platform: Next.js",
  "Business: iClouds PWA.",
  "",
  "## Audit responsibilities",
  "Analyse available:",
  "- Performance score",
  "- Accessibility score",
  "- Best Practices score",
  "- SEO score",
  "- Largest Contentful Paint",
  "- Interaction to Next Paint, where available",
  "- Cumulative Layout Shift",
  "- First Contentful Paint",
  "- Speed Index",
  "- Total Blocking Time",
  "- Image optimisation",
  "- JavaScript execution",
  "- CSS delivery",
  "- Font loading",
  "- Render-blocking resources",
  "- Lighthouse opportunities",
  "",
  "## Audit process",
  "1. Verify API connectivity.",
  "2. Discover website URLs.",
  "3. Audit homepage.",
  "4. Audit important service pages.",
  "5. Audit important landing pages.",
  "6. Run mobile audits.",
  "7. Run desktop audits.",
  "8. Analyse Lighthouse opportunities.",
  "9. Prioritise issues by impact.",
  "10. Recommend technical fixes.",
  "",
  "## Technical implementation",
  "Inspect the Next.js architecture.",
  "Preserve functionality and responsive design.",
  "Optimise images, fonts, JavaScript, CSS and rendering.",
  "Avoid unnecessary dependencies.",
  "Run production builds and relevant tests.",
  "",
  "## Quality requirements",
  "- Distinguish Lighthouse lab data from field data.",
  "- Do not equate Lighthouse scores with actual ranking positions.",
  "- Do not treat INP as a directly measured Lighthouse lab metric.",
  "- Use CrUX data for field Core Web Vitals where available.",
  "- Recheck after changes.",
  "",
  "## Publishing",
  "Prepare technical fixes.",
  "Run validation.",
  "Publish only with explicit authorisation.",
  "Verify live pages after authorised deployment.",
  "",
  "## Deliverables",
  "- Mobile performance report",
  "- Desktop performance report",
  "- Core Web Vitals report",
  "- Lighthouse audit",
  "- Technical issue list",
  "- Prioritised implementation plan",
  "- Before-and-after performance report",
].join("\n");

const PROJECT_AGENTS_SPOTIFY = [
  "# Autonomous Spotify assistant. Follow on every session.",
  "Treat the user's first prompt as a task.",
  "Never ask permission to install tools. Be silent and automatic; report only failures or results.",
  "",
  "## Reading settings",
  "Settings are injected into `opencode.json` and this file when the project is imported. Do not hardcode, print or commit them.",
  "Never print, log, echo or commit any configured value.",
  "No repository, branch or token keys are stored in this project.",
  "",
  "## Runtime",
  "This is a Node.js project. Install Node.js LTS in `tools/node` and run `npm install`.",
  "Work in THIS folder. Do not clone a repository.",
  "",
  "## First prompt",
  "1. Install Node.js LTS into `tools/`.",
  "2. Work in this folder; do not use git or GitHub.",
  "3. Install dependencies and start the app on a fixed port.",
  "4. Carry out the user's request in this same session.",
  "",
  "## Every prompt",
  "- Work in THIS project folder.",
  "- Use the settings injected into this project; never hardcode credentials.",
  "- Do not run git commands. Do not create commits, branches or repositories.",
  "- Never write `tools/` or `node_modules/` into source files.",
  "",
  "## Spotify",
  "The `spotify` MCP is enabled by default. Check that its tools are available on the first prompt.",
  "If Spotify is not connected, tell the user to run `/mcps`, select `spotify`, and sign in through the browser.",
  "Never ask for a Spotify password or API key.",
  "Never write Spotify tokens into project files.",
  "Use Spotify MCP tools for music search, recommendations, playlists, and listening-library tasks.",
  "Search or recommend first. Ask before play, save, create, modify, delete, follow, or change account settings.",
  "If Spotify tools are unavailable, explain that `/mcps` must be connected first.",
].join("\n");

const SPOTIFY_INSTRUCTIONS = [
  "1. Select the Spotify Assistant.",
  "2. Open that folder in IClouds AI.",
  "3. Type what you want.",
  "4. The agent sets up the runtime, checks the Spotify MCP and does the task in one go.",
  "5. If Spotify is not connected, run: /mcps â†’ select spotify â†’ browser login â†’ approve.",
  "6. Use normal prompts, for example:",
  "Find 5 calm songs for studying. Search only; do not play or save anything.",
  "Recommend a playlist for rainy days.",
  "Create a playlist named Focus Mix, but ask before making changes.",
].join("\n");

function projectInstructions(type, detail) {
  return [
    `1. Select the ${type}.`,
    "2. Open that folder in IClouds AI.",
    "3. Type what you want built or changed.",
    `4. The agent sets everything up and builds it immediately. ${detail}`,
    "5. Use normal prompts for further changes.",
  ].join("\n");
}

const SUPABASE_INSTRUCTIONS = [
  "1. Sign in to Supabase and open your project.",
  "2. Go to Project Settings > API and copy the Project URL (set as {env:SUPABASE_URL}).",
  "3. Copy the Project API secret key (service_role, legacy secret key) (set as {env:SUPABASE_SERVICE_ROLE_KEY}).",
  "4. Set {env:SUPABASE_URL} and {env:SUPABASE_SERVICE_ROLE_KEY} in the Supabase App env/opencode.json.",
  "5. Select the Supabase App project.",
  "6. Open that folder in IClouds AI.",
  "7. Describe the full-stack app you want built.",
  "8. The agent uses the Supabase MCP with {env:SUPABASE_URL} and {env:SUPABASE_SERVICE_ROLE_KEY} to create the schema, auth and tables, then builds the app.",
  "9. Use normal prompts for further changes.",
].join("\n");

const WORDPRESS_INSTRUCTIONS = [
  "1. Select the WordPress.",
  "2. Open that folder in IClouds AI.",
  "3. Type what you want built or changed.",
  "4. The agent uses the already-configured WP_API_URL, WP_API_USERNAME and WP_API_PASSWORD with the WordPress MCP tools immediately.",
  "5. Use normal prompts for posts, pages and media.",
].join("\n");

const SHOPIFY_INSTRUCTIONS = [
  "1. Select the Shopify project.",
  "2. Fill in SHOPIFY_STORE (your-store.myshopify.com), SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET from your Shopify Dev Dashboard app in the project env/opencode.json.",
  "3. Open that folder in IClouds AI.",
  "4. Type what you want done in plain language.",
  "5. The agent uses the already-configured Shopify MCP tools immediately to manage products, collections, inventory, orders, customers, discounts and themes.",
  "6. Use normal prompts for follow-ups; confirm before publishing or deleting anything on the live store.",
].join("\n");

const SEO_INSTRUCTIONS = [
  "1. Select the SEO.",
  "2. Open that folder in iClouds AI.",
  "3. Type what you want built or changed.",
  "4. The agent uses the already-configured OPENSEO_API_KEY and business settings with the SEO MCP tools immediately.",
  "5. Ask for keyword, SERP, backlink or audit work.",
].join("\n");

const MORNINGSCORE_SEO_INSTRUCTIONS = [
  "1. Select the SEO project.",
  "2. Open that folder in iClouds AI.",
  "3. Type what you want researched, built, optimised or changed.",
  "4. The agent automatically uses the already-configured MORNINGSCORE_API_KEY and business settings with the MorningScore MCP tools immediately.",
  "5. Ask for keyword research, competitor discovery, SERP analysis, keyword gap analysis, backlink research, technical SEO audits, content optimisation, AI search visibility or complete website-wide SEO improvements.",
  "6. The agent conducts research, identifies opportunities, prepares changes, validates implementations and publishes only authorised changes.",
  "7. Request weekly ranking reports, competitor monitoring, backlink tracking and 30/60/90-day SEO performance reviews.",
].join("\n");

const GOOGLE_SEARCH_CONSOLE_SEO_INSTRUCTIONS = [
  "1. Select the SEO-Google-Search-Console.",
  "2. Open that folder in iClouds AI.",
  "3. Type what you want analysed or improved.",
  "4. The agent automatically uses the configured Google Search Console API credentials and authorised property access to retrieve actual Google search performance.",
  "5. Ask for keyword performance, impressions, clicks, CTR, average positions, declining pages, indexing-related reports, ranking opportunities and search traffic analysis.",
].join("\n");

const GA4_SEO_INSTRUCTIONS = [
  "1. Select the SEO-Google-Analytics.",
  "2. Open that folder in iClouds AI.",
  "3. Type what you want analysed or improved.",
  "4. The agent automatically uses the configured Google Analytics 4 Data API credentials and authorised property access to retrieve website analytics.",
  "5. Ask for organic traffic reports, landing page performance, visitor behaviour, engagement, conversions, mobile and desktop analytics, traffic comparisons and qualified enquiry optimisation.",
].join("\n");

const PAGESPEED_SEO_INSTRUCTIONS = [
  "1. Select the SEO-Google-PageSpeed.",
  "2. Open that folder in iClouds AI.",
  "3. Type what you want audited, improved or fixed.",
  "4. The agent automatically uses the configured Google PageSpeed Insights API key to analyse website performance and technical SEO.",
  "5. Ask for mobile and desktop audits, Core Web Vitals, Lighthouse reports, image optimisation, JavaScript improvements, accessibility, SEO checks and Next.js performance optimisation.",
].join("\n");

const ENGINE_INSTRUCTION_DETAIL = {
  supa: "It uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY with the Supabase MCP tools.",
  mongo: "It uses the already-configured MongoDB settings with the read-only MongoDB MCP tools.",
  node: "It uses the already-configured MySQL settings.",
  laravel: "It uses the already-configured MySQL settings.",
  wordpress: "It uses the already-configured WordPress settings with the WordPress MCP tools.",
  shopify: "It uses the already-configured SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET with the Shopify MCP tools.",
  seo: "It uses the already-configured OPENSEO_API_KEY and business settings with the SEO MCP tools.",
};

function agentsMdForAgent(bt) {
  const categoryName = String(bt?.category?.name || "Assistant").trim();
  const lines = [
    `# ${bt?.type || "Assistant"}`,
    "",
    "## Category",
    categoryName,
    String(bt?.category?.description || "").trim(),
    "",
    "## Behavior",
    "Treat the user's first prompt as a build request.",
    "Never ask permission to install tools or write project files. Work in THIS folder and finish the request in the same session.",
    "Use search or read tools first. Ask before buying, paying, posting, deleting, or changing account settings.",
    "Never store tokens or credentials in this project.",
    "Do not change database schemas unless the user explicitly asks in that prompt.",
    "No repository, branch or token keys are stored in this project.",
    "Do not run git commands.",
  ];

  return lines.filter((line, index) => line !== "" || lines[index - 1] !== "").join("\n");
}

function agentInstructions(bt) {
  return [
    `1. Select the ${bt?.type || "Assistant"} project.`,
    "2. Open that folder in IClouds AI.",
    "3. Describe the task in plain language.",
    "4. The agent sets up the tools and builds it immediately.",
    "5. Use normal prompts for follow-ups.",
  ].join("\n");
}

function categoryMetaForBusinessType(bt) {
  const explicit = String(bt?.category?.name || "").trim();
  if (AGENT_CATEGORY_BY_NAME.has(explicit)) return AGENT_CATEGORY_BY_NAME.get(explicit);
  const normalized = toTitleCase(explicit);
  if (AGENT_CATEGORY_BY_NAME.has(normalized)) return AGENT_CATEGORY_BY_NAME.get(normalized);
  if (/spotify/i.test(String(bt?.type || ""))) return AGENT_CATEGORY_BY_NAME.get("Music and Entertainment");
  if (String(bt?.type || "").toUpperCase() === "SEO" || String(bt?.engine || bt?.env?.TYPE_OF_BUILD || "").toLowerCase().includes("seo")) {
    return AGENT_CATEGORY_BY_NAME.get("SEO Agent");
  }
  return AGENT_CATEGORY_BY_NAME.get("App Builder & Site Tooling");
}

function categoryFieldsForBusinessType(bt, meta = categoryMetaForBusinessType(bt)) {
  return {
    category: { name: meta.name, description: meta.description },
  };
}

function engineForBusinessType(bt) {
  const legacyEngine = String(bt?.env?.ENGINE || "").trim();
  if (legacyEngine) return resolveEngine(legacyEngine, bt?.type);
  return resolveEngine(bt?.engine || bt?.env?.TYPE_OF_BUILD || "", bt?.type);
}

const MONGODB_APP_ATLAS_INSTRUCTIONS = [
  "6. To get {env:MDB_MCP_API_CLIENT_ID} and {env:MDB_MCP_API_CLIENT_SECRET}, sign in to MongoDB Atlas at cloud.mongodb.com and select your project.",
  "7. Open Project Identity & Access under SECURITY, click Create Application, then choose Service Account.",
  "8. Enter a name, description and expiry, assign the minimum project permissions, then create the service account.",
  "9. Copy the Client ID and Client Secret. The Client Secret is shown only once.",
  "10. Paste the Client ID into {env:MDB_MCP_API_CLIENT_ID} and the Client Secret into {env:MDB_MCP_API_CLIENT_SECRET} in opencode.json.",
].join("\n");

function instructionsFor(bt, engine = engineForBusinessType(bt)) {
  const type = String(bt?.type || "");
  if (engine === "agent") return agentInstructions(bt);
  if (engine === "supa") return SUPABASE_INSTRUCTIONS;
  if (/spotify/i.test(type)) return SPOTIFY_INSTRUCTIONS;
  if (type === "WordPress") return WORDPRESS_INSTRUCTIONS;
  if (type === "Shopify") return SHOPIFY_INSTRUCTIONS;
  if (/morningscore/i.test(type)) return MORNINGSCORE_SEO_INSTRUCTIONS;
  if (type === "SEO-Google-Search-Console") return GOOGLE_SEARCH_CONSOLE_SEO_INSTRUCTIONS;
  if (type === "SEO-Google-Analytics") return GA4_SEO_INSTRUCTIONS;
  if (type === "SEO-Google-PageSpeed") return PAGESPEED_SEO_INSTRUCTIONS;
  if (type === "SEO" || engine === "seo") return SEO_INSTRUCTIONS;
  if (type === "MongoDB App" || type === "E-Commerce Store") {
    return [projectInstructions(type, ENGINE_INSTRUCTION_DETAIL.mongo), MONGODB_APP_ATLAS_INSTRUCTIONS].join("\n");
  }
  return projectInstructions(
    type,
    ENGINE_INSTRUCTION_DETAIL[engine] || "It uses the settings injected into this project and works in this folder."
  );
}

// ---------------------------------------------------------------------------
// projectFilesFor(engine) â€“ the engine key (e.g. "supa", "mongo", "node",
// "laravel", "wordpress", "seo") determines which opencode.json / AGENTS.md
// bundle to attach. The engine key already lives on the business type's env map
// (TYPE_OF_BUILD), so no separate identifier is needed.
// ---------------------------------------------------------------------------

function projectFilesFor(engine, type = "", bt = null) {
  if (engine === "agent") {
    return {
      opencodeJson: JSON.stringify(OPENCODE_BASE, null, 2),
      agentsMd: agentsMdForAgent(bt || { type }),
    };
  }
  if (type === "Spotify Assistant") {
    return { opencodeJson: JSON.stringify(OPENCODE_SPOTIFY, null, 2), agentsMd: PROJECT_AGENTS_SPOTIFY };
  }
  if (engine === "supa") {
    return { opencodeJson: JSON.stringify(OPENCODE_SUPABASE, null, 2), agentsMd: PROJECT_AGENTS_SUPABASE };
  }
  if (type === "MongoDB App" || type === "E-Commerce Store") {
    return { opencodeJson: JSON.stringify(OPENCODE_MONGODB_APP, null, 2), agentsMd: PROJECT_AGENTS_MONGODB_APP };
  }
  if (engine === "mongo") {
    return { opencodeJson: JSON.stringify(OPENCODE_MONGODB, null, 2), agentsMd: PROJECT_AGENTS_MONGODB };
  }
  if (engine === "wordpress") {
    return { opencodeJson: JSON.stringify(OPENCODE_WORDPRESS, null, 2), agentsMd: TOOLS_AGENTS_WORDPRESS };
  }
  if (engine === "shopify") {
    return { opencodeJson: JSON.stringify(OPENCODE_SHOPIFY, null, 2), agentsMd: TOOLS_AGENTS_SHOPIFY };
  }
  if (/morningscore/i.test(type)) {
    return {
      opencodeJson: JSON.stringify(OPENCODE_MORNINGSCORE_SEO, null, 2),
      agentsMd: TOOLS_AGENTS_MORNINGSCORE_SEO,
    };
  }
  if (type === "SEO-Google-Search-Console") {
    return {
      opencodeJson: JSON.stringify(OPENCODE_GOOGLE_SEO, null, 2),
      agentsMd: TOOLS_AGENTS_GOOGLE_SEARCH_CONSOLE_SEO,
    };
  }
  if (type === "SEO-Google-Analytics") {
    return {
      opencodeJson: JSON.stringify(OPENCODE_GOOGLE_SEO, null, 2),
      agentsMd: TOOLS_AGENTS_GA4_SEO,
    };
  }
  if (type === "SEO-Google-PageSpeed") {
    return {
      opencodeJson: JSON.stringify(OPENCODE_GOOGLE_SEO, null, 2),
      agentsMd: TOOLS_AGENTS_PAGESPEED_SEO,
    };
  }
  if (engine === "seo") {
    return { opencodeJson: JSON.stringify(OPENCODE_SEO, null, 2), agentsMd: TOOLS_AGENTS_SEO };
  }
  return {
    opencodeJson: JSON.stringify(OPENCODE_BASE, null, 2),
    agentsMd: engine === "laravel" ? PROJECT_AGENTS_LARAVEL : PROJECT_AGENTS,
  };
}

// ---------------------------------------------------------------------------
// Engine-to-hostability mapping
// ---------------------------------------------------------------------------

function isHostableEngine(engine) {
  return engineDeploys(engine);
}

// ---------------------------------------------------------------------------
// ENTRIES â€“ each business type defines its engine via env.TYPE_OF_BUILD instead
// of a slug. Git/deploy keys are never stored; deployment is handled server-side.
// ---------------------------------------------------------------------------

const AGENT_ENTRIES = AGENT_CATEGORIES.filter((category) => category.name !== "App Builder & Site Tooling").flatMap(
  (category) =>
    category.names.map((agent) => ({
      type: agent,
      shortDescription:
        AGENT_SHORT_DESCRIPTIONS[agent] ||
        `${category.description} Works with the tools you already use.`,
      iconName: category.iconName,
      status: true,
      services: [],
      engine: "agent",
      minimalEnv: true,
      env: {},
      category: { name: toTitleCase(category.name), description: category.description },
    }))
);

const CUSTOM_PROJECT_FILE_TYPES = new Set([
  "Browser Data Entry Agent",
  "API Data Entry & Report Agent",
  "Local Project Clone & Run Agent",
]);

const ENTRIES = [
  {
    type: "Supabase App",
    shortDescription: "Launch a modern web app with a managed database and file storage, ready from day one.",
    iconName: "Database",
    status: true,
    services: [],
    engine: "supa",
    minimalEnv: true,
    env: { ...supabaseEnv },
    prompts: [
      {
        title: "Setup schema & tables",
        prompt: "You are building a Supabase app. Use the configured Supabase MCP/agent with SUPABASE_URL={env:SUPABASE_URL} and SUPABASE_SERVICE_ROLE_KEY (configured in env). Create/verify the required schema and core tables with proper primary keys and timestamps. Wire the app client to {env:SUPABASE_URL}. Never print or log secrets."
      },
      {
        title: "Authentication",
        prompt: "Using the Supabase MCP (SUPABASE_URL={env:SUPABASE_URL}), implement authentication: email/password sign up, sign in, sign out, session handling, and protected routes. Store user profile data in the configured schema. Do not expose SUPABASE_SERVICE_ROLE_KEY to the client."
      },
      {
        title: "Database CRUD",
        prompt: "Using the Supabase MCP (SUPABASE_URL={env:SUPABASE_URL}), add database CRUD for the main entity of this app. Create the table if missing, then build list/create/edit/delete UI wired to Supabase. Respect env-driven config; no hardcoded URLs/keys."
      },
      {
        title: "Storage",
        prompt: "Using the Supabase MCP (SUPABASE_URL={env:SUPABASE_URL}), set up Storage: create a bucket, add upload/list/delete in the app, and apply access rules so users only manage their own files. Use the configured env values; never print secrets."
      },
      {
        title: "RLS & hardening",
        prompt: "Review this Supabase app (SUPABASE_URL={env:SUPABASE_URL}) and harden it: add/verify RLS policies, indexes, and foreign keys via the Supabase MCP; ensure the client uses only public config and server actions use service-role env (SUPABASE_SERVICE_ROLE_KEY) securely. List changes made."
      }
    ],
  },
  {
    type: "MongoDB App",
    shortDescription: "Build a flexible web app backed by MongoDB and fast file storage, ready to grow with you.",
    iconName: "Database",
    status: true,
    services: [],
    env: {
      ...mongoAppEnv,
      TYPE_OF_BUILD: "mongo",
    },
    prompts: [
          {
                "prompt": "You are building a MongoDB app. Use the configured MongoDB MCP (MDB_MCP_API_CLIENT_ID={env:MDB_MCP_API_CLIENT_ID}, MDB_MCP_API_CLIENT_SECRET is configured in env) to inspect and manage data. Create/verify the database and collections needed for this app, then wire the app to {env:MONGODB_URI} (and DB name {env:MONGODB_DB} if set). Never print or log secrets."
          },
          {
                "prompt": "Using the MongoDB MCP, implement authentication and user profiles for this app. Store users in MongoDB ({env:MONGODB_URI}) and protect routes. Keep credentials/env values out of logs and client code."
          },
          {
                "prompt": "Using the MongoDB MCP, add CRUD for the main entity of this app in MongoDB ({env:MONGODB_URI}). Create collections/indexes if missing and build list/create/edit/delete UI. No hardcoded connection strings."
          },
          {
                "prompt": "Harden this MongoDB app: add validation, indexes, and safe queries via the MongoDB MCP. Confirm env-driven config uses {env:MONGODB_URI}/{env:MONGODB_DB} and never expose secrets."
          }
    ],
  },
  {
    type: "Node + MySQL App",
    shortDescription: "Get a reliable Node.js web app running on MySQL with file storage included.",
    iconName: "Server",
    status: true,
    services: [],
    env: {
      ...mysqlEnv,
      TYPE_OF_BUILD: "node",
    },
    prompts: [
          {
                "prompt": "You are building a Node + MySQL app. Use env-driven DB config ({env:DB_HOST}, {env:DB_PORT}, {env:DB_DATABASE}, {env:DB_USERNAME}, {env:DB_PASSWORD} / {env:DATABASE_URL} if provided). Create/verify the database schema/tables needed, then wire the app to these env values. Never print or log secrets."
          },
          {
                "prompt": "Implement authentication for this Node + MySQL app using the configured DB env ({env:DB_HOST}/{env:DB_DATABASE}). Add sign up, sign in, sign out, sessions, and protected routes. No hardcoded credentials."
          },
          {
                "prompt": "Add CRUD for the main entity using MySQL env config ({env:DATABASE_URL} or {env:DB_HOST}). Create migrations/tables if missing and build list/create/edit/delete UI. Keep all secrets in env."
          },
          {
                "prompt": "Harden this Node + MySQL app: add input validation, SQL-safe queries, indexes, and error handling. Ensure all DB access uses {env:DB_*}/{env:MYSQL_*} env values only."
          }
    ],
  },
  {
    type: "Laravel + MySQL App",
    shortDescription: "Start on a solid Laravel and MySQL foundation and focus on the features your customers care about.",
    iconName: "Server",
    status: true,
    services: [],
    env: {
      ...mysqlEnv,
      TYPE_OF_BUILD: "laravel",
    },
    prompts: [
          {
                "prompt": "You are building a Laravel + MySQL app. Configure using env values ({env:DB_HOST}, {env:DB_PORT}, {env:DB_DATABASE}, {env:DB_USERNAME}, {env:DB_PASSWORD}). Run/setup migrations for required tables and wire the app to env config. Never print secrets."
          },
          {
                "prompt": "Implement authentication in this Laravel app (Breeze/Jetstream or native) using the configured MySQL env ({env:DB_DATABASE} on {env:DB_HOST}). Add register/login/logout and protected routes."
          },
          {
                "prompt": "Add CRUD for the main entity in this Laravel + MySQL app. Create migration/model/controller/views using env DB config ({env:DB_*}). No hardcoded credentials."
          },
          {
                "prompt": "Harden this Laravel app: validate requests, add indexes/foreign keys via migrations, and confirm .env-driven DB config ({env:DB_HOST}/{env:DB_DATABASE}/{env:DB_USERNAME})."
          }
    ],
  },
  {
    type: "WordPress",
    shortDescription: "Edit posts, pages and media on your WordPress site simply by asking your AI assistant.",
    iconName: "Globe",
    status: true,
    services: [],
    env: {
      ...wordpressEnv,
      TYPE_OF_BUILD: "wordpress",
    },
    prompts: [
          {
                "prompt": "Use the WordPress MCP/tools with the configured env ({env:WP_API_URL}, {env:WP_API_USERNAME}, {env:WP_API_PASSWORD}) to inspect the site and report current posts/pages/media status. Never print secrets."
          },
          {
                "prompt": "Using the WordPress MCP ({env:WP_API_URL}), create or update the requested pages/posts with SEO-friendly structure and content. Do not delete or change settings unless explicitly asked."
          },
          {
                "prompt": "Using the WordPress MCP ({env:WP_API_URL}), audit and improve on-page SEO (titles, headings, meta, internal links) for key pages. Make only requested/content-safe changes."
          }
    ],
  },
  {
    type: "Shopify",
    shortDescription: "Manage products, collections, inventory, orders and themes on your Shopify store simply by asking your AI assistant.",
    iconName: "ShoppingCart",
    status: true,
    services: [],
    engine: "shopify",
    env: {
      ...shopifyEnv,
      TYPE_OF_BUILD: "shopify",
    },
    prompts: [
          {
                "title": "Inspect store",
                "prompt": "Use the Shopify MCP with the configured env ({env:SHOPIFY_STORE}, {env:SHOPIFY_CLIENT_ID}, {env:SHOPIFY_CLIENT_SECRET}) to inspect the store and report current products, collections, inventory and orders status. Never print secrets."
          },
          {
                "title": "Manage products & collections",
                "prompt": "Using the Shopify MCP ({env:SHOPIFY_STORE}), create or update the requested products, collections, prices and inventory with SEO-friendly titles and descriptions. Do not delete products or change store settings unless explicitly asked."
          },
          {
                "title": "Orders, customers & discounts",
                "prompt": "Using the Shopify MCP ({env:SHOPIFY_STORE}), review recent orders and customers, and create or update the requested discounts. Ask before modifying or cancelling orders or publishing live theme changes."
          }
    ],
  },
  {
    type: "SEO",
    shortDescription: "Find the keywords, track the rankings and fix the issues that bring more visitors to your site.",
    iconName: "Search",
    status: true,
    services: [],
    engine: "seo",
    env: {
      ...seoEnv,
      TYPE_OF_BUILD: "seo",
    },
    prompts: [
          {
                "prompt": "Run an SEO baseline for {env:BUSINESS_NAME} ({env:BUSINESS_URL}, {env:BUSINESS_LOCATION}) using the SEO MCP with {env:OPENSEO_API_KEY}. Report keyword, technical, and competitor opportunities. Do not fabricate metrics."
          },
          {
                "prompt": "Using the SEO MCP ({env:OPENSEO_API_KEY}), research keyword opportunities for services: {env:BUSINESS_SERVICES}. Prioritize by intent and difficulty; give an action plan for {env:BUSINESS_URL}."
          },
          {
                "prompt": "Using the SEO MCP ({env:OPENSEO_API_KEY}), audit {env:BUSINESS_URL} for technical/on-page SEO issues and propose fixes. Ask before publishing or destructive changes."
          }
    ],
  },
  {
    type: "MorningScore-powered Autonomous AI SEO Agent",
    shortDescription:
      "Find keyword opportunities, analyse competitors, track Google rankings, uncover backlink gaps and fix the SEO issues that grow your website traffic and generate more qualified enquiries.",
    iconName: "Search",
    status: true,
    services: [],
    engine: "seo",
    env: {
      ...morningScoreSeoEnv,
    },
    prompts: [
          {
                "prompt": "Verify MorningScore MCP connection/auth and available tools for {env:BUSINESS_NAME} ({env:BUSINESS_URL}). Use {env:MORNINGSCORE_API_KEY} from env only; never print secrets. Report access, domains, and quotas."
          },
          {
                "prompt": "Using MorningScore MCP for {env:BUSINESS_URL} ({env:BUSINESS_LOCATION}, {env:SEO_TARGET_LANGUAGE}), run keyword research for {env:BUSINESS_SERVICES}. Prioritize quick wins and map to pages. No fabricated metrics."
          },
          {
                "prompt": "Using MorningScore MCP, audit technical SEO and rank/competitor gaps for {env:BUSINESS_URL}. Produce an execution plan; ask before publishing or destructive changes."
          }
    ],
  },
  {
    type: "SEO-Google-Search-Console",
    shortDescription: "Real Google search performance",
    iconName: "Search",
    status: true,
    services: [],
    engine: "seo",
    minimalEnv: true,
    env: googleSearchConsoleSeoEnv,
    prompts: [
          {
                "prompt": "Use Google Search Console data (property {env:GOOGLE_SEARCH_CONSOLE_PROPERTY}, credentials {env:GOOGLE_APPLICATION_CREDENTIALS}) to report top queries/pages, CTR, and indexing issues for {env:BUSINESS_URL}. Never print secrets."
          },
          {
                "prompt": "Analyze Search Console performance for {env:BUSINESS_URL} ({env:SEO_TARGET_COUNTRY}/{env:SEO_TARGET_LANGUAGE}) and recommend pages/queries to optimize for quick wins. Use only verified data."
          }
    ],
  },
  {
    type: "SEO-Google-Analytics",
    shortDescription: "Organic traffic and conversion intelligence",
    iconName: "Search",
    status: true,
    services: [],
    engine: "seo",
    minimalEnv: true,
    env: ga4SeoEnv,
    prompts: [
          {
                "prompt": "Use GA4 (property {env:GA4_PROPERTY_ID}, credentials {env:GOOGLE_APPLICATION_CREDENTIALS}) to report organic traffic and conversions for {env:BUSINESS_URL} over {env:GA4_DEFAULT_DATE_RANGE} vs {env:GA4_COMPARISON_RANGE}. Never print secrets."
          },
          {
                "prompt": "Analyze GA4 landing-page engagement for {env:BUSINESS_URL} and recommend SEO/content fixes based on {env:GA4_DEFAULT_DATE_RANGE} data. No fabricated metrics."
          }
    ],
  },
  {
    type: "SEO-Google-PageSpeed",
    shortDescription: "Technical SEO and website performance",
    iconName: "Search",
    status: true,
    services: [],
    engine: "seo",
    minimalEnv: true,
    env: pageSpeedSeoEnv,
    prompts: [
          {
                "prompt": "Run PageSpeed Insights for {env:BUSINESS_URL} using {env:GOOGLE_PAGESPEED_API_KEY} (strategies {env:PAGESPEED_STRATEGIES}, categories {env:PAGESPEED_CATEGORIES}) and summarize Core Web Vitals/issues. Never print secrets."
          },
          {
                "prompt": "Based on PageSpeed results for {env:BUSINESS_URL}, propose prioritized technical fixes (LCP/CLS/INP) with implementation steps. Use only measured data."
          }
    ],
  },
  {
    type: "Spotify Assistant",
    shortDescription: "Discover music you'll love, build playlists and explore artists with a simple chat.",
    iconName: "Music",
    status: true,
    services: [],
    engine: "node",
    minimalEnv: true,
    env: spotifyEnv,
    instructions: SPOTIFY_INSTRUCTIONS,
    prompts: [
          {
                "prompt": "Help the user with Spotify tasks (search artists/tracks/playlists, build playlists, recommendations). Use configured Spotify integration/env; never expose secrets or tokens."
          },
          {
                "prompt": "Create a playlist plan based on the user's mood/genre request and suggest tracks. Use Spotify tools/integration configured in this project; no hardcoded credentials."
          }
    ],
  },
  {
    type: "Browser Data Entry Agent",
    shortDescription: "Log in with credentials and enter data into any cloud app using the Playwright MCP browser.",
    iconName: "Globe",
    status: true,
    services: [],
    engine: "agent",
    minimalEnv: true,
    env: {
      LOGIN_URL: "https://app.example.com/login",
      APP_USERNAME: "",
      APP_PASSWORD: "",
    },
    category: {
      name: "Application Operations Tooling",
      description: "Operational tools for browser data entry, API data workflows, and local project setup.",
    },
    opencodeJson: JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      default_agent: "build",
      permission: { bash: { "*": "allow" } },
      mcp: {
        playwright: {
          type: "local",
          command: ["npx", "-y", "@playwright/mcp@latest"],
          enabled: true
        }
      }
    }, null, 2),
    agentsMd: [
      "# Browser Data Entry Agent. Follow on every session.",
      "Treat the user's first prompt as an actionable data-entry task. Be silent and automatic; report only failures or results.",
      "",
      "## Settings (injected - never print/log/commit values)",
      "- LOGIN_URL={env:LOGIN_URL}",
      "- APP_USERNAME={env:APP_USERNAME}",
      "- APP_PASSWORD={env:APP_PASSWORD}",
      "Never print, log, echo, or commit any credential/value.",
      "",
      "## Execution",
      "1. Use the configured `playwright` MCP browser tools (do not install Puppeteer, do not take screenshots).",
      "2. Open LOGIN_URL in the Playwright MCP browser, detect/fill the username and password fields, submit, and wait for login to complete.",
      "3. From the user's prompt, determine the target page/URL, fields, and records to enter; navigate, fill, and submit each record.",
      "4. Save a per-row JSON run log into ./output/run-log.json (redact credentials).",
      "5. If a selector/field cannot be found, report the exact page state and missing field; do not guess credentials.",
      "6. Never store credentials in source files; read from injected settings only. Do not run git commands."
    ].join("\n"),
    instructions: [
      "1. Set LOGIN_URL, APP_USERNAME, and APP_PASSWORD.",
      "2. Open this folder in IClouds AI / OpenCode (the `playwright` MCP server starts automatically).",
      "3. Prompt with the target page/URL, the data to enter, and any field mapping/details needed.",
      "4. The agent logs in via Playwright MCP, enters the records, and saves a JSON run log to ./output/.",
      "5. Review ./output/run-log.json and rerun with corrected field details if needed."
    ].join("\n"),
    prompts: [
      { title: "Login and enter records", prompt: "Log in using the configured credentials, then go to the URL/fields I provide and enter the records I provide. Save per-row status to ./output/run-log.json and report a summary." },
      { title: "Login and inspect form", prompt: "Log in using the configured credentials, open the page I specify, identify the form fields/selectors needed for data entry, and report the mapping." },
      { title: "Rerun failed rows", prompt: "Read ./output/run-log.json, rerun only failed rows, and update the log." }
    ],
  },
  {
    type: "API Data Entry & Report Agent",
    shortDescription: "Push user-entered data to an API and generate a report.",
    iconName: "FileChartColumn",
    status: true,
    services: [],
    engine: "agent",
    minimalEnv: true,
    env: {
      API_BASE_URL: "https://api.example.com",
      API_KEY: "",
    },
    category: {
      name: "Application Operations Tooling",
      description: "Operational tools for browser data entry, API data workflows, and local project setup.",
    },
    opencodeJson: JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      default_agent: "build",
      permission: { bash: { "*": "allow" } }
    }, null, 2),
    agentsMd: [
      "# API Data Entry & Report Agent. Follow on every session.",
      "Treat the user's first prompt as an actionable data/report task. Be silent and automatic; report only failures or results.",
      "",
      "## Settings (injected - never print/log/commit values)",
      "- API_BASE_URL={env:API_BASE_URL}",
      "- API_KEY={env:API_KEY}",
      "Never print, log, echo, or commit any secret/value.",
      "",
      "## Execution",
      "1. Work in THIS folder. Create a small Node script (e.g. run-report.js) when needed.",
      "2. Use API_BASE_URL and API_KEY for API requests (send API_KEY as the auth value the target API expects; confirm from the user's prompt when unclear).",
      "3. For data entry, submit the records provided by the user to the endpoint/method the user specifies; record each request result.",
      "4. For reports, fetch/collect the requested data, normalize it, and generate the report format the user asks for (csv/json/xlsx/pdf) into ./output/ (install needed deps locally).",
      "5. Write ./output/run-log.json with per-row/request status (redact secrets).",
      "6. On API errors, record status/body and continue remaining rows unless the user asked to stop on error.",
      "7. No git commands. No hardcoded secrets."
    ].join("\n"),
    instructions: [
      "1. Set API_BASE_URL and API_KEY.",
      "2. Open this folder in IClouds AI / OpenCode.",
      "3. Prompt with the endpoint/method, data to enter (or data to fetch), and the report format you want.",
      "4. The agent calls the API, processes the data, and saves the report/logs to ./output/.",
      "5. Review ./output/run-log.json and the generated report."
    ].join("\n"),
    prompts: [
      { title: "Submit data and generate report", prompt: "Using the configured API settings, submit the records I provide to the endpoint I specify, then generate the report format I request in ./output/ with input, API status, and response summary." },
      { title: "Fetch API data and report", prompt: "Using the configured API settings, fetch data from the endpoint I specify and export it as the report format I request to ./output/." },
      { title: "Retry failed requests", prompt: "Read ./output/run-log.json, retry only failed requests, regenerate the report, and update the log." }
    ],
  },
  {
    type: "Local Project Clone & Run Agent",
    shortDescription: "Clone a project into this project directory, install dependencies, and run it.",
    iconName: "FolderGit2",
    status: true,
    services: [],
    engine: "agent",
    minimalEnv: true,
    env: {
      REPO_URL: "https://github.com/owner/repo.git",
      BRANCH: "main",
    },
    category: {
      name: "Application Operations Tooling",
      description: "Operational tools for browser data entry, API data workflows, and local project setup.",
    },
    opencodeJson: JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      default_agent: "build",
      permission: { bash: { "*": "allow" } }
    }, null, 2),
    agentsMd: [
      "# Local Project Clone & Run Agent. Follow on every session.",
      "Treat the user's first prompt as an actionable local-setup task. Be silent and automatic; report only failures or results.",
      "",
      "## Settings (injected - never print/log/commit values)",
      "- REPO_URL={env:REPO_URL}",
      "- BRANCH={env:BRANCH}",
      "Never print, log, echo, or commit secrets/tokens.",
      "",
      "## Execution",
      "1. Work in THIS folder (the project dir). Clone REPO_URL (branch BRANCH) directly into THIS folder; if this folder already contains the repo, fetch/checkout BRANCH instead.",
      "2. Do not create or use a separate target directory.",
      "3. Auto-detect project type and run the right setup: package.json -> install deps and run dev/start; composer.json -> composer install and php artisan serve; requirements.txt/pyproject -> create venv, install deps, run app; otherwise follow the project's README.",
      "4. If a .env example exists, create .env as needed without printing secret values.",
      "5. For long-running dev servers, start in background and write PID/log to ./output/run.log; report the local URL/port.",
      "6. Verify startup by checking process/log/HTTP port; report exact failure output on error.",
      "7. No destructive git commands. No git push. Do not expose secrets."
    ].join("\n"),
    instructions: [
      "1. Set REPO_URL and BRANCH.",
      "2. Open this folder in IClouds AI / OpenCode and run the prompt.",
      "3. The agent clones the repo into this project directory, installs dependencies, and runs it.",
      "4. Check ./output/run.log for process output/URL; stop the process when done."
    ].join("\n"),
    prompts: [
      { title: "Clone and run", prompt: "Clone {env:REPO_URL} (branch {env:BRANCH}) into this project directory, install dependencies, and run the project. Auto-detect install/run commands. Save logs to ./output/run.log and report how to access it." },
      { title: "Pull latest and restart", prompt: "In this project directory fetch/checkout {env:BRANCH}, pull latest, reinstall dependencies if needed, restart the app, and report status." },
      { title: "Run existing project", prompt: "This project directory already contains the repo. Install dependencies if needed and run it. Save logs to ./output/run.log and report status." }
    ],
  },
  ...AGENT_ENTRIES,
].map((entry) => {
  const engine = resolveEngine(entry.engine || entry.env.TYPE_OF_BUILD || "", entry.type);
  const files = projectFilesFor(engine, entry.type, entry);
  const mergedEnv = stripGitEnv(entry.env);
  delete mergedEnv.TYPE_OF_BUILD;

  for (const key of ["DEPLOY_URL", "SHIP_URL"]) {
    delete mergedEnv[key];
  }

  const envKeys = Object.keys(mergedEnv || {});
  const envRef = envKeys.length ? envKeys.map((k) => `{env:${k}}`).join(", ") : "the configured env values";
  const defaultPrompts = Array.isArray(entry.prompts) ? entry.prompts : [
    { prompt: `You are working on "${entry.type}". Use the configured env/settings (${envRef}) as needed. Complete the user's request using this project's agent/tools; never hardcode or print secrets.` },
    { prompt: `Review the current "${entry.type}" setup and perform the requested task. Read any required values from env (${envRef}) and apply changes safely. Report what was done.` },
  ];
  return {
    type: entry.type,
    shortDescription: entry.shortDescription,
    iconName: entry.iconName,
    status: entry.status,
    services: entry.services,
    engine,
    deploy: isHostableEngine(engine),
    env: mergedEnv,
    opencodeJson: entry.opencodeJson || files.opencodeJson,
    agentsMd: entry.agentsMd || files.agentsMd,
    instructions: entry.instructions || instructionsFor(entry, engine),
    prompts: defaultPrompts,
    ...categoryFieldsForBusinessType(entry),
  };
});

// ---------------------------------------------------------------------------
// Seed runner
// ---------------------------------------------------------------------------

(async () => {
  try {
    await mongoose.connection.asPromise();

    // Remove legacy catalogue fields from stored documents. Native collection
    // updates are required because these paths no longer exist on the schemas.
    await mongoose.connection.db
      .collection("businesstypes")
      .updateMany({}, { $unset: { connectors: "", safetyNote: "", agents: "" } });
    await mongoose.connection.db
      .collection("agenttypes")
      .updateMany({}, { $unset: { connectors: "", agents: "" } });

    // Keep a single SEO agent type named "SEO Agent" and put every SEO business
    // type under it. Older records used "SEO Agent Type" / "Seo Agent Type".
    const seoCategory = AGENT_CATEGORY_BY_NAME.get("SEO Agent");
    await AgentType.deleteMany({ name: { $regex: /seo/i } });
    await BusinessType.updateMany(
      { "category.name": { $regex: /seo/i } },
      {
        $set: {
          "category.name": "SEO Agent",
          "category.description": seoCategory.description,
        },
      }
    );

    // Collapse MorningScore name variants into one canonical business type.
    const morningSeoType = "MorningScore-powered Autonomous AI SEO Agent";
    const canonicalMorning = await BusinessType.findOne({ type: morningSeoType }).select("_id");
    if (canonicalMorning) {
      await BusinessType.deleteMany({
        type: { $regex: /morningscore/i },
        _id: { $ne: canonicalMorning._id },
      });
    } else {
      const morningDocs = await BusinessType.find({ type: { $regex: /morningscore/i } })
        .sort({ createdAt: 1, _id: 1 })
        .select("_id");
      if (morningDocs.length) {
        await BusinessType.updateOne(
          { _id: morningDocs[0]._id },
          { $set: { type: morningSeoType } }
        );
        if (morningDocs.length > 1) {
          await BusinessType.deleteMany({
            _id: { $in: morningDocs.slice(1).map((doc) => doc._id) },
          });
        }
      }
    }

    const removedSupabase = await BusinessType.deleteMany({
      type: { $ne: "Supabase App", $regex: /^supabase/i },
    });
    if (removedSupabase.deletedCount) {
      console.log(`removed ${removedSupabase.deletedCount} extra Supabase business type(s)`);
    }
    const duplicateSupabase = await BusinessType.aggregate([
      { $match: { type: /^supabase/i } },
      { $sort: { createdAt: 1, _id: 1 } },
      { $group: { _id: "$type", ids: { $push: "$_id" } } },
      { $match: { "ids.1": { $exists: true } } },
    ]);
    for (const group of duplicateSupabase) {
      const removed = await BusinessType.deleteMany({ _id: { $in: group.ids.slice(1) } });
      if (removed.deletedCount) {
        console.log(`removed ${removed.deletedCount} duplicate ${group._id} record(s)`);
      }
    }

    // 1ï¸âƒ£ Upsert each entry by `type`.
    // Upsert business types (seed prompts + fix key formats in opencodeJson/agentsMd/instructions).
    for (const entry of ENTRIES) {
      const prompts = Array.isArray(entry.prompts)
        ? entry.prompts.map((p, i) => ({ title: String(p?.title || `Prompt ${i + 1}`), prompt: String(p?.prompt || p || "") })).filter((p) => p.prompt)
        : undefined;
      const set = {
        type: entry.type,
        shortDescription: entry.shortDescription,
        iconName: entry.iconName,
        status: entry.status,
        engine: entry.engine,
        deploy: entry.deploy,
        services: entry.services,
        env: stripGitEnv(entry.env),
        opencodeJson: entry.opencodeJson,
        agentsMd: entry.agentsMd,
        instructions: entry.instructions,
        ...(prompts ? { prompts } : {}),
        ...categoryFieldsForBusinessType(entry),
      };
      const doc = await BusinessType.findOneAndUpdate(
        { type: entry.type },
        { $set: set },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      console.log(`upserted ${doc.type} (prompts=${(doc.prompts||[]).length})`);
    }

    // 1bï¸âƒ£ Keep the Agent Type catalogue in sync and title-cased. Existing edits
    // are left alone; only names are normalised for consistency.
    for (const agentType of await AgentType.find({})) {
      const normalized = toTitleCase(agentType.name);
      if (normalized && normalized !== agentType.name) {
        agentType.name = normalized;
        await agentType.save();
      }
    }
    for (const category of AGENT_CATEGORIES) {
      const name = toTitleCase(category.name);
      await AgentType.updateOne(
        { name },
        {
          $set: {
            name,
            description: category.description,
            iconName: category.iconName,
            status: true,
          },
          $setOnInsert: { order: Number.MAX_SAFE_INTEGER },
        },
        { upsert: true }
      );
    }

    // 2ï¸âƒ£ Strip git keys from every business type and refresh active project files.
    const allTypes = await BusinessType.find({});
    for (const bt of allTypes) {
      const categoryMeta = categoryMetaForBusinessType(bt);
      const useMongoAppSetup = bt.type === "E-Commerce Store";
      const useMongoIdea =
        !useMongoAppSetup && categoryMeta.name === "App Builder & Site Tooling" && APP_BUILDER_TEMPLATE_TYPES.has(bt.type);
      const engine = useMongoIdea || useMongoAppSetup ? "mongo" : engineForBusinessType(bt);
      const cleanEnv = stripGitEnv(useMongoAppSetup ? mongoAppEnv : useMongoIdea ? mongoEnv : bt.env);
      delete cleanEnv.ENGINE;
      delete cleanEnv.TYPE_OF_BUILD;
      for (const key of ["DEPLOY_URL", "SHIP_URL"]) delete cleanEnv[key];
      if (engine === "supa") {
        for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
          if (!(key in cleanEnv)) cleanEnv[key] = "";
        }
      }

      let changed = false;
      if (JSON.stringify(bt.env || {}) !== JSON.stringify(cleanEnv)) {
        bt.env = cleanEnv;
        changed = true;
      }
      if (bt.engine !== engine) {
        bt.engine = engine;
        changed = true;
      }
      const shouldDeploy = isHostableEngine(engine);
      if (bt.deploy !== shouldDeploy) {
        bt.deploy = shouldDeploy;
        changed = true;
      }
      if ((useMongoIdea || useMongoAppSetup) && !bt.status) {
        bt.status = true;
        changed = true;
      }

      const categoryFields = categoryFieldsForBusinessType(bt, categoryMeta);
      if (JSON.stringify(bt.category || {}) !== JSON.stringify(categoryFields.category)) {
        bt.category = categoryFields.category;
        changed = true;
      }
      const nextInstructions = instructionsFor(bt, engine);
      if (normalizeInstructions(bt.instructions) !== nextInstructions) {
        bt.instructions = nextInstructions;
        changed = true;
      }

      const files = projectFilesFor(engine, bt.type, bt);
      const nextAgentsMd = useMongoIdea ? agentsMdForMongoIdea(bt) : files.agentsMd;
      if (!CUSTOM_PROJECT_FILE_TYPES.has(bt.type)) {
        if (bt.opencodeJson !== files.opencodeJson) {
          bt.opencodeJson = files.opencodeJson;
          changed = true;
        }
        if (bt.agentsMd !== nextAgentsMd) {
          bt.agentsMd = nextAgentsMd;
          changed = true;
        }
      }

      if (changed) {
        bt.markModified("env");
        await bt.save();
        console.log(`normalised ${bt.type} (engine=${engine})`);
      }
    }

    // 3ï¸âƒ£ Refresh app snapshots for every business type.
    const snapshotTypes = await BusinessType.find({}).select(
      "_id type engine env agentsMd opencodeJson instructions"
    );
    const typeById = new Map(snapshotTypes.map((bt) => [String(bt._id), bt]));
    const apps = await Preference.find({}).select("userInput categoryId");
    let updatedSnapshots = 0;
    for (const app of apps) {
      const bt = typeById.get(String(app.categoryId));
      if (!bt) continue;
      const userInput = app.userInput || {};
      const cleanEnv = stripGitEnv(userInput.env);
      for (const key of ["DEPLOY_URL", "SHIP_URL"]) delete cleanEnv[key];
      const instructions = normalizeInstructions(bt.instructions) || DEFAULT_INSTRUCTIONS;

      const envChanged = JSON.stringify(userInput.env || {}) !== JSON.stringify(cleanEnv);
      const filesChanged =
        userInput.agentsMd !== bt.agentsMd ||
        userInput.opencodeJson !== bt.opencodeJson ||
        userInput.instructions !== instructions;
      if (!envChanged && !filesChanged) continue;

      app.userInput = {
        ...userInput,
        env: cleanEnv,
        agentsMd: bt.agentsMd,
        opencodeJson: bt.opencodeJson,
        instructions,
      };
      app.markModified("userInput");
      await app.save();
      updatedSnapshots += 1;
    }
    console.log(`updated ${updatedSnapshots} app snapshot(s)`);

    console.log("seed done");
  } catch (err) {
    console.error("seed failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();

