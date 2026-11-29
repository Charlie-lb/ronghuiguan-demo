# 演练历史资料核对

这项可选练习使用一张现场生成的虚构 Excel。原始表格存入独立的历史库；服务和收款月报仅统计已登记的业务。

先用 Ctrl+C 停止本目录的演示服务。安装 Python 3.12，在解压后的项目根目录运行下列命令。

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-history.txt
.\.venv\Scripts\python.exe tools/make_demo_history.py --output-dir .demo-input
.\.venv\Scripts\python.exe tools/import_legacy.py --source .demo-input --output-dir .demo-data
```

**macOS 或 Linux 终端**

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-history.txt
.venv/bin/python tools/make_demo_history.py --output-dir .demo-input
.venv/bin/python tools/import_legacy.py --source .demo-input --output-dir .demo-data
```

重新运行 `node server.mjs`，以管理员身份登录，选择「历史资料」→「教学用2025年1月登记表.xlsx」→「15日」。第 2 行包含教学顾客甲、教学员工乙、90 元服务消耗和 60 元当日收款。仅导入样表时，月报里的小禾样例仍为服务消耗 120 元、收款 80 元。

可用刚才虚拟环境里的 Python 运行 `tests/legacy_refresh_check.py`，验证重复导入、来源变化和失败回滚。

目前仍需验证在慢速连接下快速切换多张表的表现。核对时先等所选工作表加载完成，再按对应的行号查看内容。
