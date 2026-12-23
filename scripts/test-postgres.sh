#!/bin/sh
# Runs the tests that use a database on a throwaway Postgres of our own, on a free port, and stops it afterwards.
# PAYLOAD_MAJOR=4 runs them on Payload 4.
set -eu
dir=$(mktemp -d "${TMPDIR:-/tmp}/payload-puck-pg.XXXXXX")
port=$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
initdb -D "$dir/data" -U postgres --auth=trust --no-sync >/dev/null
pg_ctl -D "$dir/data" -o "-p $port -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c fsync=off" -l "$dir/log" -w start >/dev/null
trap 'pg_ctl -D "$dir/data" -m immediate stop >/dev/null' EXIT
POSTGRES_URL="postgres://postgres@127.0.0.1:$port" PAYLOAD_DISABLE_DEPENDENCY_CHECKER=true npx vitest run tests/payload tests/collection-data tests/endpoints tests/api/documentIds.test.ts "$@"
