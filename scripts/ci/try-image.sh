#!/usr/bin/env bash
# Starts a server image the way people run it, and checks that it is up, serves its pages, makes its
# admin link and keeps its database to itself.
set -euo pipefail
image=${1:?the image to try}
name=acw-try-$$
port=38990
base=http://127.0.0.1:$port

docker run --detach --name "$name" --publish "127.0.0.1:$port:3000" "$image" >/dev/null
trap 'docker logs "$name" 2>&1 | tail -n 30; docker rm --force "$name" >/dev/null' EXIT

for _ in $(seq 60); do
  curl --silent --fail "$base/healthz" >/dev/null && break
  sleep 1
done
curl --silent --show-error --fail "$base/healthz" >/dev/null
curl --silent --show-error --fail "$base/api/server" | grep --quiet '"mode":"single"'
curl --silent --show-error --fail "$base/main" | grep --quiet '<div id="app">'
docker logs "$name" 2>&1 | grep --quiet '/signin/'
docker exec "$name" bun cli.js claim | grep --quiet '/signin/'
[ "$(docker exec "$name" id -u)" != 0 ] || { echo 'the server runs as root'; exit 1; }
[ "$(docker exec "$name" stat -c %a /data/office.sqlite)" = 600 ] || { echo 'the database is readable by others'; exit 1; }
echo "$image: up, serving its pages, admin link printed"
