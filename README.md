# 极简 PC 端轻进销存系统（Simple Inventory）

一套界面极简、运行极轻量、**免扫码拼音极速录单**、支持 **PWA 桌面/手机安装**、并且可从本地电脑**零损平滑迁移到自建服务器**的进销存 Web 应用。

## 核心特性

- **零外部数据库依赖**：基于 Node.js 22+ 原生内置的 `node:sqlite`（`DatabaseSync`），开启 WAL 模式与外键约束，无需安装 MySQL / Redis / C++ 编译环境，数据全部单文件保存在 `./data/inventory.db`。
- **免扫码高效录单**：内建 `pinyin-pro` 中文全拼与首字母索引（如输入 `dbhm` 立即匹配「东北黄米」），支持 `↑/↓ → Enter → Tab → Enter` 纯键盘循环录单及右侧高频货品快捷点选。
- **防窥模式（`Alt + H`）**：顶部栏一键隐藏进价、移动加权成本、库存货值与本月毛利；出库单打印/导出 PNG 视图任何时候均绝不展示进价与成本。
- **原子事务与成本核算**：所有出入库/盘点/移库均在 SQLite 事务中原子写入流水并更新结余；入库自动计算移动加权成本，出库锁定历史成本快照，保障历史毛利不被未来进价波动篡改。
- **挂账与分批核销**：支持全额结清、部分收付、挂账未结与多次回款/付款核销（`UNPAID → PARTIAL → PAID`）。
- **出库单打印与微信对账图**：支持 **A4 标准单据** 与 **80mm 窄幅小票** 一键切换、直接打印/存 PDF 或导出高清 PNG 图片。
- **平滑数据迁移**：通过 SQLite `VACUUM INTO` 导出完整一致的 `.db` 快照，并在新服务器网页端一键上传恢复（自动校验完整性并备份旧库）。

---

## 一、本地一键启动（Windows / Mac / Linux）

### 环境要求
- **Node.js 22.14+ LTS** 或 **Node.js 24 LTS**（自带 `node:sqlite`）。

### 方式 1：使用一键脚本
- **Windows**：双击运行 `scripts\start.bat`
- **macOS / Linux**：
  ```bash
  chmod +x scripts/start.sh
  ./scripts/start.sh
  ```

### 方式 2：命令行手动运行
```bash
# 1. 安装依赖
npm install

# 2. （可选）写入批发干货演示数据（冷启动默认保持干净空库）
npm run seed

# 3. 构建并启动单端口服务（默认 http://localhost:3000）
npm run build
npm start

# 开发模式（热更新）
npm run dev

# 运行核心业务自动化测试
npm test
```

可通过环境变量自定义端口与数据目录：
```bash
PORT=8080 DATA_DIR=/var/lib/simple-inventory npm start
```

---

## 二、安装为桌面 / 手机 PWA 应用

1. **PC 端（Chrome / Edge）**：
   - 打开 `http://localhost:3000`（或已配置 HTTPS 的自建服务器域名）。
   - 点击应用顶部栏的「**安装应用**」按钮（或浏览器地址栏右侧安装图标），即可变成无浏览器标签栏的独立桌面窗口。
2. **手机端**：
   - **Android Chrome**：打开页面后点击「安装应用」或浏览器菜单「添加到主屏幕」。
   - **iOS Safari**：点击底部「分享」按钮 → 「添加到主屏幕」。
3. **缓存策略说明**：静态界面资源由 Service Worker 缓存以加速启动，所有 `/api/*` 库存接口严格使用 `NetworkOnly`，杜绝过期库存脏数据。

---

## 三、Docker 部署到自建服务器

```bash
# 在项目根目录直接构建并后台启动
docker compose up -d --build

# 查看运行日志
docker compose logs -f
```

- 服务监听宿主机的 `3000` 端口（可通过 `.env` 设置 `PORT` 覆盖）。
- 数据库自动持久化到宿主机的 `./data/inventory.db`，升级镜像不会丢失数据。
- 若需在公网使用手机端 PWA 安装功能，建议在云服务器前置 Caddy 或 Nginx 配置 HTTPS 反向代理到 `127.0.0.1:3000`。

---

## 四、本地电脑 → 自建服务器无损迁移教程

1. **在本地电脑导出快照**：
   - 进入「**设置与数据**」→「**平滑迁移中心**」→ 点击「**导出完整数据库 (.db)**」。
   - 后端会自动执行 `VACUUM INTO` 将 WAL 日志完整合并后下载 `simple-inventory-YYYY-MM-DD.db`。
2. **在服务器网页端一键恢复**：
   - 打开自建服务器的「**设置与数据**」→ 点击「**上传并恢复数据库 (.db)**」，选择刚才导出的 `.db` 文件并确认。
   - 服务端会自动执行：SQLite 文件头校验 → `PRAGMA integrity_check` → 备份旧库到 `data/backups/` → 替换并清理 `-wal/-shm` → 重开连接并执行字段兼容检查。
   - 整个过程无需停机、无需 SSH 命令行操作，10 秒内完成零损迁移。

## HuLab 自动发布

将改动推送或合并到 `main` 后，[GitHub Actions](https://github.com/GeorgeSama-1/simplestock/actions/workflows/hulab.yml) 会运行干净安装、类型检查、测试和构建。也可以在 Actions 页面选择 `main` 手动重新运行。构建会检查两个 PWA 的安装范围，并用临时数据库验证打包后的 API 可以登录、读取看板及下载 Excel 模板。

通过验证的文件发布到 `hulab-build` 分支，`REVISION` 记录对应的源码提交。该分支公开可读，由工作流维护，禁止放入数据库、密钥、运行环境文件或私人资料。开发请使用 `main` 或普通功能分支。修改 npm 依赖时一并提交更新后的 `package-lock.json`。

ECS 每两分钟只读检查一次 GitHub，只有发布包对应当前 `main` 时才会部署。服务器先保存 SQLite 快照，再用副本试运行新后端。切换版本时 API 会短暂重启。切换后的健康检查如果失败，服务器恢复旧程序和前端，保留现有数据库。数据库结构变更需要兼容上一版程序，涉及破坏性迁移时应提前暂停自动发布并单独安排迁移。

Actions 成功表示构建包已发布。要确认服务器正在使用的版本，可在 ECS 上执行以下命令。

```sh
cat /srv/hulab.space/stock/current/REVISION
systemctl list-timers simplestock-deploy.timer
journalctl -u simplestock-deploy.service -n 20 --no-pager
```

本地复现构建使用 Node.js 22.23.5 和 npm。

```sh
npm ci
npm run lint
npm test
bash scripts/build-hulab.sh
```

构建结果位于 `dist/hulab/`。`domain/` 用于独立域名，`path/` 用于旧版 `/stock/`，两个入口共用 `app.mjs` 对应的服务和数据库。
