# 天猫数据银行老客流入流出 Skill

这是一个给 Codex 使用的公开 Skill，用于把“数据银行老客流入/老客流出拉数”变成可校验、可回查、可复用的工作流：先在本地检查店铺、商品、类目、日期和金额口径，再通过你已登录且有权限的数据银行页面创建/复用人群包和人群品类偏好报告，最后把原始证据与方向性对照结果分开保存。

仓库不包含任何真实店铺 ID、商品 ID、品牌词、账号、Cookie、浏览器登录态或业务结果。默认金额门槛是 `50元+`，使用时可以在本地请求表里修改。

## 安装

把下面这个 Skill 文件夹链接发给 Codex：

```text
https://github.com/merlenekehler305-design/tmall-databank-customer-flow-skill/tree/main/skills/pull-tmall-databank-customer-flow
```

然后说：

```text
请安装这个 Skill，并告诉我安装是否成功：https://github.com/merlenekehler305-design/tmall-databank-customer-flow-skill/tree/main/skills/pull-tmall-databank-customer-flow
```

安装需要明确同意。安装后，在新任务里使用 `$pull-tmall-databank-customer-flow`。

## 使用

1. 把 Skill 中的 `assets/customer-flow-request.example.csv` 复制到你自己的项目文件夹。
2. 用你有权限分析的真实店铺 ID、商品 ID、类目 ID、标题关键词和日期替换占位符；不要把填写后的文件放回 Skill 或提交 GitHub。
3. 打开并登录天猫数据银行，保持页面可见。
4. 对 Codex 说：

```text
请使用 $pull-tmall-databank-customer-flow，先校验这份请求表并把两个人群公式、日期、金额门槛和将要创建的名称给我确认；确认后在我已登录的数据银行里跑数，保留原始证据，最终给我一份校验过的结果 Excel。请求表路径：<本地路径>
```

平台的人群包和报告通常需要异步计算，Skill 会复用同名结果并回查状态，不会自动删除旧人群。

## 结果边界

- 老客流入和老客流出是两个不同母体，不能把总人数直接相减后称为“净流失”。
- 品牌偏好使用购买人数指数，商品偏好使用购买人数，单位必须分开。
- 方向性差值只能作为探索代理，不是逐人 CRM 迁移证据。
- 页面改版、字段含义不清或登录失效时，Skill 会停在具体失败步骤，不会猜口径或绕过验证。

## 公开仓库隐私边界

请勿提交真实请求表、结果、截图、店铺/商品/人群/报告 ID、品牌词、用户名、本机路径、令牌、Cookie 或浏览器配置。仓库的 `.gitignore` 只能降低误提交概率，发布前仍需检查待提交文件。

## 仓库结构

```text
skills/pull-tmall-databank-customer-flow/
├── SKILL.md
├── agents/openai.yaml
├── assets/customer-flow-request.example.csv
├── references/
└── scripts/
```

本项目是面向获授权账号的非官方工作流，不隶属于或受天猫/阿里巴巴官方支持。使用者应遵守所在公司的数据政策、账号权限和平台规则。
