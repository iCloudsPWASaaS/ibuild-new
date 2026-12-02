const mongoose = require("mongoose");


const sectionSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true
  },
  type: {
    type: String,
    required: true
  },
  variant: {
    type: String,
    default: "default"
  },
  visible: {
    type: Boolean,
    default: true
  },
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, { _id: false });

const pageSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  slug: {
    type: String,
    default: ""
  },
  sections: {
    type: [sectionSchema],
    default: []
  }
}, { _id: false });

const preferenceSchema = new mongoose.Schema(
{
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },

  subscriptionId: { 
    type: mongoose.Schema.Types.ObjectId,
    ref: "UserSubscription",
    required: true
  },

  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "BusinessType"
  },

  businessType: {
    type: String,
    default: ""
  },

  name: {
    type: String,
    required: true
  },

  status: {
    type: String,
    enum: ["draft", "published"],
    default: "draft"
  },

   // =========================
  // 🔥 USER SELECTION (NEW)
  // =========================
  userInput: {
    pages: {
      type: [String], // ["home", "about", "contact"]
      default: []
    },

    sections: {
      type: [String], // ["hero", "features", "faq"]
      default: []
    },

    // ===== OpenCode / AI-app generation flow (generateAppOpencode, getAppStatus) =====
    appId: {
      type: String,
      default: null
    },

    url: {
      type: String,
      default: null
    },

    prompt: {
      type: String,
      default: null
    },

    status: {
      type: String,
      default: null
    },

    // The Coolify app(s) this app owns — one per service. Each entry carries
    // the Coolify uuid so the app can be inspected/deleted later. (This field
    // was missing from the schema, so Mongoose silently stripped it on save
    // and the UUIDs were lost.)
    deploy: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },

    // What was provisioned for this app (schema / bucket / mysql database).
    provision: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    // The git branch the agent pushes to. Coolify builds from it.
    branch: {
      type: String,
      default: null
    },

    // Size of the branch tree measured when the app is shipped. This is the
    // deploy source size used for the plan's storage limit.
    deploySizeBytes: {
      type: Number,
      default: 0
    },

    deploySizeMB: {
      type: Number,
      default: 0
    },

    // Where deploySizeBytes came from. "docker" means the container image,
    // writable layer, and named volumes were measured on the host.
    deploySizeSource: {
      type: String,
      default: null
    },

    // Set once the deploy size has been measured, so legacy apps are
    // backfilled lazily without re-measuring on every status poll.
    deploySizeMeasuredAt: {
      type: Date,
      default: null
    },

    buildError: {
      type: String,
      default: null
    },

    // The FULL app env copied from the business type at creation, saved as a
    // snapshot. The user can edit it from the preview page; their saved map
    // becomes the source of truth for the exported .env.
    env: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },

    // True once the generated project files have been snapshotted onto this
    // Preference. Legacy docs are migrated on their first status fetch.
    filesReady: {
      type: Boolean,
      default: false
    },

    // "How to use" steps generated from the business type and saved with the app.
    instructions: {
      type: String,
      default: ""
    },

    // Per-app AGENTS.md / opencode.json content. Generated at creation from the
    // business type, then overwritten by the user's edits from the frontend.
    agentsMd: {
      type: String,
      default: null
    },

    opencodeJson: {
      type: String,
      default: null
    }
  },
  // 🔥 USER + FINAL CONFIG
  config: {

    // ===== USER INPUT =====
    site: {
      websiteName: { type: String, default: "" },
      description: { type: String, default: "" },
      industry: { type: String, default: "" }
    },

    theme: {
      primaryColor: { type: String, default: "" },
      secondaryColor: { type: String, default: "" },
      accent: { type: String, default: "" },
      backgroundColor: { type: String, default: "" }
    },

    typography: {
      font: { type: String, default: "" },
      headingSize: { type: String, default: "" },
      fontWeight: { type: String, default: "" },
      lineSpacing: { type: String, default: "" }
    },

    layout: {
      containerWidth: { type: String, default: "" },
      sectionSpacing: { type: String, default: "" },
      borderRadius: { type: String, default: "" }
    },

    branding: {
      logo: { type: String, default: "" },
      favicon: { type: String, default: "" }
    },

    ui: {
      buttonStyle: { type: String, default: "" },
      brandTone: { type: String, default: "" },
      designStyle: { type: String, default: "" },
      contentLength: { type: String, default: "" }
    },

    animations: {
      style: { type: String, default: "" }
    },

    // ===== AI GENERATED =====
    pages: {
      type: [pageSchema],
      default: []
    }
  },

  // Export
  zipUrl: {
    type: String,
    default: ""
  },
    // Export
  thumbnail: {
    type: String,
    default: ""
  }

},
{ timestamps: true }
);

module.exports = mongoose.model("Preference", preferenceSchema);