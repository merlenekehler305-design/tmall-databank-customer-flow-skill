import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const prepare = resolve(root, "skills/pull-tmall-databank-customer-flow/scripts/prepare_customer_flow.mjs");
const build = resolve(root, "skills/pull-tmall-databank-customer-flow/scripts/build_evidence_tables.mjs");
const temp = mkdtempSync(resolve(tmpdir(), "tmall-databank-skill-smoke-"));

const request = {
  product_key: "demo_product",
  product_short: "示例品",
  category_short: "示例类",
  shop_id: "10000001",
  product_item_ids: ["20000001", "20000002"],
  market_leaf_cate_ids: ["30000001"],
  market_title_keywords: ["示例词"],
  r12_from: "20250101",
  r12_to: "20251231",
  observe_from: "20260101",
  observe_to: "20260630"
};
const requestA = resolve(temp, "request-a.json");
const requestB = resolve(temp, "request-b.json");
writeFileSync(requestA, JSON.stringify(request));
writeFileSync(requestB, JSON.stringify(request));
const runRoot = resolve(temp, "runs");
run(prepare, ["--input", requestA, "--output-dir", runRoot], 0);
const planPath = resolve(runRoot, "demo_product_250101_260101/plan.json");
const firstMtime = statSync(planPath).mtimeMs;
run(prepare, ["--input", requestB, "--output-dir", runRoot], 0);
assert.equal(statSync(planPath).mtimeMs, firstMtime, "idempotent plan should not be rewritten");

const duplicateNames = {
  ...request,
  inflow_package_name: "同一个人群",
  outflow_package_name: "同一个人群",
  inflow_report_name: "同一个报告",
  outflow_report_name: "同一个报告"
};
const duplicatePath = resolve(temp, "duplicate.json");
writeFileSync(duplicatePath, JSON.stringify(duplicateNames));
run(prepare, ["--input", duplicatePath, "--output-dir", resolve(temp, "blocked")], 2);

const raw = {
  type: "customer_flow_preference_detail",
  run_key: "demo_product_250101_260101",
  captured_at: "2026-07-22T00:00:00.000Z",
  reports: {
    inflow: report("老客流入", "40000001", "50000001", [
      { page: 1, rank: 1, brand_name: "品牌甲", buyer_count_index: "1,200", yoy: "10%" },
      { page: 1, rank: 2, brand_name: "品牌乙", buyer_count_index: "--", yoy: "" }
    ], [
      { page: 1, rank: 1, product_name: "商品甲", brand_name: "品牌甲", item_id: "60000001", product_url: "", buyer_count: "1.2万" }
    ]),
    outflow: report("老客流出", "40000002", "50000002", [
      { page: 1, rank: 1, brand_name: "品牌甲", buyer_count_index: "900", yoy: "5%" },
      { page: 1, rank: 2, brand_name: "品牌乙", buyer_count_index: "<1", yoy: "" }
    ], [
      { page: 1, rank: 1, product_name: "商品甲", brand_name: "品牌甲", item_id: "60000001", product_url: "", buyer_count: "10,000" }
    ])
  }
};
const rawPath = resolve(temp, "raw.json");
const tables = resolve(temp, "tables");
writeFileSync(rawPath, JSON.stringify(raw));
run(build, ["--input", rawPath, "--output-dir", tables], 0);
const brandDirection = readFileSync(resolve(tables, "brand-direction.csv"), "utf8").trim().split("\n");
assert.match(brandDirection[1], /品牌甲/, "numeric differences should sort before missing differences");

const invalidRaw = resolve(temp, "invalid-raw.json");
writeFileSync(invalidRaw, JSON.stringify({ reports: { inflow: { brand_rows: [], product_rows: [] }, outflow: { brand_rows: [], product_rows: [] } } }));
run(build, ["--input", invalidRaw, "--output-dir", resolve(temp, "invalid-tables")], 1);

console.log("Offline smoke tests passed.");

function report(flowType, crowdId, reportId, brandRows, productRows) {
  return {
    flow_type: flowType,
    crowd_name: `${flowType}示例人群`,
    crowd_id: crowdId,
    crowd_count: "1000",
    crowd_status: "计算完成",
    report_name: `${flowType}示例报告`,
    report_id: reportId,
    report_status: "计算完成",
    analysis_date_range: "20250101-20251231",
    category_names: ["示例类"],
    title_keyword_filter: ["示例词"],
    brand_rows: brandRows,
    product_rows: productRows,
    collection_note: ""
  };
}

function run(script, values, expectedStatus) {
  const result = spawnSync(process.execPath, [script, ...values], { encoding: "utf8" });
  assert.equal(result.status, expectedStatus, `${script}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
}
