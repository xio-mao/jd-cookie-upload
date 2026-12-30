<div align="center">

# 京东 CK 自动上传呆呆面板

**Shadowrocket（小火箭）模块 · 自动采集京东登录态并写入呆呆面板**

[![Platform](https://img.shields.io/badge/平台-Shadowrocket%20%2F%20iOS-000000?logo=apple&logoColor=white)](#)
[![Panel](https://img.shields.io/badge/面板-呆呆面板-4A90E2)](#)
[![Status](https://img.shields.io/badge/状态-已实测成功-2EA043)](#)

</div>

> 把京东 App、微信小程序「京东快递小哥」、网页版京东的登录态自动采集并上传到呆呆面板。只需在小火箭里导入一个模块，在「编辑参数」里填三项。

---

## 仓库文件

| 文件 | 作用 |
| --- | --- |
| `jd_cookie_upload.js` | 主脚本，由模块远程加载，**不含任何密钥** |
| `jd_cookie_upload.sgmodule` | 已脱敏的小火箭模块，导入后在「编辑参数」里填三项 |
| `jd_cookie_upload_qx.js` | Quantumult X 版脚本（顶部三行常量填面板参数，不含任何密钥） |
| `jd_cookie_upload_qx.conf` | Quantumult X 配置片段（rewrite_local 两行 + MITM hostname） |

---

## 安装步骤

1. **导入模块**  
   小火箭 → 配置 → 模块 → 右上角 `+` → 填入模块链接：

   ```text
   https://raw.githubusercontent.com/xio-mao/jd-cookie-upload/main/jd_cookie_upload.sgmodule
   ```

2. **填写面板参数**  
   配置 → 模块 → 点开「京东 CK 上传呆呆面板」→ **编辑参数**，三个输入框分别填写并保存：

   | 参数 | 填什么 | 示例 |
   | --- | --- | --- |
   | 面板地址 | 面板根地址，不带 `/api`、不带结尾斜杠 | `http://127.0.0.1:5700` |
   | AppKey | 面板「Open API」应用的 App Key | `123456789` |
   | AppSecret | 面板「Open API」应用的 App Secret | `123456789` |

   3. **打开 HTTPS 解密**  
   配置 → 当前使用的配置文件右侧 `ⓘ` → **HTTPS 解密** → 生成新 CA 证书 → 安装描述文件 →  
   iOS 设置 → 通用 → 关于本机 → 证书信任设置 → 打开信任 → 回来开启 HTTPS 解密开关。

4. **开始抓取**  
   保持小火箭开启，手机与面板处于同一局域网，按下表打开对应页面。

5. **确认结果**  
   小火箭 → 数据 → 日志，搜索 `[JDOOK]`；面板环境变量里会出现 `JD_COOKIE`、`JD_WSCK`、`WEBJD_COOKIE`。

---

## Quantumult X（圈 X）版本

QX 没有模块「编辑参数」机制，配置直接写在脚本顶部三行常量里：

1. 把 `jd_cookie_upload_qx.js` 的内容存成 QX 本地脚本，文件名保持 `jd_cookie_upload_qx.js`（QX 配置 → 脚本 → 添加本地脚本，或从文件导入后改名）。
2. 编辑该脚本顶部三行：
   - `PANEL_URL` → 面板根地址（如 `http://127.0.0.1:5700`，不带 `/api`、不带结尾斜杠）
   - `APP_KEY` → 面板「Open API」应用的 App Key
   - `APP_SECRET` → 面板「Open API」应用的 App Secret
3. 按 `jd_cookie_upload_qx.conf` 把两行 `[rewrite_local]` 规则贴进 QX 配置：
   - `script-request-header` 那行处理请求头（Cookie / User-Agent / eid 等都在头里，GET 请求也走这条）
   - `script-request-body` 那行处理带请求体的请求（uuid / 机型 / 版本 / unionId 等在 body 里）
4. 把 `jd_cookie_upload_qx.conf` 里 `hostname =` 后面那串域名追加到 QX 配置 `[MITM]` 的 `hostname =` 行后面（逗号分隔，不要覆盖已有域名）。
5. QX → 开启重写与 MITM，安装并信任 QX 证书，然后按下面的抓取位置表打开对应页面。

## 抓取位置与参数表

> 脚本匹配域名：`jd.com` / `*.jd.com` / `360buy.com` / `360buyimg.com` / `3.cn` / `jdl.com` 及其子域；读取 URL 参数、表单/JSON 请求体、请求头与 Cookie。

| 面板变量 | 采集字段 | 字段来源 | 需要打开的位置 | 何时再抓 |
| --- | --- | --- | --- | --- |
| **`JD_COOKIE`** | `pt_key`、`pt_pin`、`user_agent`、`uuid`（32–40 位十六进制）、`eid_token`、`d_brand`、`d_model`、`osVersion`、`build`、`clientVersion`、`screen`、`openudid`、`partner`、`wg_token`、`area`、`longitude`、`latitude` | 京东 App 请求（UA 以 `jdapp;` 开头、Cookie 含 `pt_key`/`pt_pin`）：<br>· 参数/body：`uuid`、`d_brand`、`d_model`、`osVersion`、`build`、`clientVersion`、`eid`<br>· 请求头：`User-Agent`、`x-api-eid-token`、`wg-sdk-token`<br>· `Referer` 里的 `tttparams` 解析定位<br>· Cookie：`pt_key`、`pt_pin`、`wskey` | **京东 App 首页**刷新 / 我的<br>**天天刮京豆**、**摇一摇**、**京东金融**（金融赚京豆 / 领豆 / 集电量）、**京融捕鱼** → 拿 `wg_token`<br>**守护豆田** → 更新定位 | 10 个必填字段齐了才上传完整行；JDOOK 跑任务后写入 `cache/accounts/<pt_pin>.json` 并精简回 `pt_key;pt_pin;`。CK 过期（任务报账号失效）时打开京东 App 刷一下 |
| **`JD_WSCK`** | `wskey` | 任意京东请求 Cookie 里的 `wskey=` | 京东 App 或微信里京东小程序的正常页面 | 抓到新值自动更新 |
| **`WEBJD_COOKIE`** | 整段网页 Cookie（`thor`、`pin`/`_pst`、`__jda`、`shshfpa` 等） | Cookie 含 `thor` 且含 `pin` 或 `_pst` 的请求（网页版登录态） | **Safari 打开 `www.jd.com` 登录**（手机号 + 验证码），首页点两下 | 供「自动评价」「网页签到中心」使用；日志报 `thor 失效了` 时重新登录一次 |
| **unionId**（快递小哥） | 请求头 `lanlv-key` 或 URL / body 里的 `unionId`（`o` 开头 10–40 位，不取 `shareUnionId`）；请求头 `ptkey`/`ptKey` 用于匹配账号 | 微信小程序「京东快递小哥」请求 | **微信小程序「京东快递小哥」** → 进抽奖页点签到 / 抽奖 | 一次即可写入账号缓存；失效时（日志报缺少 unionId）再进小程序点一次 |

---

## 工作流程

```mermaid
flowchart LR
    A["京东 App / 微信小程序 / Safari"] -->|"HTTPS 请求"| B["小火箭 MITM"]
    B --> C["jd_cookie_upload.js"]
    C -->|"JD_COOKIE / JD_WSCK / WEBJD_COOKIE"| D["呆呆面板 Open API"]
    D --> E["JDOOK 定时任务"]
    E -->|"写账号缓存、精简 JD_COOKIE"| D
```

---

## 注意事项

- `h5st` 等每次请求都变的签名、`sdtoken`/`shshfpa` 等追踪字段**不会**写进 `JD_COOKIE` 缓存（网页 Cookie 是整段原样带上的）。
- JDOOK 写缓存后 `JD_COOKIE` 只剩 `pt_key=...;pt_pin=...;` 属于正常现象，设备参数都在 `cache/accounts/<pt_pin>.json` 里。
- 多账号：脚本按 `pt_pin` 合并，每个账号各自保留设备字段，互不覆盖。
- 面板「Open API」应用需勾上 `envs` 权限（脚本只调用 `/api/open-api/token` 与 `/api/envs`）。
- 局域网地址（如 `http://192.168.x.x:5700`）只能在同 Wi-Fi 下上传；要出门也能用，给面板配置公网 HTTPS 地址后修改「面板地址」。
- 若日志提示「未配置面板参数」，说明「编辑参数」三项没填或格式不对（地址须以 `http://` 或 `https://` 开头）。
