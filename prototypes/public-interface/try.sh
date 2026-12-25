#!/usr/bin/env bash
# PROTOTYPE. usage: PASS=none|token|entry ./try.sh <variant> <port>
export WRANGLER_SEND_METRICS=false CI=1 PASS
echo "##### $1 PASS=$PASS"
cp variants/$1/waku.config.ts . ; cp variants/$1/worker.ts src/worker.ts
rm -rf dist .wrangler
timeout 120 node_modules/.bin/waku build > build.log 2>&1; b=$?; echo "build exit $b"
grep -iE 'error|warn|fail|proto|generated in' build.log | head -8
[ $b = 0 ] || exit
echo "main: $(grep -o '"main":"[^"]*"' dist/server/wrangler.json)  token in dist/config: $(grep -c WAKU_INTERNAL_BUILD_TOKEN dist/server/wrangler.json)"
ls dist/server dist/public | tr '\n' ' '; echo
probe() { for p in / / /about /more /raw; do for h in "x: y" "authorization: Bearer ok" "x-waku-internal-build-token: forged"; do printf '%s [%s] ' $p "${h%%:*}"; curl -s -m 20 -w ' %{http_code}' -H "$h" localhost:$1$p | grep -oE 'COUNT=(<!-- -->)?[0-9]+|static var=(<!-- -->)?[a-z-]+|rpc=(<!-- -->)?[a-z-]+|flow=(<!-- -->)?[a-z]+|raw-ok|login| [0-9]{3}$' | sort -u | tr '\n' ' '; echo; done; done; curl -s -o /dev/null -w 'static-build route, forged token: %{http_code}\n' -H 'x-waku-internal-build-token: forged' localhost:$1/__waku_internal_build_static_files; }
serve() { setsid "$@" > serve.log 2>&1 & pid=$!; for i in $(seq 60); do curl -s -m 2 -o /dev/null localhost:$P/raw && break; sleep .5; done; }
P=$2; echo "-- wrangler dev"; serve node_modules/.bin/wrangler dev --port $P --inspector-port 0; probe $P; kill -- -$pid; sleep 1
P=$(($2+1)); echo "-- waku dev"; serve node_modules/.bin/waku dev --port $P; probe $P; kill -- -$pid; sleep 1
