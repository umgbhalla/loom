# loom local-first

Goal: a fully local, single-machine build of this app (fork of charlietlamb/avazal)
that needs no Google, no Slack, no AWS and no Docker. Remote infra comes later and must
stay possible by config alone: every local backend sits behind the same port the AWS /
Slack implementation uses, selected by env, with the cloud implementation still default.

Run: `bun run local:up` (see scripts/local/local.sh). Sign-in: any username.

| Lane | Brief | Branch |
|---|---|---|
| A | [store.md](store.md): queues on Postgres, files on disk | local/store |
| B | [chat.md](chat.md): native local chat, shared local workspace, no Slack prompts | local/chat |
| C | [shell.md](shell.md): connector-based features, local route guard, prod build | local/shell |

Merge order: store, then chat (rebase, renumber migration), then shell.

Machine rule: lanes run on hyperion only (~/hub/loom.wt/<lane>), never on nemesis (the
owner's laptop; three lanes there forced a restart on 2026-12-19). On hyperion: run
heavy commands under `nice -n 10`, full typecheck with `--concurrency=2`, Playwright with
one worker, at most one local stack per lane, and stop your stack when not testing.

Repo rules every lane follows: no code comments (scripts/comments/check.ts), Biome
(ultracite), knip (no unused exports), effect-ts style of the surrounding code, tests next
to the code they cover. Bun here is 1.4.3; packages/search zoneAbbreviation test fails on
clean upstream for that reason only. Do not touch it.
