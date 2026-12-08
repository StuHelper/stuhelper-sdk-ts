# 工程约定

更新日期：2026-12-09。

遵循 [StuHelper 根仓工程约定](https://github.com/StuHelper/stuhelper/blob/develop/AGENTS.md)。本仓库维护跨端共享的 TypeScript 接口 SDK（`@stuhelper/sdk`），供 `stuhelper-web`、`stuhelper-admin`、`stuhelper-miniprogram` 及后续原生客户端调用。

## 职责与技术约束

- 核心代码保持运行环境无关（不直接引用浏览器 DOM、`window`/`document`、Vue 运行时或微信 `wx` 全局对象），支持 ESM Tree-shaking；网络传输差异通过 `transport/browser` 与 `transport/wechat` 适配器注入。
- 集中提供全模块 OpenAPI 生成类型、`openapi-fetch` 请求客户端、`Valibot`（或编译期生成的静态校验函数）、`@tanstack/query-core`、`@yornaath/batshit` 批量查询合并以及 `403 challenge_required` 挂起重放。
- 通用功能优先选用满足环境无关与 Tree-shaking 要求的成熟开源库；禁止将未裁剪的完整 OpenAPI JSON 打入生产包，编译输出目录 `dist/` 不提交进 Git。
- 提供方修改 OpenAPI 后，先同步契约来源记录并重新生成类型代码，再发布新版本供各前端锁定安装，禁止手动修改生成文件。

## 本地验证

- 执行 `make setup && make check` 验证文档规则、类型检查、ESLint、单测、Tree-shaking 导出与构建产物。
