# Input contract

Use one request row per product and analysis window. CSV and JSON are supported. JSON may contain one object or an array of objects.

## Required fields

| Field | Meaning | Rule |
| --- | --- | --- |
| `product_key` | Stable local task key | lowercase letters, digits, hyphens, or underscores |
| `product_short` | Short product label used in names | 1-8 visible characters recommended |
| `category_short` | Short category label used in names | required |
| `shop_id` | Authorized Tmall store ID | digits only; never commit the real value |
| `product_item_ids` | All in-scope item IDs | whitespace/Chinese comma/comma/semicolon separated; digits only |
| `market_leaf_cate_ids` | Target market leaf-category IDs | one or more IDs; digits only |
| `market_title_keywords` | Title keywords limiting the target category | one or more values; confirm exact business meaning |
| `r12_from` | Historical cohort start | `YYYYMMDD` |
| `r12_to` | Historical cohort end | `YYYYMMDD` |
| `observe_from` | Observation start | `YYYYMMDD` |
| `observe_to` | Observation end | `YYYYMMDD` |

## Optional fields

| Field | Default | Meaning |
| --- | --- | --- |
| `pay_min` | `50` | Shared fallback purchase threshold in RMB |
| `category_pay_min` | `pay_min` | R12 market-category purchase threshold |
| `base_product_pay_min` | no minimum | R12 product exclusion/base threshold |
| `observe_product_pay_min` | `pay_min` | Observation product threshold |
| `outflow_product_pay_min` | `pay_min` | R12 product base threshold for outflow |
| `outflow_market_pay_min` | `pay_min` | Observation market-category threshold |
| `additional_market_leaf_cate_ids` | empty | Explicit extra leaf categories; never infer them |
| `inflow_package_name` | generated | Exact audience package name, max 20 characters |
| `outflow_package_name` | generated | Exact audience package name, max 20 characters |
| `inflow_report_name` | generated | Exact inflow report name, max 20 characters |
| `outflow_report_name` | generated | Exact outflow report name, max 20 characters |
| `allow_period_overlap` | `false` | Must be `true` to accept overlapping R12 and observation periods |
| `request_note` | empty | Local audit note; do not include secrets |

Use `NONE` for an explicitly open/no-minimum threshold. Blank optional threshold cells use the listed fallback.

## Blocking validation

Stop before browser work when:

- a required field is absent;
- a date is invalid or start is after end;
- periods overlap without `allow_period_overlap=true`;
- an ID contains non-digits;
- no item ID, leaf category, or title keyword is supplied;
- a generated or supplied name exceeds 20 characters or contains characters outside Chinese, ASCII letters, digits, and underscore;
- two rows produce the same package or report name with different definitions.

The request file is private business data. Keep it outside the installed Skill and public repository.
