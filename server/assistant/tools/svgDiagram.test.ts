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

import { computeEquationSeries } from "./mathExpression";

test("computes exact line graph samples from a safe equation", () => {
  const [line] = computeEquationSeries([{ name: "y = 2*x + 1", expression: "2*x+1" }], -2, 2, 5);
  assert.deepEqual(line.points, [[-2, -3], [-1, -1], [0, 1], [1, 3], [2, 5]]);
});

test("computes physics equations with explicit constants and radians", () => {
  const [trajectory] = computeEquationSeries(
    [{ name: "vertical position", expression: "v0*sin(theta)*x - 0.5*g*x^2" }],
    0, 2, 3, { v0: 20, theta: Math.PI / 4, g: 9.81 },
  );
  assert.equal(trajectory.points.length, 3);
  assert.equal(trajectory.points[0][1], 0);
  assert.ok(Math.abs(trajectory.points[1][1] - 9.2371) < 0.001);
});

test("rejects unsafe expressions, unknown variables and excessive samples", () => {
  assert.throws(() => computeEquationSeries([{ name: "unsafe", expression: "globalThis.process" }]));
  assert.throws(() => computeEquationSeries([{ name: "unknown", expression: "mystery*x" }]));
  assert.throws(() => computeEquationSeries([{ name: "too many", expression: "x" }], -1, 1, 202));
});

test("tool can render a graph directly from an equation", async () => {
  const result = await toolGenerateDiagram(ctx, {
    kind: "line_graph", equations: [{ name: "linear", expression: "2*x+1" }],
    x_min: -2, x_max: 2, samples: 5, title: "Equation graph",
  });
  assert.equal(result.success, true);
  assert.match(String(result.data?.svg), /polyline/);
});

test("rejects mismatched chart series and duplicate flowchart node IDs", async () => {
  const chart = await toolGenerateDiagram(ctx, {
    kind: "bar_chart", x_categories: ["A", "B"],
    series: [{ name: "bad", values: [1] }],
  });
  const flowchart = await toolGenerateDiagram(ctx, {
    kind: "flowchart",
    nodes: [{ id: "same", label: "A" }, { id: "same", label: "B" }],
    edges: [],
  });
  assert.equal(chart.success, false);
  assert.equal(flowchart.success, false);
});
