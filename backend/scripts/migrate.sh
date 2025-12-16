#!/usr/bin/env bash
set -e
echo "Applying Prisma migrations for Sentinel..."
npx prisma migrate dev
