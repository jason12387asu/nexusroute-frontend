# 车叔叔 API 部署与回滚

基线为 nexusroute-frontend 的 4204754。保留旧 HTML 与目录，构建脚本在 dist/ 为旧网址生成新版入口。不要把整个工程目录当作新站发布。公共配置只能包含可公开信息。

## 静态预览

Node.js 22 以上，无 npm 依赖。运行 `node check.mjs && node build.mjs`。将 dist/ 内容发布至域名根目录，保留子目录。默认 preview 模式不会向网关发送请求，充值、注册、登录和真实调用关闭。换算参考值在 config.js 和 build.mjs 中为 7.3，修改时同步校对。参考数据位于 catalog.js，包含厂商链接和适用条件。

Render 静态站 che 可直接使用仅包含 dist 内容的 release/che 分支，构建命令留空、发布目录用点号。若改用源码分支 upgrade/cheshushu，使用构建命令 `node check.mjs && node build.mjs`，发布目录 `dist`，根目录留空。如需回退，优先在部署历史选之前的成功构建回滚。恢复原配置时将发布目录改为点号、构建命令清空、分支恢复 main，再部署 4204754。不要重启旧网关来回滚静态站。

## 在独立服务器运行

需要 Docker Compose v2、两个已指向服务器的域名、可用的 80/443 端口。Caddy 负责 HTTPS。为保持兼容，新网关使用原版 calciumion/new-api:v1.0.0-rc.52，投产前先评估稳定版本。保留上游标识和许可，源码见 https://github.com/QuantumNous/new-api/tree/v1.0.0-rc.52 。

1. 在工程旁的 compose.yaml 同级创建 .env，逐行填写 SITE_HOST、API_HOST、SESSION_SECRET、PUBLIC_MODE。例如 SITE_HOST=www.example.com、API_HOST=api.example.com、PUBLIC_MODE=preview。域名不要写协议和尾斜线。SESSION_SECRET 使用本机生成的长随机值，妥善保管，勿提交。运行 `docker compose config --quiet`。
2. 如需迁移旧数据，先让旧站停止接收写入，从原机取得一致的 SQLite 备份及原部署所需密钥，在离线副本校验数据。首次启动前将备份恢复为 ./data/new-api.db。没有备份将是全新数据库。旧 Render 免费实例无持久盘，不要用重部署尝试导出。这个软件包不含任何用户数据或密钥。
3. `docker compose up -d gateway`。仅在服务器本机打开 http://127.0.0.1:3000 或使用 SSH 本地转发。在未对公网开放前完成管理员初始化，已恢复的数据库核对原账户。设置服务地址为实际 HTTPS API 域名。配置分组、渠道、模型、充值与回调，核对供应商成本以及结算币种。网页的 1.5 折仅是预算目标，绝不自动更改网关倍率。
4. `docker compose up -d --build web`。检查网站和 API 的 HTTPS、/bridge/status、/bridge/pricing。确认 setup 为 true，默认组确实有 OpenAI 对话渠道。核对实际输入输出价格。先通过测试渠道跑通注册、充值回调、创建密钥、调用、扣费和日志，再将 PUBLIC_MODE 改为 live 并重新构建 web。只更新前端可用 `docker compose up -d --no-deps --build web`。
5. 实际账户、钱包、密钥和账单由独立网关的原生页面管理，前端不接触密码或密钥。价格同步仅覆盖默认组兼容接口的基础文本规则，复杂计费需查看网关。线上指标、余额与充值成交数据不在静态页面伪造。

## 备份

单机 SQLite 适合起步。停写后 `docker compose stop gateway`，将整个 data/ 和 .env 分开加密备份到站外，完成后 `docker compose start gateway`。恢复时在隔离目录解包，使用相同镜像、配置及数据库启动，核对用户数、余额、订单、日志和渠道后切流。保留原站只读副本，避免两端并发记账。升级网关前先做恢复演练。

