<p align="center">
  <img src="./public/icon/logo.png" width="76" height="76" alt="StaySigned Logo" />
</p>

<h1 align="center">StaySigned</h1>

<p align="center">
  <strong>关闭浏览器后，依然保持指定网站的 Session 级登录态。</strong><br/>
  支持 Chrome / Edge / Brave / Arc 与 Firefox 的跨浏览器 MV3 扩展。
</p>

<p align="center">
  <a href="https://github.com/aidev0x/stay-signed/releases/latest"><strong>下载最新安装包</strong></a> ·
  <a href="./README.md">English</a>
</p>

---

## 安装方式

直接从 [**GitHub Releases**](https://github.com/aidev0x/stay-signed/releases/latest) 下载预构建安装包即可，无需配置开发环境。

### Chrome / Edge / Brave / Arc
1. 前往 [Releases 页面](https://github.com/aidev0x/stay-signed/releases/latest) 下载 `stay-signed-x.y.z-chrome.zip` 并**解压**到一个不会轻易删除的目录。
2. 在浏览器地址栏打开 `chrome://extensions`（Edge 打开 `edge://extensions`）。
3. 开启右上角的**「开发者模式」**。
4. 点击**「加载已解压的扩展程序」**，选择刚刚解压出来的文件夹即可完成安装。

### Firefox
1. 前往 [Releases 页面](https://github.com/aidev0x/stay-signed/releases/latest) 下载 `stay-signed-x.y.z-firefox.zip`。
2. 在地址栏打开 `about:debugging#/runtime/this-firefox`。
3. 点击**「临时载入附加组件…」**，选择下载的 `.zip` 文件（或解压后的 `manifest.json`）。

> **提示**：建议将 **StaySigned** 固定（Pin）到浏览器工具栏，访问需要保持登录的网站时点击图标即可一键开启。

---

## 为什么需要 StaySigned？

不少网站（网盘、企业内网系统、路由器管理页、后台面板、论坛、SSO 系统等）使用 **Session Cookie**（无 `Expires` / `Max-Age` 属性，且通常带有 `HttpOnly` 标记）来保存登录态。一旦彻底退出浏览器再重新打开，这些登录信息就会被浏览器清空，导致每次都要重新登录。

**StaySigned** 仅对你**明确添加到白名单的网站**生效：

- **支持 `HttpOnly` Session Cookie 持久化**：基于浏览器原生 `cookies` API（油猴脚本无法操作 `HttpOnly` Cookie），将 Session Cookie 转换为带过期时间的持久化 Cookie，默认 **30 天**。
- **自动拦截登录与会话刷新**：通过 `cookies.onChanged` 持续监听，后续每次重新登录或网站刷新会话 Cookie 时，自动拦截变更并写入新的持久化过期时间。
- **灵活的站点规则**：支持主域名（含子域名 `*.example.com`）或精确域名匹配、单站自定义持久化天数、排除指定 Cookie 名称。
- **可选 `sessionStorage` 同步**：针对将 Token 存储在 `sessionStorage` 中的现代 SPA 网站，可在单站设置中按需开启；仅对开启的站点动态注入轻量级 `document_start` 脚本，对其他网站零注入。
- **禁用/移除自动还原**：在插件中禁用或删除某个网站时，自动将该站点由插件持久化过的 Cookie 还原为普通 Session Cookie，并清理 `sessionStorage` 快照。
- **安全与隐私边界**：
  - 正常退出登录时完全放行，绝不复活已删除的 Cookie。
  - 默认跳过无痕/隐身模式窗口。
  - 仅处理白名单站点，开源代码完全可审计。
- **双语界面与配置同步**：内置 Popup 快捷面板、Options 完整设置页、已持久化 Cookie 明细查看、中英文双语及 JSON 配置导入/导出。

---

## 关于服务端会话过期的说明

StaySigned 负责持久化**浏览器端**的 Session Cookie 与 `sessionStorage`，避免关闭浏览器导致登录态丢失。如果目标网站的**服务端**本身设置了较短的绝对会话超时时间（例如服务端 30 分钟强制销毁 Session），仅在浏览器端保留 Cookie 无法绕过服务端失效。

---

## 从源码开发与构建

### 安装依赖与运行测试
```bash
npm install
npm test
npm run typecheck
```

### 本地构建
```bash
# Chrome / Edge / Brave (MV3) -> .output/chrome-mv3
npm run build

# Firefox (MV3) -> .output/firefox-mv3
npm run build:firefox
```

### 版本号自动递增与自动发布 Release
```bash
# 一键自动递增补丁版本号（如 1.0.1 -> 1.0.2）、运行测试并构建双端 ZIP：
npm run release

# 提交并推送版本标签，GitHub Actions 将自动构建并发布到 Releases：
git add package.json package-lock.json
git commit -m "chore: release v1.0.2"
git tag v1.0.2
git push origin main --tags
```

---

## 开源协议

[MIT](./LICENSE)
