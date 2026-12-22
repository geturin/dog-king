# 狗王赛

用 React、TypeScript 和 FastAPI 记录抽取结果，按场次查看积分、出货构成、选手对比和个人明细。页面、字体和道具图片都可以由自己的服务器提供。网页默认请求同源的 `/dogking` 接口。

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

管理页面可以直接按下表地址打开，无需登录或输入管理口令。首页、选手导航、手机菜单和页脚都不提供管理入口。所有能访问管理接口的人都可以调整日期、修改分值和维护图鉴，建议仅在可信内网使用。选手报分仍需登录，只能修改自己的记录。

| 地址 | 用途 |
| --- | --- |
| `/date` | 分别设置计分日期和开分日期，刷新并查看未提交名单 |
| `/item_score` | 设置分档、移动道具或清空某个分档 |
| `/items` | 同步图鉴，上传自定义道具图片，删除没有报分记录的自定义道具 |

两个日期沿用原库的 `adtime` 表。选择后各自自动保存，互不覆盖，没有先后顺序限制。服务器按日历日比较，前端不会按时区换算。

- **计分日期** 对应 `id=1`。选手只能提交或修改这一天的记录。切换到其他日期可以回看。未提交名单按当日全部注册选手计算，提交零抽也算已提交。
- **开分日期** 对应 `id=2`。公开的排行榜、走势、出货分析、每日记录和个人明细只统计这一天及以前的报分。想先收报分、后公布成绩时，可把开分日期设在计分日期之前。

例如，12 月 16 日收集报分，开分日期保留在 12 月 15 日。确认名单后，只需把开分日期推进到 12 月 16 日。新库的两个日期初始值为建库当天的北京时间，之后由管理员手动调整。

选手在 `/Update` 登录或注册。同一件道具重复抽取会重复计分，再次提交只替换自己的当天记录。默认武器 3 分、召唤石 1 分、自定义道具 0 分。正数分档优先，改分后本期总分会随之重算。排行榜地址为 `/leaderboard`，兼容旧书签 `/leaderborad`。

## 登录、退出与报分草稿

登录后，页头的选手名通往「我的报分」，旁边的「退出登录」会注销这次会话并返回首页。共享这次登录的标签页也会更新。换设备登录会建立独立会话，公用电脑用完请主动退出。

- 正常浏览器用 HttpOnly Cookie 保持登录，最长 30 天。登录和注册后，页面会再次向服务器确认身份。应用不会把密码保存到浏览器存储中。
- 嵌入预览优先使用浏览器支持的分区 Cookie，和独立窗口的登录相互独立。如果浏览器或代理拦截 Cookie，会尝试在当前标签页的 `sessionStorage` 保存一个有效期 12 小时的临时会话。刷新后仍可用，关掉标签页可能需要重新登录。两种存储都不可用时，按提示在独立窗口打开并允许本站使用 Cookie。
- 同一标签页会暂存未提交的选择。刷新后，只有选手、计分日期、服务器原记录都没变才恢复。可以放弃草稿，保存或退出会清除草稿。浏览器限制标签页存储时无法暂存。另一个页面已修改同日报分时，页面会提示重新加载，避免旧页面覆盖更新。
- 部署时推荐前端和 `/dogking/` 同源。代理需完整转发 Cookie 和响应中的 `Set-Cookie`，避免缓存登录、会话和个人报分接口。HTTPS 站点启用安全 Cookie，普通 HTTP 内网环境不要强制设置 `DOGKING_SECURE_COOKIE=1`。

## 出货分析

打开 `/analysis`，按场次、选手和报分日期筛选。首页和总榜列出出货最多的三种道具。点击任何一件，可以看到获得它的选手、日期及数量，再点一行可打开当天的报分。个人明细的「个人出货分析」会预选该选手。

历史记录页的「出货分析」进入 `/history/<场次编号>/analysis`，使用对应备份的道具、属性、计分规则及开分日期。链接保留场次、选手、日期和正在查看的道具。切换场次会清空筛选，避免跨场次误认同一 UID。

