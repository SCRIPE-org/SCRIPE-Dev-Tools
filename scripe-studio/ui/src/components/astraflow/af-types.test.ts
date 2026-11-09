// Run with: npx tsx --test src/components/astraflow/af-types.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterGraph, listGraphSections, moduleOf, nodeLabel, parseReport, shortPath, toCsv } from "./af-types";

// Format copied from real `astraflow graph` output (AstraFlow.Cli 2.2.0), without --cluster.
const GRAPH = [
  "flowchart TB",
  "  root[AstraFlow]",
  "  root --> handlers",
  "  handlers --> AbandonSignupSessionCommandHandler_cs_22_request_handler[request-handler]",
  "  handlers --> ActivateAccountCommandHandler_cs_18_request_handler[request-handler]",
  "  handlers --> ActivatePipelineCommandHandler_cs_18_request_handler[request-handler]",
  "  root --> notifications",
  "  notifications --> OnUserCreated_cs_9_notification_handler[notification-handler]",
  "  root --> mappings",
  "  mappings --> CourtMaps_cs_12_mapping_rule[mapping-rule]",
].join("\n");

const CLUSTERED = [
  "flowchart TB",
  "  root[AstraFlow]",
  "  subgraph handlers[handlers]",
  "  root --> handlers",
  "  handlers --> A_cs_1_request_handler[request-handler]",
  "  end",
  "  subgraph mappings[mappings]",
  "  root --> mappings",
  "  mappings --> B_cs_2_mapping_rule[mapping-rule]",
  "  end",
].join("\n");

test("lists sections with item counts", () => {
  assert.deepEqual(listGraphSections(GRAPH), [
    { id: "handlers", name: "handlers", items: 3 },
    { id: "notifications", name: "notifications", items: 1 },
    { id: "mappings", name: "mappings", items: 1 },
  ]);
});

test("keeps only selected sections and relabels nodes with the class name and line", () => {
  const r = filterGraph(GRAPH, new Set(["notifications", "mappings"]), 100);
  assert.equal(r.shown, 2);
  assert.equal(r.hidden, 0);
  assert.match(r.text, /OnUserCreated_cs_9_notification_handler\["OnUserCreated :9"\]/);
  assert.match(r.text, /CourtMaps_cs_12_mapping_rule\["CourtMaps :12"\]/);
  assert.doesNotMatch(r.text, /AbandonSignup/);
  assert.match(r.text, /^flowchart TB/);
  assert.match(r.text, /root\[AstraFlow\]/);
});

test("caps items per section and reports what was hidden", () => {
  const r = filterGraph(GRAPH, new Set(["handlers"]), 2);
  assert.equal(r.shown, 2);
  assert.equal(r.hidden, 1);
  assert.doesNotMatch(r.text, /ActivatePipeline/);
});

test("drops subgraph blocks of unselected sections when clustered", () => {
  const r = filterGraph(CLUSTERED, new Set(["mappings"]), 100);
  assert.doesNotMatch(r.text, /subgraph handlers/);
  assert.match(r.text, /subgraph mappings\[mappings\]/);
  assert.equal((r.text.match(/^\s*end\s*$/gm) ?? []).length, 1);
});

test("falls back to the type label when the id has no file and line", () => {
  assert.equal(nodeLabel("Weird", "request-handler"), "request-handler");
  assert.equal(nodeLabel("X_cs_5_projection", "projection"), "X :5");
});

test("parses report JSON and rejects other JSON", () => {
  const ok = parseReport(JSON.stringify({ command: "report", timestamp: "t", path: "p", status: "ok", sections: [], findings: [] }));
  assert.equal(ok?.status, "ok");
  assert.equal(parseReport("{\"a\":1}"), null);
  assert.equal(parseReport("not json"), null);
});

test("derives module and short path", () => {
  assert.equal(moduleOf("F:\\x\\src\\Modules\\Venue\\Venue.Application\\A.cs"), "Venue");
  assert.equal(moduleOf("/x/src/Core/Core.Application/A.cs"), "Core");
  assert.equal(moduleOf("/x/src/Host/API/A.cs"), "Host");
  assert.equal(moduleOf("/x/other/A.cs"), "Other");
  assert.equal(shortPath("F:\\a\\b\\c\\File.cs"), "c/File.cs");
});

test("escapes CSV fields", () => {
  const csv = toCsv([{ id: "a,b", type: "t", source: "s", detail: 'say "hi"' }]);
  assert.equal(csv.split("\n")[1], '"a,b","t","s","say ""hi"""');
});
