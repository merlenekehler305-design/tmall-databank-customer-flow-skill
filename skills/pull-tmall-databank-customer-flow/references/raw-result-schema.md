# Raw result schema

Save UTF-8 JSON. Preserve suppressed and blank platform values as strings; do not coerce them to zero.

```json
{
  "type": "customer_flow_preference_detail",
  "run_key": "example_product_250101_260101",
  "captured_at": "2026-07-22T00:00:00.000Z",
  "request_snapshot": "request.normalized.json",
  "reports": {
    "inflow": {
      "flow_type": "老客流入",
      "crowd_name": "示例流入_260101",
      "crowd_id": "LOCAL_ONLY",
      "crowd_count": "LOCAL_ONLY",
      "crowd_status": "计算完成",
      "report_name": "示例流入偏好_260101",
      "report_id": "LOCAL_ONLY",
      "report_status": "计算完成",
      "analysis_date_range": "20250101-20251231",
      "category_names": ["示例类目"],
      "title_keyword_filter": ["示例关键词"],
      "brand_rows": [
        {"page": 1, "rank": 1, "brand_name": "示例品牌", "buyer_count_index": "123", "yoy": "10%"}
      ],
      "product_rows": [
        {"page": 1, "rank": 1, "product_name": "示例商品", "brand_name": "示例品牌", "item_id": "LOCAL_ONLY", "product_url": "", "buyer_count": "456"}
      ],
      "collection_note": ""
    },
    "outflow": {
      "flow_type": "老客流出",
      "crowd_name": "示例流出_260101",
      "crowd_id": "LOCAL_ONLY",
      "crowd_count": "LOCAL_ONLY",
      "crowd_status": "计算完成",
      "report_name": "示例流出偏好_260101",
      "report_id": "LOCAL_ONLY",
      "report_status": "计算完成",
      "analysis_date_range": "20260101-20260630",
      "category_names": ["示例类目"],
      "title_keyword_filter": ["示例关键词"],
      "brand_rows": [],
      "product_rows": [],
      "collection_note": "No rows displayed"
    }
  }
}
```

The local raw file may contain real IDs and metrics. It must never be copied into the Skill directory or committed.