| 要看什么 | 统计方式 |
| --- | --- |
| 哪件道具出得最多 | 以道具编号合并。按件数、获得人数或贡献积分排序。相同数值共享名次。道具名、编号、类别和属性只筛选出货榜。 |
| 哪天收获最多 | 每日图按有报分的日期展示，可切换总件数、当日报分人均件数和积分。选择一根柱子后，其他面板只看该日，再点一次恢复。图中保留该选手或全体选手的其余报分日。 |
| 哪个分档最影响积分 | 类别和六属性按出货件数计算占比。分值视图按每件分数分组，计算贡献积分占本次所选总分的比例。无属性的旧道具保留为「未标注」。 |
| 谁抽到了重复品 | 同一选手在筛选范围内再次获得同一编号，从第二件起算重复。两人各拿到两件同款，结果为 4 件、2 人获得、2 件重复。 |
| 谁的道具种类最丰富 | 选手对比可按出货件数、种类、重复件数、单日最多、积分和报分天数排序。积分中位数取各报分选手在所选时段内的合计分。 |
| 往期活动如何对比 | 在 `/history` 切换平均每次报分出货、总件数、上榜人数或冠军积分。每位选手每天算一次报分。提交空记录也计入人次，未报分不计。 |

### 为什么不显示抽卡概率

