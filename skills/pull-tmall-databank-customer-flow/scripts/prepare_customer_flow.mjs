#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";

const TMALL_SELECTION_LV2 = "16612#|#4";
const PUBLIC_ALL_CHANNEL = "16748#|#ALL";
const ITEM_PAY = "16709#|#PAY";
const PUBLIC_CATE_PAY = "18919#|#CATE_PUBLIC_PAY";
const NAME_RE = /^[0-9A-Za-z_\u4e00-\u9fff]+$/;
const KEY_RE = /^[a-z0-9_-]+$/;

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.input || !args["output-dir"]) {
  printHelp();
  process.exit(args.help ? 0 : 2);
}

const inputPath = resolve(args.input);
const outputRoot = resolve(args["output-dir"]);
const rows = await readRows(inputPath);
if (!rows.length) throw new Error("The request file contains no data rows.");

const results = [];
const names = new Map();
for (let index = 0; index < rows.length; index += 1) {
  const row = normalizeObject(rows[index]);
  const validation = validateAndNormalize(row, index + 1);
  const safeKey = safeRunPart(validation.normalized.product_key || `row_${index + 1}`);
  const datePart = /^\d{8}$/.test(validation.normalized.observe_from)
    ? validation.normalized.observe_from.slice(2)
    : `row_${index + 1}`;
  const provisionalDir = resolve(outputRoot, `${safeKey}_${datePart}`);

  for (const name of validation.generatedNames) {
    const namespace = name.field.includes("package") ? "audience" : "report";
    const nameKey = `${namespace}::${name.value}`;
    const previous = names.get(nameKey);
    if (previous && previous.signature !== validation.signature) {
      validation.errors.push(`${name.field} duplicates a different request row: ${name.value}`);
    } else {
      names.set(nameKey, { signature: validation.signature, row: index + 1 });
    }
  }

  const manifest = {
    row: index + 1,
    status: validation.errors.length ? "blocked" : validation.warnings.length ? "ready_with_warnings" : "ready",
    errors: validation.errors,
    warnings: validation.warnings,
    effective_thresholds: validation.effectiveThresholds,
    names: Object.fromEntries(validation.generatedNames.map((item) => [item.field, item.value]))
  };
  if (validation.errors.length) {
    await writeStableJson(resolve(provisionalDir, "validation.json"), manifest);
    results.push({ row: index + 1, status: "blocked", output_dir: provisionalDir, errors: validation.errors });
    continue;
  }

  const plan = buildPlan(validation.normalized, validation.effectiveThresholds, validation.generatedNames);
  const runDir = resolve(outputRoot, plan.runKey);
  const normalizedSnapshot = {
    ...validation.normalized,
    product_item_ids: splitList(validation.normalized.product_item_ids),
    market_leaf_cate_ids: splitList(validation.normalized.market_leaf_cate_ids),
    additional_market_leaf_cate_ids: splitList(validation.normalized.additional_market_leaf_cate_ids),
    market_title_keywords: splitList(validation.normalized.market_title_keywords),
    effective_thresholds: validation.effectiveThresholds
  };
  await writeStableJson(resolve(runDir, "request.normalized.json"), normalizedSnapshot);
  await writeStableJson(resolve(runDir, "validation.json"), { ...manifest, output_dir: runDir });
  await writeStableJson(resolve(runDir, "plan.json"), plan);
  for (const step of plan.executionPlan) {
    await writeStableJson(resolve(runDir, "audience-payloads", `${step.key}.json`), {
      ...step.payload,
      crowdName: step.packageName
    });
  }
  results.push({
    row: index + 1,
    status: manifest.status,
    run_key: plan.runKey,
    output_dir: runDir,
    packages: plan.names,
    reports: plan.reportNames,
    warnings: validation.warnings
  });
}

const summary = {
  input: inputPath,
  total_rows: rows.length,
  ready_rows: results.filter((item) => item.status !== "blocked").length,
  blocked_rows: results.filter((item) => item.status === "blocked").length,
  results
};
console.log(JSON.stringify(summary, null, 2));
if (summary.blocked_rows) process.exitCode = 2;

