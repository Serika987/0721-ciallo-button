# 0721 Ciallo 小按钮 — 部署与恢复手册

> 最后更新：2026-12-17
> 适用主机：`192.168.10.222`（斐讯 N1 / Amlogic S905d / Armbian 26.11 bookworm / aarch64）
> 公网入口：https://0721.gorsu.ch （mefrp 隧道）
> 网络接入：**仅无线** `wlan0`，静态 `192.168.10.222/24`（2026-12-17 起，见「九、网络接入」）

这份文档的用途：**机器坏了、系统重装了、或者你一年后忘了怎么搭的**，照着它能把站点原样恢复。

---

## 一、整体架构

```
访客
  │
  ├─ https://0721.gorsu.ch:443 ──┐
  └─ http://0721.gorsu.ch:80  ───┤
                                 │
                     mefrp 节点 (43.250.173.238:2333)
                                 │  隧道 Armbian2 (https) / Armbian2-http (http)
                                 ▼
                        mefrpc 客户端（本机，systemd）
                                 │
                    ┌────────────┴────────────┐
                    ▼                         ▼
            :7210 ciallo-web          :7080 ciallo-redirect
            (Node 静态站 + 计数 API)   (HTTP→HTTPS 301，但放行 ACME)
```

**关键点**：TLS 由 mefrp 节点**用我们本地上传的证书**终止，不是本地 Node 处理 HTTPS。
`mefrpc` 通过 `https2http` 插件把 HTTPS 解密后的明文转发到本机 `127.0.0.1:7210`。

---

## 二、组成部件

| 部件 | 路径 | 说明 |
|---|---|---|
| 站点代码 | `/opt/ciallo-site/` | 来自 git 仓库 `Serika987/0721-ciallo-button` |
| 运行数据 | `/opt/ciallo-site/data/*.json` | **唯一不可重建的东西** |
| mefrp 客户端 | `/opt/mefrpc/mefrpc` | 官方 Linux arm64 版，非官方 frp |
| mefrp 配置 | `/etc/mefrp/mefrpc.toml` | 含 token，权限 600 |
| 证书 | `/etc/letsencrypt/live/0721.gorsu.ch/` | Let's Encrypt，自动续期 |
| 备份 | `/var/backups/ciallo/` | 小时快照 + 每日快照 |
| 异地备份 | `https://gitee.com/Serika987/ciallo-site-backup` | **私有仓库**，每日推送 |

### systemd 单元

| 单元 | 作用 | 端口 |
|---|---|---|
| `ciallo-web.service` | Node 站点 | 7210 |
| `ciallo-redirect.service` | HTTP→HTTPS 跳转 + ACME 放行 | 7080 |
| `mefrpc.service` | mefrp 隧道客户端 | 出站 2333 |
| `ciallo-backup.timer` | 每小时本地快照 | — |
| `ciallo-backup-push.timer` | 每日异地推送到 Gitee | — |
| `certbot.timer` | 证书自动续期检查 | — |

### 运行用户

系统用户 `ciallo`（uid 999，`/usr/sbin/nologin`）：
- 代码目录 `root:root` 只读
- `data/` 目录 `ciallo:ciallo` 可写（服务用 `ProtectSystem=strict` + `ReadWritePaths` 限制）

---

## 三、从零恢复（最坏情况）

### 步骤 0：准备基础环境

```bash
# 装 Node 和 certbot
apt-get update
apt-get install -y nodejs certbot

# 建运行用户
useradd --system --no-create-home --shell /usr/sbin/nologin ciallo
```

### 步骤 1：还原代码

```bash
mkdir -p /opt/ciallo-site
cd /tmp
git clone https://github.com/Serika987/0721-ciallo-button.git
cp -a 0721-ciallo-button/. /opt/ciallo-site/
rm -rf /opt/ciallo-site/.git /opt/ciallo-site/node_modules \
       /opt/ciallo-site/data /opt/ciallo-site/.wrangler

chown -R root:root /opt/ciallo-site
```

### 步骤 2：还原数据（从备份，**不要用仓库里的 data**）

**优先顺序：本地快照 → Gitee 异地备份**

```bash
# 优先级 1：本地小时快照（最新）
LATEST=$(find /var/backups/ciallo/hourly -name '*.tar.gz' | sort | tail -1)
tar -xzf "$LATEST" -C /
```

