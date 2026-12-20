# 宿主运维

[首次安装](README.zh-CN.md) · [English](OPERATIONS.md)

以下命令沿用安装指南中 `dist/delivery` 下的 `kit_command` 函数。再次打开终端时，请先恢复原配置路径并重新定义函数，无需重复开户。

## 选择 Research 工作区

停机后执行 `kit_command account spaces`，核对当前 ID 和归档状态。开户、换码、授权和撤销默认跟随 Research 当前工作区，首次启动前为 `main`。可在每条命令后追加 `--space ID` 固定目标，例如 `kit_command account rotate alice --space main`。写入前标准错误流显示目标，只有开户和换码在标准输出打印私密访问码。

已有独立宿主后加装 Research 且 `account spaces` 显示 current 为 null 时，执行一次 `kit_command account bind --space ID`。该命令只补建缺失的关联，默认关闭外部访问，不能覆盖已有选择。

改名后仍使用原 ID。指定目标不会切换应用，登录前请在宿主选择对应工作区。各区同名账号的访问码、权限与数据独立。旧账号留在原处，如有误开户请检查 `main` 并停用不需要的账号。工具不会复制账号或数据。归档区须先恢复，DSH 仅支持 `main`。

新配置默认离线。设置 `AASP_DEMO_OFFLINE=1` 锁定双宿主离线模型模式。配对的 FrameInk 演示自动启用此模式并禁用网站授权。用户主动下载需另行确认。兼容版仅离线。

私下保存创建账号时输出的登录码，用终端显示的私有链接进入应用列表。默认离线，允许 destination 后才能导出。切换 DSH 时使用另一个空目录并将 independent 换成 dsh。不要公开终端日志。

## 停机后调整版本

按 Ctrl+C 停机，备份整个目录。下例会移除 Todo 再恢复，请使用临时配置。

```bash
kit_command status
kit_command remove todo
kit_command rollback
kit_command verify
```

每个应用只有一个版本，没有更新时升级返回 NO_CHANGE。可指定 todo 或 research-workspace。升级或移除时省略名称会影响所有已安装应用。回退从固定目录重建上一次应用组合，每次成功变更都会替换这条历史记录。首次安装后直接回退会移除所有应用。旧代码仍占用磁盘。停机后先备份整个配置目录，仅允许所有者写入。不要直接运行旧目录或让多个宿主共享写入目录。

独立宿主中，管理界面卸载和交付命令移除均保留工作区 ID、业务数据和账号，撤销该应用的模型与组件权限。重装或回退恢复应用时需要重新授权，中途启动不改变结果。模拟与在线 Todo 各自存储。归档前先重装已移除的应用，再将所有关联应用切换到其他工作区。个人空间不可归档。DSH 仅使用主空间，在线配置按进程提供。Research 的账号权限单独保留，每次在线发送仍需确认。

若变更中断，先执行 `kit_command status`。它会在锁内完成已提交的撤权。检查应用组合后再操作，切勿盲目回退。若出现 POLICY_RECOVERY_REQUIRED，停止使用并保留整个目录，检查磁盘空间和写权限后重试状态查询。若文件不一致，从经核验的完整备份隔离恢复，启动前重新核对授权。不要删除恢复文件。

仅使用可信制品。摘要不能验证发布者身份。切换工作区清除模型与组件权限。DSH 使用传入的文件，Todo 的在线工作区与离线工作区分开。

## 核对模型授权

独立宿主只在启动时读取外部文件。优先使用选中的命名配置，其次是已保存的本机配置，最后才是 `--live` 文件。请核对模型页及权限页中的来源、完整 HTTPS 基址（含租户路径）和模型。只使用机主信任的端点，不在路径中放密钥。外部编辑不会改变正在运行的接收方。请先撤权，再替换文件并重启宿主，重新打开页面核对。修改设置或重启后，旧窗口不能继续授权。

启动时若当前配置缺失、无效，或生效来源、基址、模型改变，旧授权会清除。切回原配置不能恢复已清除的权限。仅网络中断不改变授权。撤权成功后先保存决定，再重启应用。若中断请重新核对权限。旧版授权未记录来源时需重新授权。

把下列占位符替换为本机配置，保存在工具包与工作区之外。macOS 使用权限 0700 的目录和 0600 的普通文件。密钥以明文保存，保护好备份。禁止放入项目、截图或日志。请求拒绝重定向。

```ini
LLM_PROVIDER=openai-compatible
LLM_BASE_URL=https://api.example.org/v1
LLM_API_PROTOCOL=openai-completions
LLM_MODEL=your-model-id
LLM_API_KEY=REPLACE_LOCALLY
LLM_TOOL_CALLING=true
LLM_STREAM=true
```

使用 `kit_command serve --live /absolute/private/model.env` 启动。独立宿主须逐应用确认。Todo 默认只读，写入另行授权。发送内容可包括提示、选中项、最多 50 个任务、6 轮最近对话、12 条最近活动及工具结果。清单变化后重新核对既有写入。Research 只使用随附合成资料，需 `kit_command account allow alice provider` 并在每次交接时确认。FrameInk 配对演示仅使用离线样例。

