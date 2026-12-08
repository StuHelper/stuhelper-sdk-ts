# 工程约定

更新日期：2026-12-09。

遵循 [StuHelper 根仓工程约定](https://github.com/StuHelper/stuhelper/blob/develop/AGENTS.md)。本仓库维护跨端唯一契约与客户端 SDK（`@stuhelper/sdk`），供 `stuhelper-web`、`stuhelper-admin`、`stuhelper-miniprogram` 及未来原生多端共享。

## 专属边界与约束

- 核心层保持宿主平台无关（严禁直接耦合浏览器 DOM、`window`/`document`、Vue 运行时或微信 `wx` 全局对象）且支持 ESM Tree-shaking；平台传输差异通过 `transport/browser` 与 `transport/wechat` 适配器注入。
- 统一承载全模块 OpenAPI 生成类型、`openapi-fetch` 强类型客户端、`Valibot`（或编译期生成的静态校验器）、`@tanstack/query-core` 查询内核、`@yornaath/batshit` 微批合并器与全局 `403 challenge_required` 挂起重放拦截器。
- 废除“零运行时依赖”旧教条，但引入的共享依赖须满足宿主无关与 Tree-shaking 准入标准，严禁将未裁剪的完整 OpenAPI JSON 塞入生产包，严禁将编译产物 `dist/` 提交进 Git。
- 提供方 OpenAPI 变更后，先同步契约来源记录与生成类型再发布新版本供各消费方锁定使用，禁止手改生成文件。

## 本地验证

- 执行 `make setup && make check` 验证类型检查、代码规范、单测、Tree-shaking 导出与构建产物。
