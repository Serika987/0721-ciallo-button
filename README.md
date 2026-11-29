# 0721 Ciallo 小按钮

一个带有音效播放、共享计数和倒计时功能的互动网页。访客点击两个角色图片按钮后，会播放对应音效，并将点击次数记录到服务端，所有访客看到的是同一份计数。

## 功能

- 0721 按钮：播放 `0721only.mp3`，使用 nene 系列图片。
- Ciallo 按钮：播放 `Ciallo～(∠・ω- )⌒☆.mp3`，使用 meguru 系列图片。
- 未播放时显示数字 1 图片，播放时切换为数字 2 图片。
- 两个按钮分别独立统计，并显示下一位访客编号。
- 点击后显示对应 toast：
  - 0721：`オナニー`
  - Ciallo：`Ciallo～(∠・ω- )⌒☆`
- 实时显示所有访客的总计数和分项计数。
- 显示距离下一次 7 月 21 日 00:00 的天、时、秒倒计时。
- 适配移动端，竖屏时两个按钮并排显示。
- 使用本地字体，不依赖 Google Fonts 等外部网络资源。
- 顶栏菜单可进入广西民族师范学院附属中学宣传单页（`/fuzhong/`），两页之间可互相跳转。

### 附中宣传页（`/fuzhong/`）

- 单页宣传版面：数字看附中、办学条件、师资队伍、办学理念、荣誉与成果、名人宣传墙。
- 底部「名人宣传墙」可在页面内点击海报放大查看，并支持逐张切换：
  - 鼠标 / 触摸：左右箭头按钮、底部缩略图，或左右滑动；
  - 键盘：`←` `→` 切换、`Home` / `End` 跳到首张 / 末张、`Esc` 关闭；
  - 首尾循环，焦点锁定在查看器内，关闭后焦点回到触发的那张海报；
  - 打开时锁定页面滚动，关闭后恢复原位置。
- 竖版（手机）单独适配：海报改为单列整幅展示、查看器改为「上图 + 下方并排翻页」，横屏时按可用高度收纳；尊重系统「减少动态效果」设置。

## 快速开始

需要安装 Node.js。项目不需要额外依赖，直接在项目目录运行：

```powershell
npm start
```

然后打开：

```text
http://localhost:7210
```

也可以直接运行：

```powershell
node server.js
```

默认端口是 `7210`，可以通过环境变量修改：

```powershell
$env:PORT = 8080
npm start
```

## 项目结构

```text
.
├─ data/
│  └─ counts.json          # 持久化保存的共享计数
├─ public/
│  ├─ index.html           # 页面结构
│  ├─ styles.css           # 页面样式与响应式布局
│  ├─ app.js               # 音效、计数、toast、倒计时逻辑
│  ├─ audio/
│  │  ├─ 0721only.mp3
│  │  └─ ciallo.mp3
│  └─ images/
│     ├─ background.webp
│     ├─ icon.webp
│     ├─ nene1.webp / nene2.webp
│     └─ meguru1.webp / meguru2.webp
│  └─ fuzhong/                # 附中宣传子页（从主页顶栏菜单进入）
│     ├─ index.html
│     ├─ styles.css
│     ├─ app.js
│     └─ images/
├─ package.json
├─ server.js               # Node.js 静态文件服务器与计数 API
├─ redirect.js             # HTTP→HTTPS 301 重定向服务（用于 80 端口）
└─ README.md
```

## 计数接口

服务端使用本地 JSON 文件保存计数，不需要数据库。

```text
GET  /api/counts
POST /api/click/only
POST /api/click/ciallo
```

返回示例：

```json
{
  "only": 100,
  "ciallo": 99,
  "total": 199
}
```

计数会写入 [data/counts.json](data/counts.json)。如需清零，可停止服务后将三个数改为 `0`，再重新启动服务：

```json
{
  "only": 0,
  "ciallo": 0,
  "total": 0
}
```

## 修改素材

- 修改音效：替换 `public/audio/` 中对应的 MP3 文件，并同步检查 `public/app.js` 中的路径。
- 修改按钮默认图和按下图：替换 `public/images/nene1.webp`、`nene2.webp`、`meguru1.webp`、`meguru2.webp`。
- 修改页面背景：替换 `public/images/background.webp`。
- 修改浏览器标签页和左上角图标：替换 `public/images/icon.webp`。
- 修改标题：编辑 `public/index.html` 中的 `<title>` 和页面 `<h1>`。

## 部署提示

这是一个轻量的 Node.js 服务，部署时需要让服务器持续运行 `node server.js`，并将外部访问转发到对应端口。共享计数保存在服务器本地，因此部署平台必须提供可持久化的文件存储；如果平台会重置实例文件，计数也会被重置。

### HTTP→HTTPS 重定向

部分浏览器（或用户直接输入域名）会先以 `http://` 访问 80 端口。为让所有 HTTP 请求自动跳转到 HTTPS，额外运行 `redirect.js`（默认监听 7080 端口，可通过 `REDIRECT_PORT` 环境变量修改）：

```powershell
node redirect.js
```

它会对每个请求返回 `301` 并指向 `https://` 对应域名。内网穿透（如 mefrp）需将公网 80 端口映射到该服务的监听端口（7080），HTTPS（443）则映射到主服务 `server.js` 的端口（7210）。

当前计数接口没有用户身份限制，任何能访问页面的人都可以提交点击。若公开部署，建议根据实际需要增加限流、来源校验或数据库存储。

## 开发检查

修改 JavaScript 后可以运行：

```powershell
node --check server.js
node --check public/app.js
```
