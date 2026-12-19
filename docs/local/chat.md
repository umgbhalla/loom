# Lane B: native local chat, no Slack needed

## Goal
On the local build, chat is a first-class feature backed by our own Postgres: channels,
DMs, threads, mentions, reactions, notifications, realtime. Slack becomes an optional
connector. Nothing in the local UI may tell the user Slack is required.

## Where
- Chat provider port: packages/chat (ports/chat-provider), registration in
  apps/server/src/layers/chat-providers.ts.
- Starting point: the dev sandbox provider apps/server/src/dev/chat-sandbox-*.ts (in-memory,
  Slack-shaped). Build a persistent `local` provider from it, not a dev toy.
- Web: apps/web/src/components/chat/** (connect-card.tsx shows "Slack isn't switched on
  yet"), apps/web/src/onboarding/use-needs-slack.ts + SlackStep, notifications pane.
- Workspace: username sign-in (apps/web/src/lib/auth/local-sign-in.ts) currently gives
  every user their own workspace. Local is one team.

## Requirements
R1 `CHAT_LOCAL=true` registers a persistent local chat provider: messages, channels,
   members, threads, reactions, edits/deletes, files (via the existing attachment store
   port) stored in Postgres through the same chat tables/sync path Slack data uses, so
   search, Ledger, notifications and AI features work on local chat too.
R2 A local workspace is auto-connected to the local provider on creation; a #general
   channel exists; new members are added to it.
R3 All local users join one shared workspace (first user creates it, later users join
   as members). Existing per-user "Local" workspaces in .e2e/local migrate or keep working.
R4 Local UI never shows a Slack-required state: no "isn't switched on yet", no SlackStep,
   no Connect Slack as the primary action. Slack connect stays available in settings
   only when Slack credentials are configured.
R5 Realtime: a message sent by user A appears for user B without reload.
R7 Provider is ack/echo: session operations return MessageUpserted etc. with generated
   ids; the existing chat tables are the single source of truth. No second message store,
   no sync/import loop pointed at itself.
R8 Shared workspace is named by LOCAL_WORKSPACE_NAME (default "loom"), not "Local". Local
   users are emailVerified; the synthetic @local.avazal address is never shown in UI.
R9 Todos (work_items) and docs stay reachable for local users, or are hidden on purpose
   and listed in REPORT.
R6 scripts/local/local.sh sets CHAT_LOCAL=true. Cloud behaviour unchanged when unset.

## Acceptance (all must pass, show the evidence)
A1 Tests for the local provider (send, thread reply, edit, delete, reaction, membership)
   at the level the Slack provider is tested.
A2 Playwright on the local stack with two browser contexts (users "zeus" and "ada"):
   both land in the same workspace, see #general, A posts, B sees it live, B replies in
   thread, A gets a notification, DM between them works, search finds the message.
   Screenshots of each step saved under .e2e/local-chat-evidence/.
A3 Sweep, not sample: drive every rail surface and every Settings page with nothing
   connected; assert no Slack/Gmail/Google/GitHub/"bot" text and no skeleton that never
   resolves (notifications pane included). Gate Slack copy behind the `slack` workspace
   feature that lane shell adds (coordinate via local-first).
A4 `bun run local:down && bun run local:up`; history is still there.
A5 typecheck, `bunx ultracite check`, `bun run check:comments`, knip, and the tests of
   every package you touched pass.
Use your own LOCAL_STATE_DIR and LOCAL_* ports (7xxx range) so you never disturb the
owner's stack on 3050/3051/5450.

## Order
Lane store merges first with migration 0154. Rebase on local-first after it lands and
regenerate your migration (drizzle) with the next number.

## Deliverable
Commits on branch local/chat (worktree ~/hub/hearthloom.wt/chat), pushed to origin.
End with `REPORT:` and a table of R1-R6/A1-A5 with pass/fail and the command or file that
proves each.
