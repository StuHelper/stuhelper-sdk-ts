# stuhelper-sdk-ts (`@stuhelper/sdk`)

更新日期：2026-12-09。

StuHelper 跨端共享的 TypeScript 接口 SDK，供 `stuhelper-web`、`stuhelper-admin`、`stuhelper-miniprogram` 及后续原生客户端锁定版本使用。

## 设计要点

- **环境无关与 ESM Tree-shaking**：核心层不引用浏览器 DOM、`window`/`document`、Vue 运行时或微信 `wx` 全局对象；平台底层请求通过 `transport/browser` 与 `transport/wechat` 注入。
- **成熟开源库组合**：包含全模块 OpenAPI 生成类型、`openapi-fetch` 客户端、`Valibot`（或编译期静态校验函数，不在生产包内打入完整 OpenAPI JSON）、`@tanstack/query-core` 与 `@yornaath/batshit`（合并列表中的散碎 `lookup` 请求）。
- **风控挑战重放与构建隔离**：内置 `403 challenge_required` 挂起重放拦截器（完成天御 L1~L3 验证换取通行证后自动重放挂起请求）与 `429 rate_limited` 退避解析；编译输出 `dist/` 不提交进 Git。

## 模块导出

- `@stuhelper/sdk/errors`：RFC 9457 `ProblemDetails` 错误解析、`ApiError` 与 `429` 重试等待时间解析。
- `@stuhelper/sdk/validators`：基于 `Valibot` 或编译期静态规则的字段与日期校验。
- `@stuhelper/sdk/mutation`：带 `Idempotency-Key` 锁定的幂等写入防重状态管理。
- `@stuhelper/sdk/guard`：`403 challenge_required` 请求队列挂起、验证码通行证回调与自动重放。
- `@stuhelper/sdk/batch`：基于 `@yornaath/batshit` 的课程、教师、学院与用户摘要批量查询合并。
- `@stuhelper/sdk/query-keys`：顶层绑定 `[principalId, schoolId, domain, ...]` 的 QueryKey 工厂、分层 `staleTime` 与作用域缓存清空辅助。
- `@stuhelper/sdk/transport`：环境无关 `Transport`、`EtagMemoryCache` 与 `openapi-fetch` 封装，以及 `transport/browser`（同源 Cookie + CSRF）和 `transport/wechat`（`wx.request` + Bearer + `X-Guard-Pass`）适配器。
- `@stuhelper/sdk/domains/*` 与 `@stuhelper/sdk/generated/*`：全 24 份后端 OpenAPI 契约生成的 TypeScript 类型与按域拆分的 `openapi-fetch` 客户端（`platform`、`session`、`legal`、`catalog`、`reviews`、`resources`、`media`、`storage`、`verification`、`profiles`、`favorites`、`notifications`、`search`、`groups`、`billing`、`open-platform`、`guard`、`moderation`、`admin`）。
- `@stuhelper/sdk/capabilities` / `session` / `academic` / `resources` / `favorites` / `legal` / `notifications` / `verification`：轻量化跨端客户端与状态机封装。

## 常用命令

```bash
make setup
make check
make build
```
