# 狗王赛

用 React、TypeScript 和 FastAPI 记录抽取结果，按场次查看累计积分、每日积分和个人明细。页面、字体和道具图片都可以由自己的服务器提供。网页默认请求同源的 `/dogking` 接口。

## 首次运行

推荐 Node.js 24、Python 3.12。也可使用 Node.js 22.13+ 的 22.x 版本和 Python 3.11+。在项目根目录执行以下命令。

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r data/requirements.txt
npm ci
npm run build
python data/manage.py sync
python -m uvicorn --app-dir data web:app --host 127.0.0.1 --port 8000
```

访问 [本地首页](http://127.0.0.1:8000/)。如果是已编译的部署包，可跳过两条 npm 命令。部署包内已有 `data/images/catalog.json` 和对应图片时，用 `python data/manage.py sync --offline` 代替在线同步。

单独运行 `web:app` 时，服务只挂载 `build/` 和狗王赛 API。反向代理可直接转发全部请求。默认用一个 Uvicorn 工作进程，图鉴同步进度保存在该进程中。使用 HTTPS 时请在代理上转发协议，或在服务环境中设置 `DOGKING_SECURE_COOKIE=1`。

## 赛前操作

管理页面只通过直接地址进入。首页、选手导航、手机菜单和页脚都不提供管理入口。首次启动时会生成仅供服务账号读取的 `data/.admin-key`，也可以预先设置 `DOGKING_ADMIN_KEY`。管理口令只保留在当前页面内存中，刷新后需重新输入。

| 地址 | 用途 |
| --- | --- |
| `/date` | 分别设置计分日期和开分日期，刷新并查看未提交名单 |
| `/item_score` | 设置分档、移动道具或清空某个分档 |
| `/items` | 同步图鉴，上传自定义道具图片，删除没有报分记录的自定义道具 |

两个日期沿用原库的 `adtime` 表。选择后各自自动保存，互不覆盖，没有先后顺序限制。服务器按日历日比较，前端不会按时区换算。

- **计分日期** 对应 `id=1`。选手只能提交或修改这一天的记录。切换到其他日期可以回看。未提交名单按当日全部注册选手计算，提交零抽也算已提交。
- **开分日期** 对应 `id=2`。公开的排行榜、走势、每日记录和个人明细只统计这一天及以前的报分。想先收报分、后公布成绩时，可把开分日期设在计分日期之前。

例如，12 月 16 日收集报分，开分日期保留在 12 月 15 日。确认名单后，只需把开分日期推进到 12 月 16 日。新库的两个日期初始值为建库当天的北京时间，之后由管理员手动调整。

选手在 `/Update` 登录或注册。同一件道具重复抽取会重复计分，再次提交只替换自己的当天记录。默认武器 3 分、召唤石 1 分、自定义道具 0 分。正数分档优先，改分后本期总分会随之重算。排行榜地址为 `/leaderboard`，兼容旧书签 `/leaderborad`。

## 备份与历史记录

确认最后一天已经开分后，在清理本期数据**之前**运行备份。命令通过 SQLite 备份接口生成一致的完整副本，检查完整性并拒绝覆盖同名文件。它不会清空任何数据。

```sh
python data/manage.py backup "2026 冬季赛"
```

得到 `data/bk/2026 冬季赛.db`。刷新首页的「历史记录」或直接访问 `/history`，确认排名和选手明细无误后，再按原流程准备下一期。选手及其报分在 `users`、`user_gacha` 中，`scores` 存的是道具分值。删除选手时会注销对应登录会话。

往年文件可以直接改名放入 `data/bk/`，例如 `2025 夏季赛.db`，也支持 `2025 冬季赛/dogkingSQLite.db`。识别 `.db`、`.sqlite`、`.sqlite3`、`.bak` 和 `.bk` 扩展名。标题来自文件名或上级场次目录，改名会改变历史链接。

- 每份文件须是独立完整的 SQLite 数据库，包含原项目的 `users`、`user_gacha`、`items` 和 `scores` 表。请勿直接复制正在写入的数据库主文件。带有未合并 WAL 或回滚日志的副本会显示为不可用。
- 历史记录以只读模式打开，使用当时的用户、道具、分值和开分日期。没有 `adtime` 的早期备份按最后一次报分日期展示。不同场次的相同 UID 互不影响。
- 完整副本包含账号信息。只放入可信且可以公开展示赛果的场次。日常恢复用的私密备份应放在 `bk/` 之外。**不要把数据目录作为静态目录发布**，也不要把数据库、图片缓存、口令或备份提交到版本库。

## 图片保存在服务器

```sh
python data/manage.py sync
python data/manage.py images
```

`sync` 从 GameWith 同步武器、召唤石及实际图片，保留旧道具、手动分值和自定义道具。也可以在 `/items` 触发。完整同步后生成 `images/catalog.json`，新服务器可用 `sync --offline` 校验图片散列并导入图鉴。普通同步复用现有文件。需要重新获取来源图片时可加 `--refresh`。

`images` 将本期和历史库中的旧图片网址下载到本地，只改写本期库。历史库通过 `images/index/` 中的网址索引读取本地文件。旧图有其他可信来源时，配置 `DOGKING_IMAGE_HOSTS` 为逗号分隔的 HTTPS 主机名后再执行，默认允许 `img.gamewith.jp`。未下载的图片显示站内占位图。浏览器不会回退到外站。自定义道具可上传静态 JPG、PNG、WebP，单张上限为 5 MB 和 1200 万像素。

文件按内容去重。历史库可能继续引用旧图片，所以长期保存和迁移时要连同整个 `images/` 目录一起备份。维护命令出现失败时会以非零状态退出，请检查输出后重试。

## 从原版升级

1. 停止旧服务写入，另存原数据库和文件，保留一份独立的回滚副本。将原 `dogkingSQLite.db` 放到项目 `data/` 下，或设置绝对路径 `DOGKING_DATA_DIR` 指向持久化目录。数据库、`bk/`、`images/`、`.admin-key` 都相对于此目录。维护命令和服务必须使用同一个目录与服务账号。
2. 按上面的方式安装后端依赖，合并已有图片文件和历史备份。运行 `python data/manage.py images` 迁移旧网址，再同步图鉴。首次启动或执行维护命令会按需补建索引、会话表及注销触发器，保留原表和已有日期。
3. 同时更新前后端。登录和注册改用 POST 与 HttpOnly 会话，选手需重新登录。旧明文密码在成功登录后升级为 scrypt 哈希。如需退回旧版，请一并恢复升级前的数据库。
4. 通过直接地址核对两个日期、分值和未报分名单，再检查首页及历史记录。使用内网或访问控制限制站点的访问范围。

### 继续使用原来的共用 API

`data/main.py` 保留待办、方程求解、文本读写等接口。原 FastAPI 服务可继续从 `data/` 下启动 `python -m uvicorn main:app --host 127.0.0.1 --port 8000`。参考 `data/fastapi.service.example` 调整路径与解释器。设置 `TEXT_JSON_PATH` 可修改共用文本接口的文件位置。日常运行无需 LevelDB，只有旧迁移脚本 `data/movedata.py` 使用 `data/requirements-leveldb.txt`。

单独托管静态站点时，只发布 `build/`，为前端路由配置回退到 `index.html`，把 `/dogking/` 及其图片路径代理到后端。也可按原有同站子域部署方式执行 `VITE_API_BASE=https://api.kero.zone npm run build`，并检查共用 API 的跨域允许列表和 HTTPS 会话配置。

## 本地开发与验证

`npm start` 在 3000 端口启动 Vite 并把 `/dogking` 代理到本机 8100 端口。另开终端运行 `python -m uvicorn --app-dir data main:app --port 8100`。在空目录测试时，可设置 `DOGKING_DATA_DIR` 隔离本期数据。

```sh
python -m pip install -r data/requirements-dev.txt
python -m pytest -q
ruff check data tests
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

浏览器测试会在 3175 和 3176 端口启动临时服务，可用 `CHROMIUM_PATH` 指定已安装的 Chromium。独立演示可在构建后运行 `python tests/preview.py`，访问 [演示首页](http://127.0.0.1:3174/)。演示使用临时库和虚构记录，选手为「小麦布丁」，密码为 `demo`。默认演示免管理口令，仅限本机调试。添加 `--catalog` 可读取项目 `data/` 下已同步的图鉴和图片。