function validateAndNormalize(row, rowNumber) {
  const errors = [];
  const warnings = [];
  const required = [
    "product_key", "product_short", "category_short", "shop_id", "product_item_ids",
    "market_leaf_cate_ids", "market_title_keywords", "r12_from", "r12_to",
    "observe_from", "observe_to"
  ];
  for (const key of required) {
    if (!row[key]) errors.push(`row ${rowNumber}: missing required field ${key}`);
  }
  for (const [key, value] of Object.entries(row)) {
    if (/REPLACE_WITH_|LOCAL_ONLY/i.test(value)) errors.push(`row ${rowNumber}: ${key} still contains a public placeholder`);
  }
  if (row.product_key && !KEY_RE.test(row.product_key)) {
    errors.push(`row ${rowNumber}: product_key must contain only lowercase letters, digits, hyphen, or underscore`);
  }
  validateIds(row.shop_id, "shop_id", errors, rowNumber, false);
  validateIds(row.product_item_ids, "product_item_ids", errors, rowNumber, true);
  validateIds(row.market_leaf_cate_ids, "market_leaf_cate_ids", errors, rowNumber, true);
  if (row.additional_market_leaf_cate_ids) {
    validateIds(row.additional_market_leaf_cate_ids, "additional_market_leaf_cate_ids", errors, rowNumber, true);
  }
  if (!splitList(row.market_title_keywords).length) errors.push(`row ${rowNumber}: market_title_keywords is empty`);

  for (const key of ["r12_from", "r12_to", "observe_from", "observe_to"]) {
    if (row[key] && !isDate8(row[key])) errors.push(`row ${rowNumber}: ${key} must be a valid YYYYMMDD date`);
  }
  if (isDate8(row.r12_from) && isDate8(row.r12_to) && row.r12_from > row.r12_to) {
    errors.push(`row ${rowNumber}: r12_from is after r12_to`);
  }
  if (isDate8(row.observe_from) && isDate8(row.observe_to) && row.observe_from > row.observe_to) {
    errors.push(`row ${rowNumber}: observe_from is after observe_to`);
  }
  if (isDate8(row.r12_to) && isDate8(row.observe_from) && row.r12_to >= row.observe_from) {
    if (!toBoolean(row.allow_period_overlap)) {
      errors.push(`row ${rowNumber}: R12 and observation periods overlap; set allow_period_overlap=true only after confirming the cohort meaning`);
    } else {
      warnings.push(`row ${rowNumber}: R12 and observation periods overlap by explicit request`);
    }
  }

  const payMin = parseThreshold(row.pay_min, 50, "pay_min", errors, rowNumber);
  const effectiveThresholds = {
    pay_min: payMin,
    category_pay_min: parseThreshold(row.category_pay_min, payMin, "category_pay_min", errors, rowNumber),
    base_product_pay_min: parseThreshold(row.base_product_pay_min, null, "base_product_pay_min", errors, rowNumber),
    observe_product_pay_min: parseThreshold(row.observe_product_pay_min, payMin, "observe_product_pay_min", errors, rowNumber),
    outflow_product_pay_min: parseThreshold(row.outflow_product_pay_min, payMin, "outflow_product_pay_min", errors, rowNumber),
    outflow_market_pay_min: parseThreshold(row.outflow_market_pay_min, payMin, "outflow_market_pay_min", errors, rowNumber)
  };
  if (!row.pay_min) warnings.push(`row ${rowNumber}: pay_min defaulted to 50 RMB`);
  if (effectiveThresholds.base_product_pay_min === null) {
    warnings.push(`row ${rowNumber}: base_product_pay_min is open; any historical purchase excludes the customer from inflow`);
  }

  const suffix = isDate8(row.observe_from) ? row.observe_from.slice(2) : "DATE";
  const generatedNames = [
    { field: "inflow_package_name", value: row.inflow_package_name || `${row.category_short}未购${row.product_short}转${row.product_short}_${suffix}` },
    { field: "outflow_package_name", value: row.outflow_package_name || `${row.product_short}流出${row.category_short}_${suffix}` },
    { field: "inflow_report_name", value: row.inflow_report_name || `${row.product_short}流入偏好_${suffix}` },
    { field: "outflow_report_name", value: row.outflow_report_name || `${row.product_short}流出偏好_${suffix}` }
  ];
  for (const item of generatedNames) validateName(item.value, item.field, errors, rowNumber);
  if (generatedNames[0].value && generatedNames[0].value === generatedNames[1].value) {
    errors.push(`row ${rowNumber}: inflow and outflow package names must be different`);
  }
  if (generatedNames[2].value && generatedNames[2].value === generatedNames[3].value) {
    errors.push(`row ${rowNumber}: inflow and outflow report names must be different`);
  }

  const normalized = {
    ...row,
    pay_min: row.pay_min || "50",
    allow_period_overlap: toBoolean(row.allow_period_overlap),
    request_note: row.request_note || ""
  };
  const signature = JSON.stringify({
    product_key: normalized.product_key,
    shop_id: normalized.shop_id,
    product_item_ids: splitList(normalized.product_item_ids),
    market_leaf_cate_ids: splitList(normalized.market_leaf_cate_ids),
    market_title_keywords: splitList(normalized.market_title_keywords),
    r12: [normalized.r12_from, normalized.r12_to],
    observe: [normalized.observe_from, normalized.observe_to],
    effectiveThresholds
  });
  return { errors, warnings, normalized, effectiveThresholds, generatedNames, signature };
}