发送前取消可避免费用。撤权无法收回已提交的数据。独立宿主请在权限页撤销并核对结果。若报告忙碌，不可假定撤销成功。DSH 需停机、移除在线配置并重启。另用 `kit_command account deny alice provider` 撤销 Research 账号授权。若密钥泄露，请到服务商处吊销。

在 macOS 上运行浏览器测试时保留登录用户的 HOME。使用临时浏览器配置和独立的 AASP_HOME、DSH_HOME 隔离数据。

[体验共享编辑](https://github.com/aasp-project/aasp-todo) · [反馈](https://github.com/aasp-project/aasp/blob/main/docs/feedback.zh-CN.md)

## 本地演示会话

请使用全新的 DSH Web 配置。交付工具仅在新建的专用配置中关闭可选投影缓存，减少常驻内存，代价是失去缓存摘要。手动安装插件不会修改 DSH 设置。绑定依赖 DSH 0.3.0-rc.2 CLI 可解析的同版会话存储和实验性插件记录接口。应用可从新记录重算投影，格式迁移可能丢弃插件记录。持久恢复以业务快照为准。旧日志不自动改写。

源码不包含二进制归档。在预览根目录使用 fetch.py 和 build.py 组装。独立宿主可使用组装包离线安装。DSH 另需已安装的 CLI、pnpm 11.28.5 及其可获取的 Zod 4.6.6，插件管理器可能联网。

## 可选 Pi 内核

默认轻量内核无需 Pi。安装两款应用后，在交付目录沿用前面的变量，使用独立测试配置。npm 在未缓存时下载锁定的依赖，请先审查许可。每次生成新安装目录后重新执行。

```sh
generation=$(node -p 'require(process.argv[1]).generation' "$profile/current.json")
runtime="$profile/$generation"
npm ci --prefix "$runtime/pi" --ignore-scripts --no-audit --no-fund
node --test "$runtime/pi/"*.test.mjs
AASP_TRANSPORT=pi-ai AASP_EXECUTOR=pi-agent-core kit_command serve
```

停机后不设置这两个变量，重新运行 `kit_command serve` 即恢复轻量内核。错误选择会阻止启动。可选适配器使用 pi-ai 与 pi-agent-core 1.10.0。

## 离线验收

在组装包 dist/delivery 目录执行。DSH 需预先安装。浏览器检查需 Node 可加载 Playwright，并安装 Microsoft Edge。保持系统 HOME 不变。

```bash
python3 -B accept.py independent
python3 -B accept.py dsh
```

源码仓运行 `python3 -B test_delivery.py` 只检查归档。构建后进入生成的 delivery 目录，执行 `python3 -B test_delivery.py --assembled` 检查完整交付、安装和恢复，用 `bash smoke.sh independent` 或 `bash smoke.sh dsh` 验证干净安装。两个宿主都可用时执行 `python3 -B serve_test.py` 检查锁继承。预留 34941–34951 和临时回环端口。为 accept.py 加上 `--latest --live /absolute/private/model.env` 会发送合成任务和样例，需预先授权，可能产生费用。

独立宿主安装两应用后，用 status 确认活动目录，将 GEN 设为其绝对路径。第一次生成测试历史，将输出的私有路径设为 synthetic_profile。第二次用新进程和两个模拟账号恢复。只使用合成测试配置。

```bash
GEN="$GEN" NATURAL_GC=1 FIXED_BLOCKS=1 bash soak.sh
GEN="$GEN" NATURAL_GC=1 PRIOR="$synthetic_profile" FIXED_BLOCKS=400 bash soak.sh
```

私下查看 metrics.json 和 memory.ndjson。只清理自己建立的临时配置。安装器核对导出投影与初始值，生命周期变化触发 RETENTION_REVIEW。基础权限标签按集合比较，其他策略严格核对。NO_CHANGE 表示没有可升级版本。历史夹具仅用于另外构建且启用 compatibilityTests 的测试包。

## 登录与草稿恢复

首次启动 DSH Web 如遇 Preview Notice，请选择 Continue，再打开 Applications。离线演示可选 Configure later。若侧栏迟迟未出现，在已登录的同一浏览器和本机源打开 /aasp，不要把启动链接的查询参数复制到目录地址。新浏览器配置需先完成所有者登录。

Research 的 DSH 适配器可在认证响应中获得权限修订，独立宿主使用轮询。不会保留登录码自动重登。编辑中锁定时保持标签页打开，用同账号重登。工作区匹配时可从当前页面内存恢复未保存文字和来源选择。保存前核对版本，若已变化先另存草稿。刷新、关闭、登出或换账号会丢失未保存工作。

## 回执与安装检查

Todo 分开显示已写入操作和回复中断。提案仍需批准。瞬时读取失败后在 250 毫秒和 750 毫秒后重查，仍不确定时手动核对任务与记录，绝不自动重发。目录绑定交付清单摘要，换包应使用新目录。历史包与备份一起保留。

源码仓不带二进制归档。在预览根目录依次用 fetch.py 和 build.py 组装。DSH 可能下载依赖，浏览器测试另需 Edge 和 Playwright。仅隔离测试上下文、AASP_HOME 和 DSH_HOME，不要把 macOS 浏览器的 HOME 改到临时目录。
