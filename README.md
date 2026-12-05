# stuhelper-sdk-ts (`@stuhelper/sdk`)

StuHelper 平台无关 TypeScript SDK，由 `stuhelper-web` 与 `stuhelper-miniprogram` 共享，零第三方运行时依赖。

## 导出边界

- `@stuhelper/sdk/errors`：服务端错误码归一化、`ApiError` 与重试时间解析。
- `@stuhelper/sdk/schema`：跨运行时 JSON Schema / 日期校验与 OpenAPI 裁剪工具。
- `@stuhelper/sdk/mutation`：幂等写入防重状态机（`Mutation`、`snapshot`）。
- `@stuhelper/sdk/text-encoding`：纯 JS 实现的评课正文 v1 编解码（不依赖 `atob` / `TextDecoder`）。
- `@stuhelper/sdk/transport`：平台无关 `Transport` 与 `HttpClient`。
- `@stuhelper/sdk/transport/browser`：浏览器同源 Cookie + CSRF 传输适配器。
- `@stuhelper/sdk/transport/wechat`：微信小程序 `wx.request` + Bearer 会话传输适配器。
- `@stuhelper/sdk/capabilities` / `session` / `academic` / `favorites` / `legal` / `notifications` / `verification`：分域业务客户端与状态机。

## 常用命令

```bash
make setup
make check
make build
```
