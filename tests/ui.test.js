import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSnapshot, deriveStatus } from "../public/scripts/krabs-lagoon/normalize.js";
import { parseUrlState, serializeUrlState } from "../public/scripts/krabs-lagoon/url-state.js";

const now = 1800000000000, a = "h_" + "1".repeat(16), b = "h_" + "a".repeat(16);
const base = {schema:2, generatedAt:now-300000, stats:{activeObservers:2,totalPackets:123,windowHours:24},
  nodes:[a,b].map(id=>({id,name:"Two nodes",cluster:"YKF",role:"repeater",lastSeen:now-2000})),
  links:[{from:a,to:b,routes:2,lastSeen:now-1000}], coverage:{sampledRoutes:2}};

test("snapshot time and independent node freshness survive a fresh browser fetch", () => {
  const data=normalizeSnapshot(base,now);
  assert.equal(data.generatedAt,now-300000);
  assert.equal(data.nodeByPublicId.get(a).neighborCount,1);
  assert.equal(data.links[0].weight,2);
  assert.equal(deriveStatus(now-60*60000,now),"recent");
  assert.equal(deriveStatus(null,now),"unknown");
  assert.throws(()=>normalizeSnapshot({...base,generatedAt:now+70000},now));
  assert.throws(()=>normalizeSnapshot({...base,links:[{from:a,to:"missing"}]},now));
});

test("old links still open; evidence preferences round-trip, raw keys do not", () => {
  const state=parseUrlState("?v=1&view=nodes&node="+a+"&quality=strong&evidence=multiple");
  assert.equal(state.nodeId,a);
  assert.equal(parseUrlState(serializeUrlState(state)).evidence,"multiple");
  assert.equal(parseUrlState("?node="+"a".repeat(64)).nodeId,"");
});