[GBF 周年轮盘](https://gbf.wiki/12th_Birthday_Celebration#Free_Daily_10-Part_Draw_Roulette)每天可能给不同选手不同数量的十连。[抽取说明](https://gbf.wiki/Draw)区分武器、召唤石和多种抽取方式。[Paimon.moe 抽取记录](https://paimon.moe/wish)提供分类和中位数，[全局统计](https://paimon.moe/wish/tally)基于参与者提交的数据。狗王赛记录的是报出的道具，缺少完整抽数、卡池和抽取顺序。因此只统计这批报分记录，无法据此计算卡池出货概率、保底次数或全服百分位。运行时不请求这些参考站点。

## 备份与历史记录

确认最后一天已经开分后，在清理本期数据**之前**运行备份。命令通过 SQLite 备份接口生成一致的完整副本，检查完整性并拒绝覆盖同名文件。它不会清空任何数据。

```sh
python data/manage.py backup "2026 冬季赛"
```

得到 `data/bk/2026 冬季赛.db`。刷新首页的「历史记录」或直接访问 `/history`，确认排名和选手明细无误后，再按原流程准备下一期。选手及其报分在 `users`、`user_gacha` 中，`scores` 存的是道具分值。删除选手时会注销对应登录会话。

往年文件可以直接改名放入 `data/bk/`，例如 `2025 夏季赛.db`，也支持 `2025 冬季赛/dogkingSQLite.db`。识别 `.db`、`.sqlite`、`.sqlite3`、`.bak` 和 `.bk` 扩展名。标题来自文件名或上级场次目录，改名会改变历史链接。

- 每份文件须是独立完整的 SQLite 数据库，包含原项目的 `users`、`user_gacha`、`items` 和 `scores` 表。请勿直接复制正在写入的数据库主文件。带有未合并 WAL 或回滚日志的副本会显示为不可用。
- 历史记录以只读模式打开，使用当时的用户、道具、分值和开分日期。没有 `adtime` 的早期备份按最后一次报分日期展示。不同场次的相同 UID 互不影响。
- 完整副本包含账号信息。只放入可信且可以公开展示赛果的场次。日常恢复用的私密备份应放在 `bk/` 之外。**不要把数据目录作为静态目录发布**，也不要把数据库、图片缓存或备份提交到版本库。

## 图片保存在服务器

```sh
python data/manage.py sync
python data/manage.py images
```

`sync` 先读取 GameWith 武器和召唤石，再从英文 Wiki 的近期更新补充 SSR 卡池道具。也可以在 `/items` 触发。同步保留旧编号、手动分值和自定义道具。完整同步后生成 `images/catalog.json`，新服务器可用 `sync --offline` 校验图片散列并导入图鉴。普通同步复用现有文件。需要重新获取来源图片时可加 `--refresh`。

Wiki 更新页、详情页及原图缓存在 `images/wiki-source.zip`。一小时内复用缓存，过期后重新请求。若在线读取失败，优先使用上次完整缓存，并在页面显示缓存中的最新实装日。缓存也不可用时保留原图鉴。服务器无法访问 Wiki 时，可在能正常访问的本地运行 `python -X utf8 tests/preview_wiki.py --refresh --export`，将生成的 `.preview/wiki-test/wiki-source.zip` 部署到数据目录的 `images/` 下。上传缓存本身不会更新图鉴。

`images` 将本期和历史库中的旧图片网址下载到本地，只改写本期库。历史库通过 `images/index/` 中的网址索引读取本地文件。旧图有其他可信来源时，配置 `DOGKING_IMAGE_HOSTS` 为逗号分隔的 HTTPS 主机名后再执行，默认允许 `img.gamewith.jp`。未下载的图片显示站内占位图。浏览器不会回退到外站。自定义道具可上传静态 JPG、PNG、WebP，单张上限为 5 MB 和 1200 万像素。

文件按内容去重。历史库可能继续引用旧图片，所以长期保存和迁移时要连同整个 `images/` 目录一起备份。维护命令出现失败时会以非零状态退出，请检查输出后重试。

### 在本地试跑英文 Wiki 新品

装好后端依赖后，在项目根目录执行。测试使用自动清理的临时 SQLite，只读取公开来源，独立于 `/items` 和 `manage.py sync`。

```sh
python -X utf8 tests/preview_wiki.py
python -X utf8 tests/preview_wiki.py --date 2026-11-30 --date 2026-12-21
python -X utf8 tests/preview_wiki.py --offline
```

默认检查 [Wiki 首页](https://gbf.wiki/Main_Page) 当前列出的更新。较早的批次用 `--date` 指定实装日。公开页面缓存一小时，`--refresh` 可刷新页面。`--offline` 只读取 `.preview/wiki-test/source/` 中已缓存的对应页面和图片。

脚本核对 SSR、Premium Draw 分类和获取方式，再按属性、武器种类和原图内容与 GameWith 去重。缺少日文名时暂用英文名。脚本只向临时库添加差集，并检查再次运行是否仍有新增。若两个来源的图片经过不同压缩，且名称也不同，仍有重复风险。

### 页面美术

页面采用 [Gemini Frontend Design](https://github.com/google-gemini/demolab/blob/main/skills/gemini-frontend-design/SKILL.md) 的层级与交互原则，结合 [mono-color](https://github.com/yanliudesign/mono-color-skill) 的双色印刷风格。首页用朱红，分析页用深绿，历史页用紫墨，选手登录和报分用蓝色。图表用文字、数字、线型或斜纹辅助辨识。道具图保留原色。

后续扩展页面和插图时可沿用 [狗王赛网页与插图设计技能](skills/dog-king-editorial/SKILL.md)，其中记录了各页构图、字体层级、配色、交互和验证办法。

角色图为基于 [Granblue Fantasy Versus: Rising](https://rising.granbluefantasy.jp/en/characters/detail?char=narmaya) 和 [Granblue Fantasy: Relink](https://relink.granbluefantasy.jp/en/characters/) 角色立绘重新构图、生成的非官方同人插图。原角色及相关素材权利归各自权利人所有。发布前请按使用场景核对授权。站内 WebP 位于 `public/art/`，原始立绘不随项目分发。更换横幅、登录图或两组 2×2 头像后需重新构建前端。

## 从原版升级

1. 停止旧服务写入，另存原数据库和文件，保留一份独立的回滚副本。将原 `dogkingSQLite.db` 放到项目 `data/` 下，或设置绝对路径 `DOGKING_DATA_DIR` 指向持久化目录。数据库、`bk/` 和 `images/` 都相对于此目录。维护命令和服务必须使用同一个目录与服务账号。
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

浏览器测试会在 3175 和 3176 端口启动临时服务，可用 `CHROMIUM_PATH` 指定已安装的 Chromium。独立演示可在构建后运行 `python tests/preview.py`，访问 [演示首页](http://127.0.0.1:3174/)。演示使用临时库和虚构记录，选手为「小麦布丁」，密码为 `demo`。演示服务默认仅在本机监听。添加 `--catalog` 可读取项目 `data/` 下已同步的图鉴和图片。
