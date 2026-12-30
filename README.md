# 京东 CK 自动上传呆呆面板（Shadowrocket / 小火箭）

把京东 App、微信小程序「京东快递小哥」、Safari 网页版京东的登录态自动采集并上传到呆呆面板。脚本文件只含代码，不含任何密钥；面板参数通过模块的「编辑参数」填写。

## 文件

| 文件 | 说明 |
|---|---|
| `jd_cookie_upload.js` | 主脚本，由模块的 `script-path` 远程加载 |
| `jd_cookie_upload.sgmodule` | 已脱敏的小火箭模块，导入后在「编辑参数」里填三项即可 |

## 安装步骤

1. **导入模块**：小火箭 → 配置 → 模块 → 右上角 `+`，填模块链接：
   `https://raw.githubusercontent.com/xio-mao/jd-cookie-upload/main/jd_cookie_upload.sgmodule`
   （或手机浏览器打开 `shadowrocket://install?module=https%3A%2F%2Fraw.githubusercontent.com%2Fxio-mao%2Fjd-cookie-upload%2Fmain%2Fjd_cookie_upload.sgmodule` 一键导入）
2. **填面板参数**：配置 → 模块 → 点开「京东 CK 上传呆呆面板」→ **编辑参数**，三个输入框分别填（不用改脚本行）：
   - **面板地址** → 面板根地址，如 `http://192.168.1.10:5700`（不要带 `/api`、不要带结尾斜杠）
   - **AppKey** → 面板「Open API」应用的 App Key
   - **AppSecret** → 面板「Open API」应用的 App Secret
   保存并确认模块开关是打开的。（极少数旧版小火箭如果「编辑参数」里的值没生效：日志会提示“未配置面板参数”，把模块内容复制到「新建模块」手动改 `argument=` 里的 `{{{面板地址}}}` 三处即可。）
3. **打开 HTTPS 解密**：配置 → 点当前使用的配置文件右侧 `ⓘ` → HTTPS 解密 → 生成新 CA 证书 → 安装描述文件 → iOS 设置 → 通用 → 关于本机 → 证书信任设置 里打开信任 → 回来把 HTTPS 解密开关打开。
4. **开始抓取**：小火箭开着，手机和面板在同一局域网。按下面表格打开对应页面。
5. **确认**：小火箭 数据 → 日志 搜 `[JDOOK]`；面板环境变量里会出现 `JD_COOKIE`、`JD_WSCK`、`WEBJD_COOKIE`。

## 抓取位置与参数表

脚本匹配的域名：`jd.com` / `*.jd.com` / `360buy.com` / `360buyimg.com` / `3.cn` / `jdl.com` 及其子域；会读取 URL 参数、表单/JSON 请求体、请求头和 Cookie。

| 抓什么（面板变量） | 字段来源 | 需要打开的位置 | 什么时候要再抓 |
|---|---|---|---|
| **JD_COOKIE**：`pt_key`、`pt_pin`、`user_agent`、`uuid`（32–40 位十六进制）、`eid_token`、`d_brand`、`d_model`、`osVersion`、`build`、`clientVersion`、`screen`、`openudid`、`partner`、`wg_token`、`area`、`longitude`、`latitude` | 京东 App 的请求（UA 以 `jdapp;` 开头、Cookie 含 `pt_key`/`pt_pin`）：参数/body 的 `uuid`、`d_brand`、`d_model`、`osVersion`、`build`、`clientVersion`、`eid`；请求头 `User-Agent`、`x-api-eid-token`、`wg-sdk-token`、`Referer` 里的 `tttparams` 解析出定位；Cookie 里的 `pt_key`/`pt_pin`/`wskey` | **京东 App 首页** 刷新 / 我的；**天天刮京豆**、**摇一摇**、**京东金融**（金融赚京豆/金融领豆/金融集电量）、**京融捕鱼** 拿 `wg_token`；**守护豆田** 更新定位 | 10 个必填字段齐了才上传完整行；JDOOK 跑任务后写进 `cache/accounts/<pt_pin>.json` 并把 `JD_COOKIE` 精简回 `pt_key;pt_pin;`。CK 过期（任务报账号失效）时打开京东 App 刷一下即可 |
| **JD_WSCK**：`wskey` | 任意京东请求 Cookie 里的 `wskey=` | 京东 App 或微信里京东小程序的正常页面请求 | 抓到新值自动更新；当前面板没有消费它的续期脚本，存着备用 |
| **WEBJD_COOKIE**：整段网页 Cookie（`thor`、`pin`/`_pst`、`__jda`、`shshfpa` 等） | Cookie 含 `thor` 加 `pin` 或 `_pst` 的请求（网页版登录态） | **Safari 打开 `www.jd.com` 登录**（手机号+验证码），首页点两下 | 给「自动评价」「网页签到中心」用；日志报 `thor 失效了` 时重新登录一次 |
| **unionId**（快递小哥） | 请求头 `lanlv-key` 或 URL/body 里的 `unionId`（`o` 开头 10–40 位；不取 `shareUnionId`）；请求头 `ptkey`/`ptKey` 用于匹配账号 | **微信小程序「京东快递小哥」** → 进抽奖页点签到 / 抽奖 | 一次即可，写进账号缓存；失效时（日志报缺少 unionId）再进小程序点一次 |

说明：

- `h5st` 等每次请求都会变的签名、`sdtoken`/`shshfpa` 等追踪类字段不进 `JD_COOKIE` 缓存（网页 Cookie 是整段原样带上的）。
- JDOOK 写缓存后 `JD_COOKIE` 只剩 `pt_key=...;pt_pin=...;` 是正常现象，设备参数在 `cache/accounts/<pt_pin>.json` 里。
- 多账号：脚本按 `pt_pin` 合并，每个账号各自保留设备字段，互不覆盖。
- 改了脚本后如果小火箭没生效，是 raw 地址有约 5 分钟 CDN 缓存；等几分钟，或在模块 `script-path` 末尾加 `?v=数字` 强制换地址。
- 面板需在「Open API」给应用勾上 `envs` 权限（脚本只调用 `/api/open-api/token` 和 `/api/envs`）。
- 局域网地址（如 `http://192.168.x.x:5700`）只能在家里的同一 Wi-Fi 下上传；要出门也能用，给面板配公网 HTTPS 地址后改「面板地址」这一项。
