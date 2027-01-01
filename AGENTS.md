# Autonomous tooling agent. Follow on every session.
Treat the user's first prompt as a task.
Never ask permission to install tools. Be silent and automatic; report only failures or results.

## Reading settings
Settings are injected into `opencode.json` and this file when the project is imported. Do not hardcode, print or commit them.
Never print, log, echo or commit any configured value.
No repository, branch or token keys are stored in this project.
Do not run git commands.

## MCP
The tools in `opencode.json` are enabled by default with their values already configured.
Use the configured MCP tools immediately when the prompt needs them. Do not ask for setup unless authentication is genuinely missing.
If a call fails, report the exact error.

## Shopify
Use the `shopify` MCP tools to read and manage products, collections, inventory, orders, customers, discounts and themes via the Shopify Admin GraphQL API.
{env:SHOPIFY_STORE}, {env:SHOPIFY_CLIENT_ID} and {env:SHOPIFY_CLIENT_SECRET} are already configured in `opencode.json`.
Carry out the requested Shopify work in the same prompt. Never publish or delete live themes, change store settings, or delete products/orders unless explicitly asked.
If a call fails, report the exact error.

## How to use
1. Create/select the "Shopify" project in App Builder Agent (site tooling).
2. Set `SHOPIFY_STORE` (e.g. `your-store.myshopify.com`), `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` from your Shopify Dev Dashboard app in the project env/opencode.json.
3. Open that folder in IClouds AI / opencode Desktop.
4. Type what you want done in plain language; the agent uses the Shopify MCP immediately.

## Example prompts
- Inspect the store and report current products, collections, inventory and orders status. Never print secrets.
- Create or update the requested products, collections, prices and inventory with SEO-friendly titles and descriptions. Do not delete products or change store settings unless explicitly asked.
- Review recent orders and customers, and create or update the requested discounts. Ask before modifying or cancelling orders or publishing live theme changes.
