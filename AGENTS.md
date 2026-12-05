# 工程约定

<!-- updated: 2026-12-05 -->

- 本仓库维护 StuHelper 跨端共享的平台无关 TypeScript SDK（`@stuhelper/sdk`），供 `stuhelper-web` 与 `stuhelper-miniprogram` 等前端客户端共用。
- 核心层不得直接依赖浏览器 DOM、Vue 运行时或微信全局对象 `wx`；平台差异统一通过 `transport/browser` 与 `transport/wechat` 适配器注入。
- 面向小程序的分域导出必须保持轻量、可 Tree-shaking，严禁在运行时打包未裁剪的完整 OpenAPI 文档。
- 日常改动在 `workspace/worktrees/<任务>/sdk-ts` 独立工作树开发，使用 `make check` 验证类型、代码规范、单测与构建。
- 公共工程规则见 [StuHelper 工程约定](https://github.com/StuHelper/stuhelper/blob/develop/AGENTS.md)。
