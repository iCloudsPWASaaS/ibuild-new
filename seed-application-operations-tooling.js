const mongoose = require("mongoose");
require("./config/db");
const BusinessType = require("./models/BusinessType");
const AgentType = require("./models/AgentType");

// Safe seed: upserts ONLY these 3 business types + their AgentType category.
// Does NOT modify/delete any other records.

const CATEGORY = {
  name: "Application Operations Tooling",
  description: "Operational tools for browser data entry, API data workflows, and local project setup.",
  iconName: "Wrench",
  status: true,
};

const ENTRIES = [
  {
    type: "Browser Data Entry Agent",
    shortDescription: "Log in with credentials and enter data into any cloud app using the Playwright MCP browser.",
    iconName: "Globe",
    status: true,
    services: [],
    engine: "agent",
    deploy: false,
    env: {
      LOGIN_URL: "https://app.example.com/login",
      APP_USERNAME: "",
      APP_PASSWORD: "",
    },
    category: { name: CATEGORY.name, description: CATEGORY.description },
    opencodeJson: JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        default_agent: "build",
        permission: { bash: { "*": "allow" } },
        mcp: {
          playwright: {
            type: "local",
            command: ["npx", "-y", "@playwright/mcp@latest"],
            enabled: true,
          },
        },
      },
      null,
      2
    ),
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
      "6. Never store credentials in source files; read from injected settings only. Do not run git commands.",
    ].join("\n"),
    instructions: [
      "1. Set LOGIN_URL, APP_USERNAME, and APP_PASSWORD.",
      "2. Open this folder in IClouds AI / OpenCode (the `playwright` MCP server starts automatically).",
      "3. Prompt with the target page/URL, the data to enter, and any field mapping/details needed.",
      "4. The agent logs in via Playwright MCP, enters the records, and saves a JSON run log to ./output/.",
      "5. Review ./output/run-log.json and rerun with corrected field details if needed.",
    ].join("\n"),
    prompts: [
      {
        title: "Login and enter records",
        prompt:
          "Log in using the configured credentials, then go to the URL/fields I provide and enter the records I provide. Save per-row status to ./output/run-log.json and report a summary.",
      },
      {
        title: "Login and inspect form",
        prompt:
          "Log in using the configured credentials, open the page I specify, identify the form fields/selectors needed for data entry, and report the mapping.",
      },
      {
        title: "Rerun failed rows",
        prompt: "Read ./output/run-log.json, rerun only failed rows, and update the log.",
      },
    ],
  },
  {
    type: "API Data Entry & Report Agent",
    shortDescription: "Push user-entered data to an API and generate a report.",
    iconName: "FileChartColumn",
    status: true,
    services: [],
    engine: "agent",
    deploy: false,
    env: {
      API_BASE_URL: "https://api.example.com",
      API_KEY: "",
    },
    category: { name: CATEGORY.name, description: CATEGORY.description },
    opencodeJson: JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        default_agent: "build",
        permission: { bash: { "*": "allow" } },
      },
      null,
      2
    ),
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
      "7. No git commands. No hardcoded secrets.",
    ].join("\n"),
    instructions: [
      "1. Set API_BASE_URL and API_KEY.",
      "2. Open this folder in IClouds AI / OpenCode.",
      "3. Prompt with the endpoint/method, data to enter (or data to fetch), and the report format you want.",
      "4. The agent calls the API, processes the data, and saves the report/logs to ./output/.",
      "5. Review ./output/run-log.json and the generated report.",
    ].join("\n"),
    prompts: [
      {
        title: "Submit data and generate report",
        prompt:
          "Using the configured API settings, submit the records I provide to the endpoint I specify, then generate the report format I request in ./output/ with input, API status, and response summary.",
      },
      {
        title: "Fetch API data and report",
        prompt:
          "Using the configured API settings, fetch data from the endpoint I specify and export it as the report format I request to ./output/.",
      },
      {
        title: "Retry failed requests",
        prompt: "Read ./output/run-log.json, retry only failed requests, regenerate the report, and update the log.",
      },
    ],
  },
  {
    type: "Local Project Clone & Run Agent",
    shortDescription: "Clone a project into this project directory, install dependencies, and run it.",
    iconName: "FolderGit2",
    status: true,
    services: [],
    engine: "agent",
    deploy: false,
    env: {
      REPO_URL: "https://github.com/owner/repo.git",
      BRANCH: "main",
    },
    category: { name: CATEGORY.name, description: CATEGORY.description },
    opencodeJson: JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        default_agent: "build",
        permission: { bash: { "*": "allow" } },
      },
      null,
      2
    ),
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
      "7. No destructive git commands. No git push. Do not expose secrets.",
    ].join("\n"),
    instructions: [
      "1. Set REPO_URL and BRANCH.",
      "2. Open this folder in IClouds AI / OpenCode and run the prompt.",
      "3. The agent clones the repo into this project directory, installs dependencies, and runs it.",
      "4. Check ./output/run.log for process output/URL; stop the process when done.",
    ].join("\n"),
    prompts: [
      {
        title: "Clone and run",
        prompt:
          "Clone {env:REPO_URL} (branch {env:BRANCH}) into this project directory, install dependencies, and run the project. Auto-detect install/run commands. Save logs to ./output/run.log and report how to access it.",
      },
      {
        title: "Pull latest and restart",
        prompt:
          "In this project directory fetch/checkout {env:BRANCH}, pull latest, reinstall dependencies if needed, restart the app, and report status.",
      },
      {
        title: "Run existing project",
        prompt:
          "This project directory already contains the repo. Install dependencies if needed and run it. Save logs to ./output/run.log and report status.",
      },
    ],
  },
];

(async () => {
  try {
    await mongoose.connection.asPromise();

    await AgentType.updateOne(
      { name: CATEGORY.name },
      { $set: CATEGORY },
      { upsert: true }
    );
    console.log(`upserted agent type: ${CATEGORY.name}`);

    for (const entry of ENTRIES) {
      const doc = await BusinessType.findOneAndUpdate(
        { type: entry.type },
        { $set: entry },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      console.log(`upserted business type: ${doc.type}`);
    }

    console.log("done (only the 3 records above were touched)");
  } catch (err) {
    console.error("seed failed:", err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
})();
