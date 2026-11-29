# Ronghuiguan Salon Management Demo · 容汇馆内网管理系统

A local prototype for a small salon that keeps customer records, tracks appointments and treatments, and summarizes payments by month. The demo uses fictional records. In the sample visit, Xiaolin provides a treatment valued at CNY 120 and Xiaohe pays CNY 80 through WeChat Pay. The monthly report shows both amounts so a reviewer can trace each figure back to its source.

## Run the demo

1. Install **Node.js 24.x** and download the repository using **Code → Download ZIP**. Extract the ZIP and open the folder containing `server.mjs`.
2. From that folder, run `node server.mjs`. On Windows you can also double-click `start-demo.cmd`. Keep the terminal open and visit [the demo on your computer](http://127.0.0.1:8878/).
3. The interface is in Chinese. On the first screen, enter a display name, a username such as `demo_admin`, and a password of at least 12 characters containing a letter and a digit. Click **创建账号并进入工作台** to create your local administrator account and load the fictional sample.
4. Open **业务登记** (Business records) to see the treatment and payment. Open **月度报表** (Monthly report) and select the month in which you first created the account. You should see one service, one customer, CNY 120 in services and CNY 80 in payments.

The frontend uses HTML, CSS and JavaScript. A Node.js server stores records in SQLite on the reviewer's computer. Run `node --run test` to check the application using temporary test data.

## 中文说明

用一个虚构门店展示顾客建档、人员与项目管理、到店服务、收款、预约和月报。小林为小禾做一次体验护理，服务消耗 120 元，小禾当天微信付款 80 元。打开月报可以看到，这两笔记录分别进入服务统计和收款统计。

## 第一次运行

1. 安装 **Node.js 24.x**。Windows 可选安装包，macOS 可选 pkg。在新打开的终端输入 `node -v`，结果应以 `v24.` 开头。[Node.js 官方下载](https://nodejs.org/en/download/)
2. 在 GitHub 仓库点 **Code → Download ZIP**，完整解压到自己有写入权限的文件夹。打开含本 README 和 `server.mjs` 的那一层。
3. Windows 可双击 **start-demo.cmd**。也可以在该文件夹打开终端，运行下面的命令。演示服务使用 Node 自带的 SQLite，启动过程无需安装 npm 软件包。

   ```sh
   node server.mjs
   ```

4. 保持终端打开，用同一台电脑的浏览器访问 [本机演示系统](http://127.0.0.1:8878/)。首次会看到「创建首位管理员」。可填显示姓名 `演示管理员`、登录账号 `demo_admin`，自行设置至少 12 个字符且含英文字母和数字的密码。
5. 点「创建账号并进入工作台」。系统在同一笔数据库事务中创建账号和虚构样例。以后在同一个解压目录启动，可以用自己创建的账号继续使用。

## 用三分钟核对一次业务

| 在左侧打开 | 要看什么 | 首次创建账号后的预期结果 |
| --- | --- | --- |
| 顾客档案、人员与项目 | 顾客、护理员工、服务项目 | 练习顾客小禾、练习员工小林、体验护理（参考价 120 元，45 分钟） |
| 业务登记 → 服务登记 | 小林为小禾提供了什么服务 | 体验护理 1 次，消耗 120 元 |
| 业务登记 → 收支登记 | 小禾实际付了多少钱 | 微信收款 1 笔，80 元 |
| 月度报表 | 选择首次创建账号的月份 | 收款 80 元，服务消耗 120 元，服务顾客 1 人，项目登记 1 笔，资金净额 80 元 |

想试一遍录入流程，可以在「顾客档案」另建一位虚构顾客，分别用「新增服务」和「新增收支」登记，然后观察月报。样例使用首次建号当天的上海日期；跨月重访时可切回原月份。

## 启动、停止与数据

- 在启动服务的终端按 **Ctrl+C** 停止。数据库和本地备份保存在当前项目的 `.demo-data/`，已设为 Git 忽略项。要从空白重新体验，可将原始 ZIP 解压到另一个空文件夹。
- 默认监听本机地址。若端口 8878 被占用，在 Windows PowerShell 执行 `$env:PORT = '8879'` 后再运行 `node server.mjs`；在 macOS 或 Linux 终端可运行 `PORT=8879 node server.mjs`，然后使用终端显示的地址。
- 此版本供本机评审。会员余额扣减、套餐结转和员工提成仍需门店确认规则。收款与服务记录分别保存；「每日收款与服务汇总」按发生收款或服务的日期列行，月度卡片另计支出和退款。

## 看代码或运行测试

| 文件 | 从哪里开始读 |
| --- | --- |
| `public/index.html`、`public/app.js`、`public/app.css` | 页面入口、表单与请求、样式。搜索 `customerForm` 看顾客表单，搜索 `visitForm` 看登记到店服务 |
| `server.mjs` | 本机 HTTP 服务、接口权限、SQLite 表与统计。搜索 `createRecord` 看写入，搜索 `function report(` 看月报 |
| `tools/seed-demo.mjs` | 小禾、小林、护理和微信收款的虚构样例 |
| `tools/restore.mjs`、`tests/` | 备份恢复工具，以及业务权限、数据一致性和首次启动测试 |
| `tools/import_legacy.py`、`tools/make_demo_history.py` | 可选的历史文件导入和虚构 Excel 生成器 |

在项目根目录运行 **`node --run test`**。测试使用临时数据，并覆盖首次创建管理员、样例月报以及重新启动后样例不会重复等场景。

「历史资料」初始为空。如果想看旧表怎样逐行核对，可按[虚构历史表演示步骤](docs/HISTORY.md)生成并导入一张教学样表。该练习单独安装 Python 依赖。
