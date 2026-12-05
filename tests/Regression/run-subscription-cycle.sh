#!/usr/bin/env bash
# Disposable SQLite/Redis on loopback only. No environment or business-data mounts.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
project_dir="$PWD"
docker run --rm --network none \
  -e APP_ENV=testing -e APP_KEY=base64:OExNMC9mS3ZHZzB2cFBtN2Z1UGJVWUxOcktaeDJmdk4= \
  -e DB_CONNECTION=sqlite -e DB_DATABASE=.docker/.data/admin-test-cycle.sqlite \
  -e CACHE_DRIVER=redis -e REDIS_HOST=127.0.0.1 -e QUEUE_CONNECTION=sync \
  -e MAIL_MAILER=log -e INSTALLED=true \
  -v "$project_dir/app:/www/app:ro" \
  -v "$project_dir/database/migrations:/www/database/migrations:ro" \
  -v "$project_dir/tests:/www/tests:ro" \
  --entrypoint sh "${CYCLE_TEST_IMAGE:-xboard:latest}" -c \
  'set -e; touch /www/.docker/.data/admin-test-cycle.sqlite; redis-server --daemonize yes; php artisan migrate --force >/tmp/cycle-migrations.log; php tests/Regression/subscription_cycle.php; php tests/Admin/seed.php; php tests/Admin/traffic_reset.php'
