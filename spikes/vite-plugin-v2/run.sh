#!/usr/bin/env bash
# usage: run.sh <label>; builds, serves and probes the scratch app
export WRANGLER_SEND_METRICS=false CI=1
echo "##### $1"
rm -r dist .wrangler 2>/dev/null
timeout 120 node_modules/.bin/waku build > build.log 2>&1; echo "build exit $?"
grep -iE 'error|warn|ignored|rules|fail' build.log | head -12
grep -o '"main":"[^"]*"' dist/server/wrangler.json
grep -rhoE 'static var=[^/]{0,40}' dist/public --include=*.html | head -2
timeout 60 node_modules/.bin/wrangler deploy --dry-run 2>&1 | grep -E 'env\.|rror|Upload'
probe() { for p in / / /about /more /raw; do printf '%s -> ' $p; curl -s -m 20 http://localhost:$1$p | grep -oE 'COUNT=(<!-- -->)?[0-9]+|static var=(<!-- -->)?[a-z-]+|rpc=(<!-- -->)?[a-z-]+|flow=(<!-- -->)?[a-z]+|raw-ok|rror[^<]{0,80}' | head -3 | tr '\n' ' '; echo; done; }
serve() { setsid "$@" > serve.log 2>&1 & pid=$!; for i in $(seq 60); do curl -s -m 2 -o /dev/null http://localhost:$PORT/raw && break; sleep .5; done; }
PORT=$2; echo "-- wrangler dev"; serve node_modules/.bin/wrangler dev --port $PORT --inspector-port 0; probe $PORT; kill -- -$pid; sleep 1
PORT=$(($2+1)); echo "-- waku dev"; serve node_modules/.bin/waku dev --port $PORT; probe $PORT; grep -iE 'error|warn' serve.log | sort -u | head -8; kill -- -$pid; sleep 1
