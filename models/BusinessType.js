const mongoose = require("mongoose");

const BusinessSchema = new mongoose.Schema({
  type: { type: String, required: true },
    shortDescription: {
      type: String,
      trim: true,
      default: ""
    },

    iconName: {
      type: String,
      trim: true,
      default: ""
    },
  status: { type: Boolean, default: true },
  engine: { type: String, trim: true, default: "" },
  // Whether apps generated from this business type get a Coolify deployment
  // (and a DEPLOY_URL in their .env). Config-only types set this to false.
  deploy: { type: Boolean, default: true },
  // The app layout this business type produces. Each entry becomes its own
  // Coolify application (its own base directory inside the repo). Empty means a
  // single service at the repo root. Examples:
  //   Next.js        -> [{ name: "web", baseDir: "/", port: 3000 }]
  //   Node API + Next -> [{ name: "api", baseDir: "api", port: 5000, subdomainPrefix: "api-" },
  //                       { name: "web", baseDir: "web", port: 3000 }]
  //   Laravel + Vite -> single service at "/" (Vite built into the Laravel app)
  services: {
    type: [
      new mongoose.Schema(
        {
          name: { type: String, trim: true, required: true },
          baseDir: { type: String, trim: true, default: "/" },
          port: { type: Number, default: 3000 },
          subdomainPrefix: { type: String, trim: true, default: "" },
        },
        { _id: false }
      ),
    ],
    default: [],
  },
  // ===== Generated opencode project (per business type) =====
  // These are the source of truth for an app's exported project. Editing a
  // business type updates every app generated from it. Precedence for .env is:
  //   engine defaults < business type env < per-app user overrides
  env: { type: mongoose.Schema.Types.Mixed, default: {} },
  // Full opencode.json text copied into the exported project.
  opencodeJson: { type: String, default: "" },
  // Full AGENTS.md text copied into the exported project.
  agentsMd: { type: String, default: "" },
  // "How to use" steps shown to the client as plain text.
  instructions: { type: String, default: "" },
  // Built-in prompts per service. `prompt` can reference env via {env:VAR} and
  // app placeholders like {{appId}} / app_appid, which are resolved at export/use.
  prompts: {
    type: [
      new mongoose.Schema(
        {
          title: { type: String, trim: true, default: "" },
          prompt: { type: String, default: "" },
        },
        { _id: false }
      ),
    ],
    default: [],
  },
  // Linked agent type. This is the source of truth for the category; renaming
  // the AgentType propagates to every business type that references it.
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AgentType",
    default: null,
    index: true,
  },
  // Denormalised snapshot of the linked agent type, kept in sync on save and
  // whenever the AgentType is renamed. Serves as a fallback for legacy records
  // that predate `categoryId`.
  category: {
    name: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
  },
}, { timestamps: true });

module.exports = mongoose.model("BusinessType", BusinessSchema);