如果连本地快照也没了（**整机报废 / 换盘重装**），从 Gitee 拉：

```bash
# 需要 Gitee 私人令牌（见下方「凭据」）
GIT_TERMINAL_PROMPT=0 git clone \
  https://gitee.com/Serika987/ciallo-site-backup.git /tmp/gitee-restore

# 取最新一天的快照
LATEST=$(ls -d /tmp/gitee-restore/snapshots/*/ | sort | tail -1)

mkdir -p /opt/ciallo-site/data /etc/mefrp \
         /etc/systemd/system /etc/letsencrypt/renewal-hooks/deploy

cp "$LATEST"/counts.json "$LATEST"/visits.json /opt/ciallo-site/data/
cp "$LATEST"/counts.bak-before-reset.json /opt/ciallo-site/data/ 2>/dev/null || true
cp "$LATEST"/config/mefrpc.toml /etc/mefrp/
cp "$LATEST"/config/systemd/*.service /etc/systemd/system/
cp "$LATEST"/config/systemd/*.timer   /etc/systemd/system/
cp "$LATEST"/config/certbot-deploy-hook.sh \
   /etc/letsencrypt/renewal-hooks/deploy/restart-mefrpc.sh
cp "$LATEST"/config/ciallo-backup.sh      /usr/local/bin/
cp "$LATEST"/config/ciallo-backup-push.sh /usr/local/bin/

chmod 600 /etc/mefrp/mefrpc.toml
chmod 700 /usr/local/bin/ciallo-backup-push.sh
chmod 755 /usr/local/bin/ciallo-backup.sh \
          /etc/letsencrypt/renewal-hooks/deploy/restart-mefrpc.sh

# 恢复推送凭据（见下方「凭据」）
mkdir -p /opt/ciallo-backup-repo
```

> **重要**：新机器上重建推送功能时，`ciallo-backup-push.service`
> 必须带 `Environment=HOME=/root`，否则 git 读不到凭据文件（见坑 7）。

### 凭据（Gitee 私人令牌）

`.222` 上的凭据在 `/root/.git-credentials`（权限 600）：

```
https://Serika987:<私人令牌>@gitee.com
```

- 令牌在 Gitee：**设置 → 安全设置 → 私人令牌** 重新生成
- 权限只需 `projects`
- 恢复后确认：`git config --global credential.helper` 应为 `store`

### 步骤 3：还原配置

```bash
# 同上一步的 tar 已还原：
#   /etc/mefrp/mefrpc.toml
#   /etc/systemd/system/ciallo-web.service
#   /etc/systemd/system/ciallo-redirect.service
#   /etc/systemd/system/mefrpc.service
#   /etc/letsencrypt/renewal-hooks/deploy/restart-mefrpc.sh

chmod 600 /etc/mefrp/mefrpc.toml
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/restart-mefrpc.sh
```

### 步骤 4：装 mefrp 客户端

**这个二进制不在仓库里**（17MB，也不该进 git）。需要从 mefrp 面板下载：

> https://www.mefrp.com/dashboard/downloads → 选 **Linux / arm64**

```bash
mkdir -p /opt/mefrpc
install -m 0755 /path/to/mefrpc /opt/mefrpc/mefrpc
/opt/mefrpc/mefrpc --version      # 应输出 MEFrp_0.67.1_...
```

### 步骤 5：重建证书

```bash
mkdir -p /opt/ciallo-site/public/.well-known/acme-challenge

certbot certonly \
  --webroot \
  -w /opt/ciallo-site/public \
  -d 0721.gorsu.ch \
  --agree-tos \
  --register-unsafely-without-email \
  --non-interactive \
  --preferred-challenges http
```

⚠️ **这一步能成功的前提见第六节「踩过的坑」** —— 如果 `redirect.js` 或 `mefrpc.toml` 改错了，验证必然失败。

### 步骤 6：启动全部服务

```bash
systemctl daemon-reload
systemctl enable --now ciallo-web ciallo-redirect mefrpc
systemctl enable --now ciallo-backup.timer certbot.timer
```

### 步骤 7：验证

