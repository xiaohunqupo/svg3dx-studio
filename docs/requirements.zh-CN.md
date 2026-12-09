# svg3dx Studio 需求说明

[English](requirements.md) | 中文

本文档依据 **当前已实现能力** 整理产品与嵌入需求，供厂商宿主对接与本仓演进对照。实现细节以源码与 [README.zh-CN.md](../README.zh-CN.md) 为准；格式语义以 [svg3dx](https://github.com/xiaohunqupo/svg3dx) draft 0.2 为准。

版本线：`0.2.x`（与 svg3dx draft 0.2、配套 `svg3dx-viewer` 对齐）。

---

## 1. 产品定位

| ID | 需求 | 优先级 |
| --- | --- | --- |
| P-1 | Studio 以 **可嵌入 Vue 页面库** 为主交付物（`BrowsePage` / `EditPage` + 可组合面板），并附带本仓演示 SPA | 必须 |
| P-2 | 3D 预览 / 参数 chrome 复用 `svg3dx-viewer`；求值依赖 `svg3dx-ffi-wasm`（经 viewer） | 必须 |
| P-3 | UI 基于 Vue 3 + TDesign Vue Next；颜色主题以官方 `--td-*` 令牌为准，不维护平行品牌色板 | 必须 |

---

## 2. 功能需求

### 2.1 浏览（Browse）

| ID | 需求 | 优先级 |
| --- | --- | --- |
| B-1 | 提供文档列表、打开 / 新建 / 导入、空态引导 | 必须 |
| B-2 | 主区以 `ViewerHost` 预览当前文档（浏览态不要求点击选中编辑） | 必须 |
| B-3 | 支持获取官方示例（可由 props `showOfficialSamples` 关闭） | 应当 |
| B-4 | 支持拖放导入本地文件 / 包；侧栏宽度可调并持久化 | 应当 |
| B-5 | 顶栏提供设置（语言 / 配色 / 厂商标准 URL）、关于、可选 AI 入口；插槽可替换顶栏与侧栏 | 必须 |

### 2.2 编辑（Edit）

| ID | 需求 | 优先级 |
| --- | --- | --- |
| E-1 | 按文档 `id` 进入编辑页；路由需传入 `id` | 必须 |
| E-2 | 节点树：结构浏览、选择、增删改、分区 / 重命名等编辑能力 | 必须 |
| E-3 | 属性检查器：按 nsdef / schema 编辑属性；支持表达式相关输入 | 必须 |
| E-4 | 源码面板：XML 编辑、折叠等；可与模型视口并列 / 停靠切换 | 必须 |
| E-5 | 交互视口：`InteractHost` 支持拾取、高亮、变换；与树 / 检查器选择联动；变换 gizmo 附着于节点 **局部坐标原点** | 必须 |
| E-6 | 支持文档资源（包内 / sidecar / 官方共享）、导入图像与二进制资源 | 必须 |
| E-7 | 支持动画时间线相关编辑（与 viewer / core 的 ease 等能力对齐） | 应当 |
| E-8 | 智能节点工具条、视图开关（模型 / 源码等）可配置显示；截面轮廓编辑器标题栏同步同一开关，复用当前选中节点的快捷操作 | 应当 |
| E-9 | 顶栏 / 树 / 源码 / 视口 / 检查器提供插槽以便宿主换皮布局 | 必须 |
| E-10 | **截面轮廓编辑（坐标）**：文档 / 属性中的轮廓坐标保持 **SVG 用户坐标**（与求值截面 XY 一致，**不做翻转或重写存储**）；绘制交互画布对用户呈现 **X 朝右、Y 朝上**（仅显示 / 拾取层）；选框与图形重合；原点与正半轴可见；滚轮缩放、中键平移 | 必须 |
| E-11 | **截面轮廓编辑（入口与同步）**：检查器提供轮廓内联 SVG 预览与「编辑轮廓」入口；视口中双击 `<s3dx:section>`（含已钻入截面）打开同一编辑器；编辑器内左侧形状树、画布选区与右侧属性面板双向联动（含拖拽 / 缩放握点过程中的实时几何属性） | 必须 |
| E-12 | **截面轮廓编辑（形状与路径）**：支持增删二维形状；会话内剪切 / 复制 / 粘贴（菜单与 Ctrl/Cmd+X/C/V，打开期间优先于编辑页快捷键）；圆形缩放默认锁定纵横比；路径支持选中态双击进入节点编辑（边上双击加点、握点双击切直线/曲线、空白处退出）；写回时将变换矩阵烘焙进几何属性 | 必须 |
| E-13 | **截面轮廓编辑（表达式与参数）**：右侧几何属性支持表达式输入，参数作用域覆盖文档 `:root` / class / 当前截面内联参数；上画布前对几何量求值；从画布写回时保留仍求值到当前数值的表达式（握点拖拽改尺寸时除外） | 必须 |

### 2.3 存储与导航

| ID | 需求 | 优先级 |
| --- | --- | --- |
| S-1 | 通过 `DocumentRepository` / `AssetRepository` 抽象存储；默认 IndexedDB 实现 | 必须 |
| S-2 | 宿主可注入自定义仓库（业务库 / FTP 代理等） | 必须 |
| S-3 | 通过 `StudioNavigation`（`goBrowse` / `goEdit`）对接宿主路由 | 必须 |
| S-4 | `installStudio(app, options)` 在 Pinia 之后安装运行时（仓库 + 导航 + AI 开关） | 必须 |

### 2.4 AI 助手

| ID | 需求 | 优先级 |
| --- | --- | --- |
| A-1 | 内置 CopilotKit 助手，**默认开启**；宿主可用 `showAiAssistant: false` 全局关闭 | 必须 |
| A-2 | 开启时宿主在应用根挂载 `AiChatPanel`，并配置 Runtime；单页可用 props 隐藏 chrome | 必须 |
| A-3 | 用户 LLM 密钥仅存浏览器；请求经 Runtime 转发，服务端不落盘用户 Key | 必须 |

### 2.5 国际化与主题（应用内）

| ID | 需求 | 优先级 |
| --- | --- | --- |
| I-1 | 界面文案中英双语；优先级：用户选择 → 浏览器语言 → 默认 | 必须 |
| I-2 | 明暗配色；优先级：用户选择 → `prefers-color-scheme`；仅在用户显式选择后写入 localStorage | 必须 |
| I-3 | `theme-mode` / `data-theme` / `.dark` 同步到 `<html>` 与嵌入岛根；页面挂载时 `syncIslandTheme` | 必须 |

### 2.6 标准与文档模型

| ID | 需求 | 优先级 |
| --- | --- | --- |
| N-1 | 内置官方 svg3dx 标准（只读）；支持配置厂商标准 registry URL | 必须 |
| N-2 | 编辑能力与 draft 0.2 文档结构（含 `:root` 参数、材质 / 模型等）保持一致 | 必须 |
| N-3 | 源码诊断覆盖未声明厂商前缀等命名空间问题；文档查询 / 校验识别角色（role）等 SVG 相关属性 | 应当 |

---

## 3. 嵌入与主题兼容（厂商宿主）

本节为 **与宿主同文档共页嵌入** 时的兼容契约，用于避免主题 / CSS 互相污染。

### 3.1 分层职责

| ID | 层 | 负责方 | 规则 | 优先级 |
| --- | --- | --- | --- | --- |
| H-1 | **令牌** | 宿主（如 `theme.td.css`） | **只改 `--td-*` CSS 变量**；禁止改写 TDesign 组件 class / 皮肤选择器 | 必须 |
| H-2 | **组件** | 宿主与 Studio **共享一份** `tdesign-vue-next` | 禁止第二份 TDesign；**禁止修改**默认 `.t-` class 前缀 | 必须 |
| H-3 | **壳层样式** | 宿主（如 `userTheme.css`） | 样式只挂业务壳 class（如 `.platform-shell`、`.pdm-page`）；**禁止**裸 `span` / `label` / `li` 等标签选择器 | 必须 |
| H-4 | **嵌入岛** | Studio | 页面根使用 `.graphics-studio-page`（`STUDIO_PAGE_ISLAND_CLASS`）；发布样式默认不污染宿主文档；岛内依赖 TDesign + Studio CSS + 宿主令牌 | 必须 |

### 3.2 Studio 侧约束

| ID | 需求 | 优先级 |
| --- | --- | --- |
| H-5 | 发布入口 `svg3dx-studio/style.css` **不得**对 `html` / `body` / `#app` 做全局重置；演示 SPA 文档高度仅用 `demo-shell.css`（不随库发布） | 必须 |
| H-6 | Browse / Edit 根节点自动带上 `.graphics-studio-page`；自组面板时宿主须自行包一层该 class | 必须 |
| H-7 | `tdesign-vue-next` / `tdesign-icons-vue-next` 以 **peerDependency** 为主，避免嵌入时再装出第二份 | 必须 |
| H-8 | 视口 overlay 经 `--svg3dx-chrome-*` 映射到 `--td-*`；不引入第二套品牌色 | 必须 |
| H-9 | 因 TDesign 弹层 teleport 到 `body`，Studio 允许对共享的 `.t-popup` / `.t-dropdown` / `.t-message` 等做有限全局微调；宿主仍须遵守 H-3 | 应当 |

### 3.3 宿主侧约束

| ID | 需求 | 优先级 |
| --- | --- | --- |
| H-10 | CSS 加载顺序：宿主令牌 → `tdesign-vue-next` 样式 → `svg3dx-studio/style.css` | 必须 |
| H-11 | 宿主只 `app.use` **一份** TDesign，且与 Studio peer 版本兼容 | 必须 |
| H-12 | 换肤只改令牌文件中的 `--td-*`；不覆盖 `.t-*` 组件结构 class | 必须 |
| H-13 | 壳层样式选择器不得进入 `.graphics-studio-page` 内部（除宿主明确的桥接需求） | 必须 |
| H-14 | 若宿主自行驱动文档级 `theme-mode`，须与 Studio 设置项策略协调，避免互相覆盖 | 应当 |

### 3.4 验收要点（嵌入）

- 嵌入后宿主壳层文字 / 表单样式不被 Studio 全局规则改写。
- Studio 岛内按钮、树、对话框等随宿主 `--td-*` 换肤。
- 仅一份 TDesign 时，无重复 CSS / 错误前缀导致的错乱。
- 宿主裸标签选择器收敛后，teleport 出的菜单 / 对话框不再被误伤（依赖 H-3）。

---

## 4. 开放度与 API 面

| ID | 层级 | 需求 | 优先级 |
| --- | --- | --- | --- |
| O-1 | 整页 | 直接挂载 `BrowsePage` / `EditPage`，用 props / 插槽微调 | 必须 |
| O-2 | 换存储 | 实现仓库接口即可对接业务存储 | 必须 |
| O-3 | 自组 UI | 可只使用 `ViewerHost` / `InteractHost` / 各 Panel；自组时须满足 H-4 岛根 class | 必须 |
| O-4 | 公共导出 | 稳定导出 install、页面、面板、主题辅助（含 `STUDIO_PAGE_ISLAND_CLASS` / `initTheme` / `syncIslandTheme`）与仓库工厂 | 必须 |

---

## 5. 非功能需求

| ID | 需求 | 优先级 |
| --- | --- | --- |
| NF-1 | 以 ESM 库形式发布（`dist-lib` + `style.css`）；peers 含 Vue / Pinia / Router / TDesign / viewer / three | 必须 |
| NF-2 | 演示 SPA 与页面库同源能力；CI 可从 `release/0.2.x` 发布 Pages 与 Copilot Worker | 应当 |
| NF-3 | 许可证 MIT OR MulanPSL-2.0 | 必须 |

---

## 6. 文档索引

| 文档 | 内容 |
| --- | --- |
| [README.zh-CN.md](../README.zh-CN.md) | 嵌入示例、开发命令、发布顺序 |
| [README.md](../README.md) | 英文同上 |
| 本文 | 需求与宿主兼容契约 |
| `src/styles/global.css` | 岛内令牌别名与布局变量 |
| `src/theme/index.ts` | 配色与岛根同步 |