function buildPlan(row, thresholds, generatedNames) {
  const nameMap = Object.fromEntries(generatedNames.map((item) => [item.field, item.value]));
  const productItemIds = splitList(row.product_item_ids);
  const marketLeafCateIds = unique([
    ...splitList(row.market_leaf_cate_ids),
    ...splitList(row.additional_market_leaf_cate_ids)
  ]);
  const titleKeywords = splitList(row.market_title_keywords);
  const categoryBase = marketCategoryPayload({
    leafCateIds: marketLeafCateIds,
    titleKeywords,
    from: row.r12_from,
    to: row.r12_to,
    payMin: thresholds.category_pay_min
  });
  const productBaseForInflow = commodityItemPayload({
    shopId: row.shop_id,
    itemIds: productItemIds,
    from: row.r12_from,
    to: row.r12_to,
    payMin: thresholds.base_product_pay_min
  });
  const productObserve = commodityItemPayload({
    shopId: row.shop_id,
    itemIds: productItemIds,
    from: row.observe_from,
    to: row.observe_to,
    payMin: thresholds.observe_product_pay_min
  });
  const productBaseForOutflow = commodityItemPayload({
    shopId: row.shop_id,
    itemIds: productItemIds,
    from: row.r12_from,
    to: row.r12_to,
    payMin: thresholds.outflow_product_pay_min
  });
  const marketObserve = marketCategoryPayload({
    leafCateIds: marketLeafCateIds,
    titleKeywords,
    from: row.observe_from,
    to: row.observe_to,
    payMin: thresholds.outflow_market_pay_min
  });
  const inflowPayload = combine(categoryBase, productBaseForInflow, productObserve);
  const outflowPayload = combine(productBaseForOutflow, productObserve, marketObserve);
  const runKey = `${row.product_key}_${row.r12_from.slice(2)}_${row.observe_from.slice(2)}`;

  return {
    type: "tmall_databank_customer_flow_plan",
    version: 1,
    runKey,
    productKey: row.product_key,
    productShort: row.product_short,
    categoryShort: row.category_short,
    itemCount: productItemIds.length,
    category: { marketLeafCateIds, titleKeywords },
    dateScope: { r12: [row.r12_from, row.r12_to], observe: [row.observe_from, row.observe_to] },
    moneyScope: thresholds,
    formulas: {
      inflow: "(R12市场同品类购买者 - R12本品购买者) ∩ 观察期本品购买者",
      outflow: "(R12本品购买者 - 观察期本品购买者) ∩ 观察期市场同品类购买者"
    },
    names: { inflow: nameMap.inflow_package_name, outflow: nameMap.outflow_package_name },
    reportNames: { inflow: nameMap.inflow_report_name, outflow: nameMap.outflow_report_name },
    executionPlan: [
      { key: "inflow", flowType: "老客流入", packageName: nameMap.inflow_package_name, payload: inflowPayload },
      { key: "outflow", flowType: "老客流出", packageName: nameMap.outflow_package_name, payload: outflowPayload }
    ],
    reportPlan: [
      reportPlan("老客流入", nameMap.inflow_package_name, nameMap.inflow_report_name, row.r12_from, row.r12_to, marketLeafCateIds, titleKeywords),
      reportPlan("老客流出", nameMap.outflow_package_name, nameMap.outflow_report_name, row.observe_from, row.observe_to, marketLeafCateIds, titleKeywords)
    ],
    interpretationBoundary: "Inflow and outflow have different population bases. Do not call a subtraction of total counts net loss."
  };
}

function commodityItemPayload({ shopId, itemIds, from, to, payMin }) {
  return {
    crowdName: "未命名",
    list: [{
      selectionLv1: ["COMMODITY", "ITEM"],
      selectionLv3: {
        shop: `${shopId}#|#${shopId}`,
        keywords: null,
        cate: "ALL",
        bhv: [ITEM_PAY],
        frequency: { op: "OPEN_OPEN" },
        money: moneyFilter(payMin),
        dateType: "ABSOLUTE_DATE_RANGE",
        dateValue: { from, to },
        selectedGoodsType: "2",
        item: itemIds
      },
      tipProperty: null,
      fromPoolId: 0,
      selectionLv2: [TMALL_SELECTION_LV2],
      selectionLv2Name: "天猫"
    }],
    compute: "(0)"
  };
}

