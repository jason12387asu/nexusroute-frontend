# 车叔叔 API 商业版交接

本仓库基于原版 4204754 与预览版 68cecaf。六个旧页面路径保留，build.mjs 在 dist 生成新版入口。不要公开整个仓库。原 Render 静态服务 che 使用 release/che，发布目录为点号。生产代码在 feature/commercial，必须运行 Node 服务，不要把源码分支直接发布到静态站。回退预览可在 Render 的 Deploys 选此前的成功构建，1.5 折预览提交 95dd1be。

## 运行环境

Node.js 26、npm、单实例 SQLite，Docker Compose v2 + Caddy 用于正式部署。先使用干净目录。开发运行 npm ci、npm run build，在本机设置 ORIGIN=http://127.0.0.1:4174，再运行 npm start。仅本机开发可选 ALLOW_PASSWORD_SIGNUP=yes，允许未验证邮箱注册。不要带到生产。需要静态展示时单独以 PREVIEW=yes 构建。

生产环境在 compose.yaml 同级创建私有 .env，填入以下名称，不要在浏览器或代码仓库存放值。配置前先检查 npm audit 与镜像版本。建议用云厂商密钥管理服务单独保管密钥。

- SITE_HOST 填网站域名，不带协议。ORIGIN 填同一域名的 HTTPS 源，不加尾斜线。DB_FILE、BACKUP_DIR、HOST、PORT、TRUST_PROXY 由 Compose 提供。
- BACKUP_KEY 必填。使用独立的 32 字节安全随机数，以 64 位十六进制保存，离线另存。可在目标服务器上运行 `node -p "require('crypto').randomBytes(32).toString('hex')"` 生成，勿发到对话。
- SMTP_URL 使用邮件提供商的加密 SMTP 连接，MAIL_FROM 是已验证发件人。ADMIN_EMAIL 与 ADMIN_PASSWORD 首次初始化管理员使用，密码至少 16 位。初始化后移除 ADMIN_PASSWORD 并重新创建应用容器，保留 ADMIN_EMAIL。生产管理员需同时验证密码和邮箱验证码，普通用户支持密码或验证码。管理员无法通过普通邮箱重置。首次对外开放前确认管理员已正确创建。
- UPSTREAMS 可不设置，默认没有渠道。格式见下方。每个渠道的 base 是已签约的 HTTPS 兼容接口地址，以 /v1 结尾。可接原 new-api-ethan，须先由站主完成其初始化、持久化和渠道授权，或替换成其他供应商。当前没有读取或迁移旧站用户数据。网关密钥仅由服务端使用。
- PRICE_FEED_URL 可选。只接受运营方控制并核实来源的 HTTPS 价格源，不能直接填厂商 HTML。无适配器时以人工维护为准。
- STRIPE_SECRET、STRIPE_WEBHOOK 配套设置，缺省不收款。生产只接受正式 Secret Key，联调用独立环境及测试密钥。Stripe 事件地址 /api/stripe，订阅 checkout.session.completed、checkout.session.async_payment_succeeded、checkout.session.expired。充值采用美元，范围 1 至 1000。到账按验签事件匹配当前订单、币种、金额、Checkout Session ID，网页跳转不作为付款证明。
- 自动采购默认关闭。只有供应商确认协议、账期与采购授权后才配置 PROCURE_ENABLED=yes、PROCURE_VENDOR、PROCURE_URL、PROCURE_TOKEN、PROCURE_BP、PROCURE_MAX_CENTS、PROCURE_DAILY_CENTS。见下文。

```json
{"vendor":{"base":"https://api.example.com/v1","key":"REPLACE_ON_SERVER"}}
```

## 上线顺序

