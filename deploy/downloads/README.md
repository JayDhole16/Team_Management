# Agent installers served at /downloads

`pnpm installers:collect` copies the desktop agent installers here and writes `downloads.json`.
The server (mounted read-only at `/app/downloads`) lists and serves only the files named in
`downloads.json`. Installers are never committed (see `.gitignore`).

Steps: docs/DEPLOYMENT.md, "Agent installers".