function marketCategoryPayload({ leafCateIds, titleKeywords, from, to, payMin }) {
  return {
    crowdName: "未命名",
    list: [{
      selectionLv1: ["COMMON_TOUCH", "PUBLIC_CATE_BHV"],
      selectionLv3: {
        extraFilters: {
          channel: [PUBLIC_ALL_CHANNEL],
          frequency: { op: "OPEN_OPEN" },
          price: moneyFilter(payMin),
          itemprice: moneyFilter(payMin),
          title: titleKeywords
        },
        leafCates: leafCateIds.map((id) => `${id}#|#${id}`),
        bhv: [PUBLIC_CATE_PAY],
        dateType: "ABSOLUTE_DATE_RANGE",
        dateValue: { from, to }
      },
      fromPoolId: 0
    }],
    compute: "(0)"
  };
}

function combine(first, second, third) {
  return {
    crowdName: "未命名",
    list: [payloadCondition(first, 0), payloadCondition(second, 1), payloadCondition(third, 2)],
    compute: "(0)d(1)n(2)"
  };
}

function payloadCondition(payload, fromPoolId) {
  const condition = structuredClone(payload.list[0]);
  condition.fromPoolId = fromPoolId;
  if (fromPoolId > 0) condition.op = "INIT";
  return condition;
}

function reportPlan(flowType, crowdPackageName, reportName, from, to, categoryIds, keywords) {
  return {
    reportType: "人群品类偏好",
    flowType,
    crowdPackageName,
    reportName,
    analysisCategoryLeafCateIds: categoryIds,
    categoryProductLimitMode: "指定标题关键词",
    categoryProductTitleKeywords: keywords,
    analysisChannel: "所有销售渠道",
    customTitleWordDimension: keywords,
    dateMode: "固定日期",
    dateValue: { from, to },
    resultSections: ["购中偏好分析/品牌偏好分析", "购中偏好分析/商品偏好分析"]
  };
}

function moneyFilter(value) {
  return value === null ? { op: "OPEN_OPEN" } : { op: "OPEN_CLOSE", min: value };
}

async function readRows(filePath) {
  const text = await readFile(filePath, "utf8");
  if (extname(filePath).toLowerCase() === ".json") {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  const table = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!table.length) return [];
  const [headers, ...records] = table;
  return records
    .filter((record) => record.some((value) => String(value).trim()))
    .map((record) => Object.fromEntries(headers.map((header, index) => [String(header).trim(), record[index] ?? ""])));
}

function normalizeObject(value) {
  return Object.fromEntries(Object.entries(value || {}).map(([key, item]) => [
    String(key).trim(),
    Array.isArray(item) ? item.join(",") : item === null || item === undefined ? "" : String(item).trim()
  ]));
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field);
      if (row.some((item) => item.length)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    if (row.some((item) => item.length)) rows.push(row);
  }
  return rows;
}

function validateIds(value, field, errors, rowNumber, list) {
  const values = list ? splitList(value) : [value];
  if (!values.length || values.some((item) => !/^\d+$/.test(item))) {
    errors.push(`row ${rowNumber}: ${field} must contain ${list ? "one or more digit-only IDs" : "a digit-only ID"}`);
  }
}

function validateName(value, field, errors, rowNumber) {
  if (!value || value.length > 20 || !NAME_RE.test(value)) {
    errors.push(`row ${rowNumber}: ${field} must be 1-20 Chinese/ASCII letter/digit/underscore characters (${value || "blank"})`);
  }
}

function parseThreshold(value, fallback, field, errors, rowNumber) {
  if (value === "" || value === undefined || value === null) return fallback;
  if (["NONE", "OPEN", "OPEN_OPEN", "不设", "无"].includes(String(value).trim().toUpperCase())) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    errors.push(`row ${rowNumber}: ${field} must be a non-negative number or NONE`);
    return fallback;
  }
  return number;
}

function isDate8(value) {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function splitList(value) {
  return String(value || "").split(/[\s,，;；]+/).map((item) => item.trim()).filter(Boolean);
}

function unique(values) {
  return [...new Set(values)];
}

function toBoolean(value) {
  return ["1", "true", "yes", "y", "是"].includes(String(value || "").trim().toLowerCase());
}

function safeRunPart(value) {
  return String(value || "row").replace(/[^a-zA-Z0-9_-]/g, "_") || "row";
}

async function writeStableJson(filePath, value) {
  const content = `${JSON.stringify(value, null, 2)}\n`;
  let existing = null;
  try {
    existing = await readFile(filePath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (existing !== null) {
    if (existing === content) return;
    throw new Error(`Refusing to overwrite a different existing file: ${filePath}`);
  }
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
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
  console.log("Usage: node prepare_customer_flow.mjs --input <request.csv|json> --output-dir <private-run-root>");
}