```bash
# 本地
curl -s http://127.0.0.1:7210/api/counts
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7210/

# 公网（严格证书校验，不加 -k）
curl -s -o /dev/null -w '%{http_code}\n' https://0721.gorsu.ch/
curl -s https://0721.gorsu.ch/api/counts

# 服务状态
systemctl --failed
```

期望：本地和公网都 200，`/api/counts` 返回当前计数而非 0。

---

## 四、日常维护

### 查看备份

```bash
ls -la /var/backups/ciallo/hourly/    # 最近 7 天每小时
ls -la /var/backups/ciallo/daily/     # 最近 365 天每天一份
cat /var/backups/ciallo/backup.log    # 执行历史
du -sh /var/backups/ciallo            # 总占用
```

### 手动立即备份

```bash
/usr/local/bin/ciallo-backup.sh
```

### 检查 timer 是否正常

```bash
systemctl list-timers 'ciallo*' 'certbot*' --no-pager
```

### 异地备份（Gitee）

```bash
# 手动触发推送
systemctl start ciallo-backup-push.service
systemctl show -p Result --value ciallo-backup-push.service   # 应为 success

# 推送历史
tail -20 /var/log/ciallo-backup-push.log

# 本地仓库状态
git -C /opt/ciallo-backup-repo log --oneline -5
git -C /opt/ciallo-backup-repo status
```

备份仓库结构（每天一个快照目录，保留 90 天）：

```
ciallo-site-backup/
├── meta/latest.txt              # 每次推送的状态摘要
└── snapshots/
    ├── 20261129/
    │   ├── counts.json
    │   ├── visits.json
    │   ├── counts.bak-before-reset.json
    │   └── config/
    │       ├── mefrpc.toml
    │       ├── ciallo-backup.sh
    │       ├── ciallo-backup-push.sh
    │       ├── certbot-deploy-hook.sh
    │       └── systemd/*.service, *.timer
    └── 20261130/ ...
```

### 证书

```bash
certbot certificates                  # 看有效期
certbot renew --dry-run               # 演练续期（安全，不消耗配额）
```

**续期后必须重启 mefrpc**，否则它仍用旧证书。已配 deploy hook 自动完成，见下节。

---

## 五、踩过的坑（重要，别重复踩）

### 坑 1：ACME 验证被自己的 301 跳转挡住

**现象**：`certbot` 报验证失败；`http://域名/.well-known/acme-challenge/xxx` 返回 301 而不是文件内容。

**原因**：`redirect.js` 无差别 301 所有请求，LE 跟随跳转到 HTTPS 后撞上**自签证书**，验证失败。

**修复**：`redirect.js` 必须对 `/.well-known/acme-challenge/` 直接返回文件内容，不跳转。
仓库里的版本已修复，恢复时**不要用旧版 redirect.js**。

### 坑 2：mefrp 节点侧的强制跳转

**现象**：本地 `redirect.js` 改好了，公网 ACME 路径**仍然** 301。

**原因**：`mefrpc.toml` 里 `[proxies.metadatas]` 的 `mefrpRedirectHTTPS = "true"` 会让
**mefrp 节点在转发前就 301**，本地怎么改都无效。

**修复**：删掉这个字段和 `[proxies.metadatas]` 段。当前配置已无此项。

> 另注：这个字段的值必须是**字符串** `"true"`，写成布尔 `true` 会报
> `cannot unmarshal bool into ... metadatas of type string`。

### 坑 3：mefrpc 只在启动时读证书

**现象**：证书续期成功，但浏览器仍显示旧证书/过期。

**原因**：`mefrpc` 启动时读一次 `crtPath`/`keyPath`，之后不再读。

**修复**：续期后重启 mefrpc。已配 deploy hook：
`/etc/letsencrypt/renewal-hooks/deploy/restart-mefrpc.sh`

### 坑 4：mefrp 不是官方 frp

**现象**：拿 `fatedier/frp` 的官方 `frpc` 连不上，报协议错误。

**原因**：mefrp 是**定制协议**（日志是「登录节点成功」「隧道登记成功」），与上游 frp 不兼容。

**修复**：只能用 mefrp 官方客户端。且要下对平台版本 ——
Android/Termux 版的解释器是 `/system/bin/linker`（bionic），在 Debian 上跑不了。

