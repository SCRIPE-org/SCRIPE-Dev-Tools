// Run with: npx tsx --test src/components/astraflow/af-types.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveFeature, extractArchitectureFlow, extractPipelineFlow, filterGraph, generateSmartMermaidGraph, listGraphSections, moduleOf, nodeLabel, parseReport, parseSarif, shortPath, toCsv } from "./af-types";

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

test("drops subgraph blocks of unselected sections and eliminates cycles via cluster_ prefix", () => {
  const r = filterGraph(CLUSTERED, new Set(["mappings"]), 100);
  assert.doesNotMatch(r.text, /subgraph.*handlers/);
  assert.match(r.text, /subgraph cluster_mappings\["mappings"\]/);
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

test("decodes unicode escapes in report JSON strings", () => {
  const raw = JSON.stringify({
    command: "report",
    timestamp: "2026-11-09T14:21:34Z",
    path: "F:\\Projects\\SCRIPE\\SCRIPE-Backend",
    status: "ok",
    sections: [
      {
        name: "handlers",
        items: [
          {
            id: "AbandonSignupSessionCommandHandler.cs:22:request-handler",
            type: "request-handler",
            source: "F:\\Projects\\SCRIPE\\SCRIPE-Backend\\src\\Modules\\Identity\\AbandonSignupSessionCommandHandler.cs",
            detail: ": IRequestHandler\\u003CAbandonSignupSessionCommand, Result\\u003E",
          },
        ],
      },
    ],
    findings: [],
  });

  const parsed = parseReport(raw);
  assert.ok(parsed);
  assert.equal(parsed.sections[0].items[0].detail, ": IRequestHandler<AbandonSignupSessionCommand, Result>");
});
test("parses SARIF 2.1.0 output cleanly", () => {
  const sarifRaw = JSON.stringify({
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "AstraFlow.Cli",
            version: "2.2.0",
          },
        },
        results: [
          {
            ruleId: "AFC001",
            level: "warning",
            message: { text: "Unreferenced mapping profile" },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: "F:\\Projects\\SCRIPE\\SCRIPE-Backend\\src\\Modules\\Venue\\CourtMaps.cs" },
                  region: { startLine: 12, startColumn: 5 },
                },
              },
            ],
          },
        ],
      },
    ],
  });

  const parsed = parseSarif(sarifRaw);
  assert.ok(parsed);
  assert.equal(parsed.version, "2.1.0");
  assert.equal(parsed.toolName, "AstraFlow.Cli");
  assert.equal(parsed.results.length, 1);
  assert.equal(parsed.results[0].ruleId, "AFC001");
  assert.equal(parsed.results[0].location?.line, 12);
});

test("extracts structured CQRS pipeline flow from graph", () => {
  const pipeline = extractPipelineFlow(GRAPH);
  assert.equal(pipeline.behaviors.length, 3);
  assert.ok(pipeline.inbound.length >= 3);
  assert.ok(pipeline.core.length >= 3);
  assert.equal(pipeline.events.length, 1);
  assert.equal(pipeline.events[0].name, "OnUserCreated");
});

test("generates relationship-aware 2D Bento Mermaid graph", () => {
  const smart = generateSmartMermaidGraph(GRAPH);
  assert.ok(smart.shown >= 3);
  assert.match(smart.text, /subgraph cluster_/);
  assert.match(smart.text, /-->.*-->/); // Proves 3-node chain: Req --> Handler --> Res!
  assert.doesNotMatch(smart.text, /handlers -->/); // Proves flat star graph is eliminated!
});

test("derives feature correctly from class name", () => {
  assert.equal(deriveFeature("ConfirmReservationCommandHandler"), "Reservation");
  assert.equal(deriveFeature("SearchAvailabilityQueryHandler"), "Availability");
  assert.equal(deriveFeature("CreateCourtCommandHandler"), "Court");
});
