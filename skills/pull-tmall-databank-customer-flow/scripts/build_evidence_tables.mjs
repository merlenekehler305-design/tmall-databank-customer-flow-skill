#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.input || !args["output-dir"]) {
  printHelp();
  process.exit(args.help ? 0 : 2);
}

const inputPath = resolve(args.input);
const outputDir = resolve(args["output-dir"]);
const raw = JSON.parse(await readFile(inputPath, "utf8"));
const reports = raw.reports || {};
const inflow = reports.inflow;
const outflow = reports.outflow;
if (!inflow || !outflow) throw new Error("Raw evidence must include reports.inflow and reports.outflow.");

const errors = [];
const warnings = [];
if (!(raw.run_key || raw.runKey)) errors.push("run_key is required");
if (!raw.captured_at || Number.isNaN(Date.parse(raw.captured_at))) errors.push("captured_at must be a valid timestamp");
for (const [key, report] of [["inflow", inflow], ["outflow", outflow]]) {
  for (const field of [
    "flow_type", "crowd_name", "crowd_id", "crowd_count", "crowd_status",
    "report_name", "report_id", "report_status", "analysis_date_range"
  ]) {
    if (isBlank(report[field])) errors.push(`${key}.${field} is required`);
  }
  if (!Array.isArray(report.category_names) || !report.category_names.length) {
    errors.push(`${key}.category_names must contain at least one category`);
  }
  if (!Array.isArray(report.title_keyword_filter) || !report.title_keyword_filter.length) {
    errors.push(`${key}.title_keyword_filter must contain at least one confirmed keyword`);
  }
  if (!Array.isArray(report.brand_rows)) errors.push(`${key}.brand_rows is missing or not an array`);
  if (!Array.isArray(report.product_rows)) errors.push(`${key}.product_rows is missing or not an array`);
  if (!String(report.report_status || "").includes("计算完成")) warnings.push(`${key} report status is ${report.report_status || "blank"}`);
  if (report.collection_note) warnings.push(`${key}: ${report.collection_note}`);
}
if (errors.length) throw new Error(errors.join("; "));

const detailRows = [
  ...flattenReport(inflow, "inflow"),
  ...flattenReport(outflow, "outflow")
];
const brandRows = buildDirectionRows(inflow.brand_rows, outflow.brand_rows, "brand");
const productRows = buildDirectionRows(inflow.product_rows, outflow.product_rows, "product");
const scopeRows = [scopeRow(inflow, "inflow"), scopeRow(outflow, "outflow")];

await mkdir(outputDir, { recursive: true });
await writeCsv(resolve(outputDir, "run-scope.csv"), scopeRows);
await writeCsv(resolve(outputDir, "preference-detail.csv"), detailRows);
await writeCsv(resolve(outputDir, "brand-direction.csv"), brandRows);
await writeCsv(resolve(outputDir, "product-direction.csv"), productRows);

