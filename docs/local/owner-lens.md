# Owner lens: how loom is judged

Every plan, brief, diff and screen is judged by these, before the owner sees it.
Derived from the owner's own reactions while building loom (2026-12-19).

1. First principles. Ask what the thing is for and what it must own. Do not inherit
   upstream's shape (hosted SaaS, Google login, Slack-first, AWS) just because it is there.
2. Own the core. A chat/work app owns its channels, messages, identity and data. External
   services (Slack, Gmail, GitHub, Google, AI providers) are optional connectors, never
   prerequisites. If a screen says "connect X to continue", that is a defect.
3. Fewest moving parts. One database, one folder, the app processes. Each extra daemon,
   runtime (Java), fake or install step must justify itself or go. "Postgres + a folder"
   beats "Postgres + MinIO + ElasticMQ + JDK".
4. Local first, cloud by config later. Same ports/interfaces as the cloud path; switching
   is env, not a rewrite. No remote infra yet.
5. It must make sense to a person opening it cold. No dead ends, no empty states that
   point at something missing, no jargon, no fake demo data pretending to be theirs.
6. Proven by use, not by claims. Every "done" is shown by driving the real UI (two users,
   restart, reload) with screenshots or logs. Tests passing is not "it works".
7. Fix the class, not the instance. When one confusing screen or hidden dependency shows
   up, sweep for all of them.
8. Decide and act. Recommend one path with the reason; do not hand the owner a menu.
