# 狗王赛自动计分

## 前端

在仓库根目录运行 `npm ci`，再用 `npm start` 启动开发服务器。`npm run build` 会生成 `build/`。

**前端默认连接线上 API。** 在本地测试注册、报分或更新道具前，先将 `src/` 中的 `https://api.kero.zone` 换成本地后端地址。仅启动本地后端不会切换前端请求地址。

## 共用 FastAPI 后端

`data/main.py` 包含狗王赛、待办、方程求解、文本读写等接口。`DBManager.py` 负责 SQLite 计分，`movedata.py` 用于从旧 LevelDB 迁移分数，日常启动无需运行迁移。

首次运行前，在 `data/` 下新建 `db/` 目录。如果还没有 `todo.json`，将同目录的 `test.json` 复制为 `todo.json`，供待办接口读取。启动时会自动创建本地数据库。

在 Python 虚拟环境中，从仓库根目录运行以下命令。

```sh
cd data
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

启动后可查看 [本地接口文档](http://127.0.0.1:8000/docs)。本地测试文本读写前，请把 `main.py` 中的 `TEXT_JSON_PATH` 改为本地测试目录下的文件路径。

`fastapi.service.example` 保留线上服务的启动参数和路径，其他环境需按实际部署位置调整。`requirements.txt` 列出运行依赖和兼容范围，Windows 下使用 `plyvel-ci` 提供 LevelDB 绑定。

数据库、备份、真实待办和运行日志不随代码分发。
