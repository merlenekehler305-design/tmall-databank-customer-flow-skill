---
name: pull-tmall-databank-customer-flow
description: Validate, run, poll, and evidence Tmall Databank 老客流入/老客流出 analysis for an authorized account, then collect 人群品类偏好 brand and product tables into auditable local outputs. Use when the user mentions 数据银行流入流出、老客流入、老客流出/流失、品类偏好报告、流入流出拉数，或提供店铺 ID、商品 ID、类目 ID、R12/观察期要求批量跑数。
---

# Pull Tmall Databank Customer Flow

Run the workflow against the user's already-authorized Tmall Databank session. Keep request inputs, platform evidence, and interpretation as separate layers.

## Non-negotiable boundaries

- Operate only on the account, store, products, and periods the user is authorized to analyze.
- Never ask for, read from disk, store, print, or commit passwords, cookies, tokens, browser profiles, or CAPTCHA material.
- Never automate login, CAPTCHA, account authorization, or permission escalation. Let the user complete those steps in the visible browser.
- Never submit a package or report until the exact request has passed local validation.
- Never publish request files, raw results, screenshots, shop IDs, item IDs, crowd IDs, report IDs, or business metrics.
- Never overwrite raw evidence. Write each run into a new local run directory; treat an identical existing plan as an idempotent no-op.
- Stop when the page structure or field meaning is ambiguous. Preserve a screenshot or error note locally and name the failed step.

## Define the cohorts correctly

Read [references/input-contract.md](references/input-contract.md) before planning.

Use these formulas:

- 老客流入 = `(R12 全市场同品类购买者 - R12 本品购买者) ∩ 观察期本品购买者`
- 老客流出 = `(R12 本品购买者 - 观察期本品购买者) ∩ 观察期全市场同品类购买者`

Default unspecified purchase thresholds to `50元+`. Record every effective threshold in the plan. Do not silently add a leaf category, title keyword, item ID, or store ID.

Treat the two cohorts as different populations. Do not subtract their total crowd counts and call the result “净流失”. Brand preference uses an index while product preference uses buyer count; keep the units explicit. Any inflow-minus-outflow comparison is an exploratory directional proxy, not a CRM-level customer migration count. See [references/evidence-boundaries.md](references/evidence-boundaries.md).

## Prepare and validate

Resolve every bundled asset, reference, and script relative to this Skill directory; do not assume the user's project is the current working directory.

1. Copy [assets/customer-flow-request.example.csv](assets/customer-flow-request.example.csv) outside the Skill directory. Replace every placeholder with local business inputs.
2. Keep one row per product and analysis window. Use 8-digit dates (`YYYYMMDD`).
3. Run:

```text
node <skill-directory>/scripts/prepare_customer_flow.mjs \
  --input <request.csv-or-json> \
  --output-dir <local-run-root>
```

4. Read the printed validation summary. Stop on any error. Resolve warnings with the user when they affect cohort meaning.
5. Before an external write, show the user the two cohort formulas, effective periods, thresholds, item count, leaf categories, and exact package/report names. If the current request already explicitly says to execute, continue; otherwise obtain confirmation.

The preparation script has no network access and no third-party dependencies. It writes a normalized request snapshot, validation manifest, plan, and importable audience payloads.

## Use the authorized browser session

Prefer the available Chrome-control capability when the user already has a logged-in Databank tab. Otherwise open Databank in a visible browser and pause for manual login. Do not launch a hidden session or copy login state between profiles.

For every execution step in `plan.json`:

1. Search the audience list for the exact package name.
2. If an exact match exists, record its ID, count, and status; do not create a duplicate.
3. If no exact match exists, open the custom-audience builder, clear stale conditions, choose `参数粘贴`, paste the corresponding payload file, verify the displayed logic, and create the named audience.
4. Record the platform response immediately in `run-state.json`.

Do not treat partial-name matches as exact. Never delete or rename an existing audience automatically.

## Poll and create reports

Audience and report calculation is asynchronous. Poll with a bounded wait/monitor mechanism rather than a tight loop.

1. Wait until both exact audience packages show `计算完成`.
2. For each audience, search its report list for the exact report name.
3. Reuse an exact existing report. Otherwise create `人群品类偏好` using the categories, title keywords, date range, and report name from `plan.json`.
4. For the inflow report use the configured R12 report range; for the outflow report use the configured observation range.
5. Record report ID, status, analysis dates, selected categories, and title-keyword filter.
6. Wait until both reports show `计算完成` before collecting results.

If Databank rejects a name or selection, do not improvise a different business definition. Return to local planning, version the name or input explicitly, and regenerate the plan.

## Collect raw evidence

Open each completed report, switch the brand and product sections to table view, and traverse all available pages. Save the raw result using [references/raw-result-schema.md](references/raw-result-schema.md).

Required evidence for each report:

- flow type, crowd name/ID/count/status;
- report name/ID/status and analysis date range;
- selected categories and title-keyword filter;
- all collected brand rows with rank, brand name, buyer-count index, and YoY when shown;
- all collected product rows with rank, product name, brand name, item ID/link, and buyer count when shown;
- capture timestamp and a note when pagination or a section is unavailable.

Never fabricate a missing cell or replace a suppressed value with zero.

## Build checked tables

Run:

```text
node <skill-directory>/scripts/build_evidence_tables.mjs \
  --input <customer-flow.raw.json> \
  --output-dir <local-run-root>/tables
```

The script writes separate raw-detail, brand-direction, and product-direction CSV files plus `evidence-manifest.json`. Preserve the original raw JSON beside them.

When an `.xlsx` deliverable is requested, use the spreadsheet capability to create a new workbook from those files. Include these sheets:

- `运行口径` — normalized inputs, cohort formulas, periods, thresholds, names, IDs, statuses;
- `品牌偏好明细` — inflow and outflow rows, unit=`购买人数指数`;
- `商品偏好明细` — inflow and outflow rows, unit=`购买人数`;
- `方向对照` — side-by-side values and clearly labeled `方向性差值代理`;
- `数据状态与口径` — warnings, missing pages/fields, capture time, and interpretation boundaries.

Do not overwrite a user workbook. Reopen and verify the output before delivery.

## Deliver

Return the local result files and state:

- products and date ranges completed;
- effective thresholds and category/title filters;
- package/report readiness;
- collected row counts and any missing pages or fields;
- validation errors and warnings;
- that totals are directional Databank evidence, not a per-person CRM cohort or formal net-loss result.
