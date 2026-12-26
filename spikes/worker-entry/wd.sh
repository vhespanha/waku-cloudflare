WD=$(ls -d node_modules/.pnpm/workerd@*/node_modules/workerd/bin/workerd | tail -1); $WD --version
node -e '
const fs=require("fs");const c=JSON.parse(fs.readFileSync("dist/server/wrangler.json"));
console.log("generated keys:",Object.keys(c).join(" "));
const ok="name main compatibility_date compatibility_flags vars durable_objects migrations kv_namespaces r2_buckets triggers queues workflows d1_databases assets".split(" ");
const empty=v=>v==null||(Array.isArray(v)&&!v.length)||(typeof v==="object"&&!Array.isArray(v)&&(!Object.keys(v).length||Object.values(v).every(x=>Array.isArray(x)&&!x.length)));
const o={};for(const k of ok)if(!empty(c[k]))o[k]=c[k];
const w=(d,x)=>{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(d+"/wrangler.json",JSON.stringify(x,null,1))};
const at=(d,x)=>({...x,main:"../../dist/server/worker.js",assets:{...o.assets,directory:"../../dist/public"}});
w("wd/bundle",at(0,o));w("wd/nobundle",at(0,{...o,no_bundle:true}));
const {workflows,...n}=o;w("wd/noflow",at(0,n));console.log(JSON.stringify(o));'
try() { d=$1; port=$2; { echo "## $d"; mkdir -p wd/data-$port; setsid $WD serve $3 --experimental --data-dir=wd/data-$port --socket-addr=http=127.0.0.1:$port > wd/$port.log 2>&1 & p=$!
 for i in $(seq 24); do curl -s -m 2 -o /dev/null 127.0.0.1:$port/raw && break; sleep .5; done
 for u in / / /about /more /raw; do echo "$u $(curl -s -m 8 -w ' [%{http_code}]' 127.0.0.1:$port$u | grep -oE 'COUNT=(<!-- -->)?[0-9]+|static var=(<!-- -->)?[a-z-]+|rpc=(<!-- -->)?[a-z-]+|raw-ok|\[[0-9]{3}\]' | sort -u | tr '\n' ' ')"; done
 echo "log:"; head -c 900 wd/$port.log; kill -- -$p; } > wd/$port.out 2>&1; }
try generated 38761 dist/server/wrangler.json & try bundle 38762 wd/bundle/wrangler.json & try nobundle 38763 wd/nobundle/wrangler.json & try noflow 38764 wd/noflow/wrangler.json & wait
cat wd/387*.out; $WD serve --help 2>&1 | grep -iE 'wrangler|addr|port' | head
