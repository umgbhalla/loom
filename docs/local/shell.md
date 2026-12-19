# Lane C (shell): an app that makes sense opened cold

Read owner-lens.md first. Evidence for every item is in the critic report summarized here.

## Requirements
R1 Workspace features come from configured connectors, not billing. In
   apps/server/src/workspace-features/workspace-features.ts derive: gmail+calendar only with
   real Google OAuth creds, assistant only with a real AI key, new `slack` (Slack creds),
   new `agents` (a configured harness). Billing may only further restrict when Autumn is
   configured. Reuse existing plumbing: requireFeature in routes/w/index.tsx, appShown in
   the rail, `feature:` on settings-sections.ts items. Tag Slack, Slack import, Identities,
   Coding agents, Triggers, Connected accounts, Drafts, Scheduling settings with features.
   Result: with nothing configured, /w lands on chat and no screen offers Gmail/Google/
   Slack/agents.
R2 Local route guard (LOCAL_APP=true, like lib/site/demo-site.ts): "/" redirects to /w;
   marketing, /pricing, /download, /desktop/*, /_dashboard/staff/*, and the Ledger
   dashboard /settings (sample data "Charlie Lamb"/"Autumn") are not mounted.
R3 apps/server/src/http/stream-throttle.ts: no 429s on normal local navigation
   (configurable limit; local default off).
R4 local.sh runs the production web build (E2E_WEB_MODE=production path) and a
   scripts/local/launchd plist template (`bun run local:install` installs a user agent
   `dev.loom.local`, `local:uninstall` removes it). Keep `local:up` for dev.
R5 Cloud behaviour unchanged when LOCAL_APP and connectors are configured as today.

## Acceptance
A1 Playwright, fresh username, nothing connected: visit /, /w, every rail icon, every
   Settings page; screenshot each to .e2e/local-shell-evidence/; assert no
   Gmail/Google/Slack/GitHub/Avazal-bot/autumn/Charlie text, no 404/blank, no endless
   skeleton, no 429 in server log.
A2 Same run with GOOGLE creds set to dummy values: Mail and Calendar reappear (feature
   switch proven both ways).
A3 Production build serves, first paint < 1.5s on /w after warm start.
A4 typecheck, ultracite, check:comments, knip, touched-package tests pass.
Use LOCAL_STATE_DIR and LOCAL_* ports in the 8xxx range; never touch 3050/3051/5450.

## Order
Independent of store/chat except local.sh: rebase on local-first before touching it and
keep your local.sh edits minimal (web start + env flags).

## Deliverable
Branch local/shell (worktree ~/hub/hearthloom.wt/shell), pushed. End with `REPORT:` table.