### 坑 5：这台机器没有 RTC 电池

**现象**：开机时间回退到 1970，`journalctl` 时间戳错乱。

**原因**：Phicomm N1 无备用电池，`fake-hwclock` 原先没有 save timer。

**修复**：已配 `fake-hwclock-save.timer`（每 10 分钟保存），实测重启回退从 14 天降到 ~19 秒。

### 坑 6：systemd `PrivateTmp`

服务跑在 `PrivateTmp=true` 下时，`/tmp` 与其他进程隔离。往 `/tmp` 放文件给服务读会失败，需放到服务可见的路径。

### 坑 7：systemd 里没有 `HOME`，git 找不到凭据

**现象**：手动跑备份推送脚本成功，但 `systemctl start ciallo-backup-push.service`
报 `fatal: could not read Username for 'https://gitee.com'`。

**原因**：systemd service 默认**不设置 `HOME`**，而 `git credential.helper store`
靠 `$HOME/.git-credentials` 找凭据。`HOME` 为空时找不到文件，git 就转去交互提示，
在非交互环境下直接失败。

**修复**：service 里显式设置：

```ini
[Service]
Environment=HOME=/root
Environment=GIT_TERMINAL_PROMPT=0
```

> 排查技巧：`env -u HOME <脚本>` 可以复现 systemd 下的失败，
> 比反复重启服务快得多。

---

## 六、已知限制

1. **域名不在自己手上**：`0721.gorsu.ch` 是第三方免费子域名，mefrp 隧道被删过一次、证书曾过期 26 天。**长期建议买自己的域名**，可彻底解决。

2. **eMMC 寿命已消耗 30–40%**（`Life Time Est = 0x03`）。这是最可能坏的部件，所以 L2 异地备份很重要。

3. **无 swap 之外的冗余**：已启用 zram（896MB），但物理内存仅 1.8GB。

4. **单点**：整站依赖这台 N1，没有多机冗余。

---

## 七、关键参数速查

```
主机           192.168.10.222  (斐讯 N1, S905d, aarch64)
系统           Armbian 26.11 bookworm / kernel 6.12.117-ophub
网络接口       wlan0 无线常驻（eth0 已在 NetworkManager 中停用）
网络参数       静态 192.168.10.222/24  网关 192.168.10.1  DNS 192.168.10.1,223.5.5.5
Node           v18.20.4
certbot        2.1.0
mefrpc         MEFrp_0.67.1_20260626_af59eefd
站点端口       7210
跳转端口       7080
备份目录       /var/backups/ciallo/
公网域名       0721.gorsu.ch
mefrp 节点     43.250.173.238:2333
隧道名         Armbian2 (https) / Armbian2-http (http)
```

---

## 八、紧急处置

### 站点打不开

```bash
# 1. 本地服务是否活着
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:7210/

# 2. 隧道是否连着
systemctl status mefrpc
journalctl -u mefrpc -n 30 --no-pager | grep -E '启动|登录|失败'

# 3. 若隧道报「隧道不存在」→ mefrp 面板上的隧道被删了，需重新创建
```

### 计数归零了

从备份还原（**先停服务**，避免还原后又被覆盖）：

```bash
systemctl stop ciallo-web
LATEST=$(find /var/backups/ciallo/hourly -name '*.tar.gz' | sort | tail -1)
tar -xzf "$LATEST" -C / --wildcards 'opt/ciallo-site/data/*'
chown -R ciallo:ciallo /opt/ciallo-site/data
systemctl start ciallo-web
curl -s http://127.0.0.1:7210/api/counts
```

### 证书过期了

```bash
certbot renew --force-renewal
systemctl restart mefrpc
```

---

## 九、网络接入（2026-12-17 起：无线常驻）

路由器（锐捷，`192.168.10.1`）不支持 DHCP 静态绑定，所以 `.222` 改为**主机端静态指定**，只走无线网卡，不再依赖路由器分配地址。

### 当前配置

