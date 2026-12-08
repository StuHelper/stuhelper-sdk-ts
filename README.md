# stuhelper-sdk-ts (`@stuhelper/sdk`)

更新日期：2026-12-09。

StuHelper 跨端共享的平台无关 TypeScript SDK 与单一契约出口，由 `stuhelper-web`、`stuhelper-admin`、`stuhelper-miniprogram` 及未来原生多端统一锁定版本消费。

## 架构约束

- **宿主平台无关且支持 ESM Tree-shaking**：核心层不直接耦合浏览器 DOM、`window`/`document`、Vue 运行时或微信 `wx` 全局对象；平台传输通过 `transport/browser` 与 `transport/wechat` 注入。
- **行业标准库栈**：统一承载全模块 OpenAPI 生成类型、`openapi-fetch` 强类型客户端、`Valibot`（或编译期生成的静态校验器，严禁向生产包塞入完整 OpenAPI JSON）、`@tanstack/query-core` 查询内核与 `@yornaath/batshit`（DataLoader 微批合并器，终结散碎 `lookup` N+1 请求）。
- **风控挂起重放与构建隔离**：内置全局 `403 challenge_required` 挂起重放拦截器（唤起天御 L1~L3 验证码换取通行证后无感重放并发队列）与 `429 rate_limited` 精确退避解析；编译产物 `dist/` 不提交进 Git。

## 导出边界

- `@stuhelper/sdk/errors`：RFC 9457 `ProblemDetails` 归一化、`ApiError` 与 `429` 重试退避解析。
- `@stuhelper/sdk/validators`：基于 `Valibot` 或编译期静态规则的参数与日期校验（无运行时完整 OpenAPI JSON 解析）。
- `@stuhelper/sdk/mutation`：幂等写入防重状态机（`Mutation`、`Idempotency-Key` 锁定）。
- `@stuhelper/sdk/guard`：`403 challenge_required` 挂起重放拦截器与通行证队列协调。
- `@stuhelper/sdk/batch`：基于 `@yornaath/batshit` 的课程、教师、学院与用户摘要微批合并器。
- `@stuhelper/sdk/transport`：平台无关 `Transport` 与 `openapi-fetch` 封装，以及 `transport/browser`（同源 Cookie + CSRF）与 `transport/wechat`（`wx.request` + Bearer）适配器。
- `@stuhelper/sdk/capabilities` / `session` / `academic` / `resources` / `favorites` / `legal` / `notifications` / `verification` / `admin`：分域强类型业务客户端与查询键构造器。

## 常用命令

```bash
make setup
make check
make build
```
