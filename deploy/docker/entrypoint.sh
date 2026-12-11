#!/bin/sh
# Server container start (Phase 11): apply new database migrations, make sure the defaults and the
# first owner exist (the seed is safe to run every time), then start the server.
set -eu
cd /app/apps/server

echo "[start] applying database migrations"
node_modules/.bin/prisma migrate deploy

echo "[start] checking defaults (job roles, departments, restricted-mode lists, owner)"
node --import tsx prisma/seed.ts

echo "[start] starting the server"
exec node --import tsx src/server.ts