| 项目 | 值 |
|---|---|
| 无线接口 | `wlan0`，连接 2.4GHz 的 SSID `CMCC-0721`（同名 5G 信号 `CMCC-0721-5G` 未配置） |
| NetworkManager 配置 | `CMCC-0721` → `/etc/NetworkManager/system-connections/CMCC-0721.nmconnection`（权限 600，内含 Wi-Fi 密码，**不写进仓库**） |
| IPv4 | 静态 `192.168.10.222/24`，网关 `192.168.10.1`，DNS `192.168.10.1`、`223.5.5.5`（`ignore-auto-dns yes`） |
| 自动连接 | 开（开机自启、掉线重连） |
| 有线 `eth0` | 配置 `Wired connection 1` 仍保留但已停用：`connection.autoconnect no`、`ipv4.method disabled`、`ipv6.method disabled`。网线插着也不会启用、不会占用 `.222` |

改前的原始无线配置（DHCP 自动获取）备份在 `/root/nm-backup-20261217/CMCC-0721.nmconnection`（仅 root 可读）。

### 快速体检

```bash
nmcli -f DEVICE,STATE,CONNECTION dev status   # 期望只有 wlan0 是 connected / CMCC-0721
nmcli -f DEVICE,STATE,CONNECTION dev status | grep eth0   # 期望 disconnected
ip -br addr show wlan0                        # 期望 192.168.10.222/24
ip route | grep default                       # 期望只有 default via 192.168.10.1 dev wlan0 proto static
getent hosts www.baidu.com                    # DNS 解析
ping -c 2 223.5.5.5
curl -s -o /dev/null -w '%{http_code}\n' https://0721.gorsu.ch/
systemctl is-active ciallo-web ciallo-redirect mefrpc
```

### 从零配置无线（重装系统后）

Wi-Fi 密码不在仓库里，需自行填写；下方 `<Wi-Fi 密码>` 只是占位符。

```bash
nmcli con add type wifi con-name "CMCC-0721" ifname wlan0 ssid "CMCC-0721" \
  wifi-sec.key-mgmt wpa-psk wifi-sec.psk '<Wi-Fi 密码>' \
  ipv4.method manual ipv4.addresses 192.168.10.222/24 \
  ipv4.gateway 192.168.10.1 ipv4.dns "192.168.10.1 223.5.5.5" ipv4.ignore-auto-dns yes \
  ipv6.method auto connection.autoconnect yes
nmcli con up "CMCC-0721"
```

然后停用有线的自动占位（**必须先让 `eth0` 不再拿 `.222`，否则有线先连上时两边地址冲突**）：

```bash
nmcli con mod "Wired connection 1" connection.autoconnect no ipv4.method disabled ipv6.method disabled
```

### 回滚为「无线 DHCP + 有线自动获取」

```bash
# 1) 还原改前的无线配置（文件内含原 Wi-Fi 密码）
cp -a /root/nm-backup-20261217/CMCC-0721.nmconnection /etc/NetworkManager/system-connections/
chmod 600 /etc/NetworkManager/system-connections/CMCC-0721.nmconnection
nmcli con reload
# 2) 有线恢复自动获取
nmcli con mod "Wired connection 1" connection.autoconnect yes ipv4.method auto ipv6.method auto
# 3) 让无线重新激活
nmcli con up "CMCC-0721"
```

### 坑 8：`nmcli dev disconnect wlan0` 之后不会自动重连

`nmcli dev disconnect wlan0` 是「手动断开」，NetworkManager 会把接口挂起、暂停自动连接，必须再 `nmcli con up "CMCC-0721"` 或重启才会回来。如果此时有线又被设为 `autoconnect no`，两条链路会同时失效，只能到机器旁重启处理。**不要拿这条命令做「断线演练」或模拟拔网线。**

同理，不要用 `nmcli con down "CMCC-0721"` 做测试；验证自动重连请用真实的「整机重启」来测。

### 临时改走有线

有线已设成不自动连接，需要手动启用；注意有线的地址由路由器 DHCP 分配（未必还是 `.222`），且切换过程中当前无线 SSH 会断开，建议在本地键盘/串口上操作：

```bash
nmcli con mod "Wired connection 1" ipv4.method auto ipv6.method auto
nmcli dev disconnect wlan0
nmcli con up "Wired connection 1"
```

要回到无线常驻：`nmcli con up "CMCC-0721"`，再把有线按「当前配置」里的命令停用。**任何时候不要让 `eth0` 和 `wlan0` 同时持有 `.222`。**
