import test from "node:test";
import assert from "node:assert/strict";
import { toolGenerateDiagram } from "./svgDiagram";

const ctx = { userId: "svg-test-user" } as any;

test("renders a valid structured line graph", async () => {
  const result = await toolGenerateDiagram(ctx, {
    kind: "line_graph",
    title: "Motion",
    x_label: "Time (s)",
    y_label: "Distance (m)",
    series: [{ name: "Object A", points: [[0, 0], [1, 2], [2, 4]] }],
  });
  assert.equal(result.success, true);
  assert.match(String(result.data?.svg), /Time \(s\)/);
  assert.match(String(result.data?.svg), /Distance/);
});

test("rejects empty and non-finite graph coordinates", async () => {
  const empty = await toolGenerateDiagram(ctx, { kind: "line_graph" });
  const invalid = await toolGenerateDiagram(ctx, {
    kind: "scatter",
    series: [{ name: "bad", points: [[0, Number.NaN] as [number, number]] }],
  });
  assert.equal(empty.success, false);
  assert.equal(invalid.success, false);
});

test("does not allow arbitrary SVG colour markup", async () => {
  const result = await toolGenerateDiagram(ctx, {
    kind: "line_graph",
    series: [{ name: "safe", color: 'red\" onload=\"alert(1)', points: [[0, 1], [1, 2]] }],
  });
  assert.equal(result.success, true);
  const svg = String(result.data?.svg);
  assert.doesNotMatch(svg, /onload|alert\(1\)/);
  assert.match(svg, /#5B6EFF/);
});

test("rejects negative pie slices", async () => {
  const result = await toolGenerateDiagram(ctx, {
    kind: "pie_chart",
    x_categories: ["A", "B"],
    series: [{ name: "share", values: [5, -1] }],
  });
  assert.equal(result.success, false);
});

test("rejects oversized tables and malformed flowcharts", async () => {
  const table = await toolGenerateDiagram(ctx, {
    kind: "table",
    rows: Array.from({ length: 31 }, () => ["a"]),
  });
  const flowchart = await toolGenerateDiagram(ctx, {
    kind: "flowchart",
    nodes: [{ id: "a", label: "A" }],
    edges: [{ from: "a", to: "missing" }],
  });
  assert.equal(table.success, false);
  assert.equal(flowchart.success, false);
});