1. 先绑定域名，开启云防火墙，公网仅开放 80/443，管理通道限定来源。不要发布应用 4174、数据库或内部网关端口。SQLite 使用本机数据卷，禁止多个进程共享账本。以非 root 应用容器、只读根文件系统及独立数据卷运行。
2. 保管 .env，限定读取权限，执行 docker compose config --quiet 和 docker compose up -d --build。Caddy 负责证书，应用信任该反向代理写入的客户端地址。若前面另加 CDN，需按实际入口配置可信来源。确认 /health 返回成功，验证证书及邮件。
3. 使用管理员邮箱登录，控制台进入管理后台。添加报价时在 buy 中填写采购价，official 为官网价，单位为美元 / 百万 Token，source 必须是官网 HTTPS 链接。确认待审价格后，在模型路由指定 channel、upstream、enabled。没有供货价、未启用渠道或出现倒挂时不会开放对应模型。公开页面只列目标价或生效价，不展示采购成本。
4. 使用供应商允许的测试渠道进行真实调用和账单对账，核对缓存在内的 usage。测试支付回调、退款、限额和邮件。确认采购接口沙箱通过后再选择是否启用。未完成验收前不要开放收款。检查审计告警及备份，保留可回退版本。

## 价格与资金

默认 1280 基点，即官网价乘 12.8%。管理后台调整 bp 会为相关模型建立待审版本，逐条审核后生效。修改工程默认值不会直接重写已有数据库的交易快照。官价资料和地区时段口径在 catalog.js。展示人民币按 7.3 固定参考换算，实际账本用美元。数据源契约为数组：

```json
[{"id":"已支持的模型 ID","source":"https://example.com/pricing","official":{"input":1,"output":2,"cached":0.1},"buy":{"input":0.1,"output":0.2,"cached":0.01}}]
```

以上数字仅演示协议。单位为美元 / 百万文本 Token。可选 image、audio、video 是每张、每分钟、每秒的参考报价，不表示已支持这些媒体的实际转发计费。同步默认六小时检查，管理后台可手动刷新。新增字段、价格变动超过 20%、来源变化、亏损和手动调整需要审核。失败保留上次生效价。客户端每 60 秒检查一次，不整页重载。

余额与价格以整数微美元入库。按输入、缓存和输出分开计算，合计后每次请求向上取整到 0.000001 美元。预留按输入字节及输出上限保守计算，余额不足预留时会拒绝请求。优先使用套餐额度，多余的预留退还。上游明确拒绝则退回，超时、中断、无有效 usage 或异常结算保留预留并标为 review，暂停该用户新请求。管理员凭真实对账结果提交 usage 或确认 failed，禁止按猜测扣费。退款申请需线下核验并在 Stripe 办理，系统仅核对全额退款，原余额不足需人工处理，部分退款与争议尚未自动化。

## 采购契约

收到有效到账事件后按充值美分乘 PROCURE_BP / 10000 向下取整。超出单笔或滚动 24 小时限制则阻止并记审计。每笔付款最多排队一次。后台向预设 HTTPS 地址 POST，使用 Bearer 与 Idempotency-Key，仅传 reference、currency=USD、amount_cents。供应商必须原样回传这三项并提供 status=fulfilled 和非空 receipt。网络异常、字段不符、进程中断均转人工核对，不自动重复购买。该通用协议必须与真实供应商另行对接，非所有厂商支持。月结供应商可保持关闭。采购与退款之间没有自动冲销。

## 备份、恢复与回退

每天由应用向 /backups 生成加密 SQLite 快照。运行 `docker compose exec app node backup.js save` 立即备份。用 `docker compose cp app:/backups/. ./backups` 导出，将加密归档异地保存，密钥分开保管，定期清理已转存归档。卷内备份不能替代异地备份。

在隔离目录、相同版本下设置同一 BACKUP_KEY，运行 `node backup.js restore 快照.enc 新库.sqlite`。恢复仅写新文件，完整性校验后清除登录会话、验证码，并将未完成采购标记待核对。API 密钥哈希保留，核对快照后的撤销记录。核对余额、订单、支付和请求日志后再停写切换 DB_FILE。严禁两库同时记账。代码回滚前保存新快照，在隔离环境验证旧版本可读，不能以旧快照覆盖新交易。