const manifest = {
  type: "tmall_databank_customer_flow_evidence_manifest",
  version: 1,
  source_file: inputPath,
  run_key: raw.run_key || raw.runKey || "",
  captured_at: raw.captured_at || "",
  status: warnings.length ? "ready_with_warnings" : "ready",
  errors,
  warnings,
  row_counts: {
    detail: detailRows.length,
    inflow_brand: inflow.brand_rows.length,
    outflow_brand: outflow.brand_rows.length,
    inflow_product: inflow.product_rows.length,
    outflow_product: outflow.product_rows.length,
    brand_direction: brandRows.length,
    product_direction: productRows.length
  },
  units: {
    brand: "购买人数指数",
    product: "购买人数"
  },
  interpretation_boundary: "方向性差值代理 compares different audience bases and is not net customer movement or net loss."
};
await writeFile(resolve(outputDir, "evidence-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(JSON.stringify(manifest, null, 2));

function flattenReport(report, flowKey) {
  const common = {
    flow_key: flowKey,
    flow_type: report.flow_type || (flowKey === "inflow" ? "老客流入" : "老客流出"),
    crowd_name: report.crowd_name || "",
    crowd_id: report.crowd_id || "",
    crowd_count: report.crowd_count ?? "",
    crowd_status: report.crowd_status || "",
    report_name: report.report_name || "",
    report_id: report.report_id || "",
    report_status: report.report_status || "",
    analysis_date_range: report.analysis_date_range || ""
  };
  const brand = report.brand_rows.map((row) => ({
    ...common,
    data_type: "品牌偏好",
    page: row.page ?? "",
    rank: row.rank ?? "",
    brand_name: row.brand_name || "",
    product_name: "",
    item_id: "",
    product_url: "",
    value: row.buyer_count_index ?? "",
    numeric_value: parseMetric(row.buyer_count_index),
    unit: "购买人数指数",
    yoy: row.yoy ?? ""
  }));
  const product = report.product_rows.map((row) => ({
    ...common,
    data_type: "商品偏好",
    page: row.page ?? "",
    rank: row.rank ?? "",
    brand_name: row.brand_name || "",
    product_name: row.product_name || "",
    item_id: row.item_id || "",
    product_url: row.product_url || "",
    value: row.buyer_count ?? "",
    numeric_value: parseMetric(row.buyer_count),
    unit: "购买人数",
    yoy: row.yoy ?? ""
  }));
  return [...brand, ...product];
}

function buildDirectionRows(inflowRows, outflowRows, kind) {
  const keyOf = kind === "brand"
    ? (row) => normalizeKey(row.brand_name)
    : (row) => normalizeKey(`${row.item_id || ""}::${row.brand_name || ""}::${row.product_name || ""}`);
  const labelOf = kind === "brand"
    ? (row) => ({ brand_name: row.brand_name || "", product_name: "", item_id: "" })
    : (row) => ({ brand_name: row.brand_name || "", product_name: row.product_name || "", item_id: row.item_id || "" });
  const valueOf = kind === "brand" ? (row) => row.buyer_count_index : (row) => row.buyer_count;
  const unit = kind === "brand" ? "购买人数指数" : "购买人数";
  const index = new Map();
  for (const [side, rows] of [["inflow", inflowRows], ["outflow", outflowRows]]) {
    for (const row of rows) {
      const key = keyOf(row);
      if (!key) continue;
      const entry = index.get(key) || { ...labelOf(row), inflow_value: "", outflow_value: "", inflow_numeric: null, outflow_numeric: null };
      entry[`${side}_value`] = valueOf(row) ?? "";
      entry[`${side}_numeric`] = parseMetric(valueOf(row));
      index.set(key, entry);
    }
  }
  return [...index.values()]
    .map((entry) => ({
      ...entry,
      difference_proxy: entry.inflow_numeric === null || entry.outflow_numeric === null
        ? null
        : entry.inflow_numeric - entry.outflow_numeric,
      unit,
      metric_label: "方向性差值代理",
      interpretation_boundary: "不同人群母体，不等于净迁移或净流失"
    }))
    .sort((a, b) => {
      const aHasValue = Number.isFinite(a.difference_proxy);
      const bHasValue = Number.isFinite(b.difference_proxy);
      if (aHasValue !== bHasValue) return bHasValue ? 1 : -1;
      if (!aHasValue) return 0;
      return Math.abs(b.difference_proxy) - Math.abs(a.difference_proxy);
    });
}

function scopeRow(report, flowKey) {
  return {
    flow_key: flowKey,
    flow_type: report.flow_type || "",
    crowd_name: report.crowd_name || "",
    crowd_id: report.crowd_id || "",
    crowd_count: report.crowd_count ?? "",
    crowd_status: report.crowd_status || "",
    report_name: report.report_name || "",
    report_id: report.report_id || "",
    report_status: report.report_status || "",
    analysis_date_range: report.analysis_date_range || "",
    category_names: arrayText(report.category_names),
    title_keyword_filter: arrayText(report.title_keyword_filter),
    collection_note: report.collection_note || ""
  };
}

function parseMetric(value) {
  const text = String(value ?? "").trim().replaceAll(",", "");
  if (!text || ["-", "--", "N/A", "NA", "待补", "<1"].includes(text.toUpperCase())) return null;
  const match = text.match(/^(-?[0-9]+(?:\.[0-9]+)?)(万|亿)?$/);
  if (!match) return null;
  const factor = match[2] === "亿" ? 100000000 : match[2] === "万" ? 10000 : 1;
  return Number(match[1]) * factor;
}

function arrayText(value) {
  return Array.isArray(value) ? value.join("；") : String(value ?? "");
}

function normalizeKey(value) {
  return String(value || "").replace(/\s+/g, "").toLowerCase();
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

async function writeCsv(filePath, rows) {
  if (!rows.length) {
    await writeFile(filePath, "", "utf8");
    return;
  }
  const headers = unique(rows.flatMap((row) => Object.keys(row)));
  const lines = [headers.map(escapeCsv).join(",")];
  for (const row of rows) lines.push(headers.map((key) => escapeCsv(row[key])).join(","));
  await writeFile(filePath, `${lines.join("\n")}\n`, "utf8");
}

function escapeCsv(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function unique(values) {
  return [...new Set(values)];
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--help" || value === "-h") parsed.help = true;
    else if (value.startsWith("--")) parsed[value.slice(2)] = values[++index];
  }
  return parsed;
}

function printHelp() {
  console.log("Usage: node build_evidence_tables.mjs --input <customer-flow.raw.json> --output-dir <tables-dir>");
}
