# Commit 图 ref 徽章展示

> 状态（2026-11-29）：**方案 1 已实现，未发布**；方案 2 作为备选记录。
> 触发问题：行内平铺所有 ref，空间不足时静默裁切（实测 `.ref-badges` 285px /
> 333px，最后一个 `origin/main` 被切成 `origi`），且 ref 与提交主题抢同一行宽度。

## 方案 1：行内优先级 + `+N` 弹层（已实现）

- **过滤**：`refs/remotes/*/HEAD`（符号引用，和它指向的分支重复）与 `refs/stash`。
- **优先级**：当前分支 → tag → 其他本地分支 → 远端分支；`HEAD` 单独渲染并占一个名额。
- **上限**：行内最多 3 个徽章（含 `HEAD`），其余折叠为 `+N` 按钮，不再静默裁切。
- **`+N` 交互**：hover / focus / click 打开 portal 弹层，逐行列出被折叠的 ref 及类型
  （Local branch / Remote branch / Tag）；外部点击或 Escape 关闭；按钮带
  `aria-label`，键盘可达。
- **徽章提示**：每个徽章的 `title` 为 `名称 · 类型`。
- **实现**：`src/components/CommitGraphParts.tsx`（`summarizeRefBadges` + `RefBadges`）、
  `src/styles.css`（`.ref-more` / `.ref-popover`）、`src/i18n.ts`；
  单元测试 `src/components/CommitGraphParts.test.ts`。

实测（1024 宽窗口、详情面板展开）：顶行显示 `HEAD` / `dev` / `main` / `+2`，
弹层列出 `origin/dev`、`origin/main`（Remote branch），无裁切。
代价：ref 仍占行内宽度，窄窗口下主题会被压缩（只显示 `Me...`）。

## 方案 2：独立 BRANCH / TAG 列（备选，未实现）

> Fork 式布局：ref 不再占用提交主题的宽度，而是放进固定宽度的独立列。方案 1
> 保留的 `summarizeRefBadges` 排序/过滤逻辑可以直接复用，只换渲染层。

目标布局（行内）：

```text
[lane 区 graphWidth] [checkbox] [CI] [ref 列 ~140px] [主题 ......] [作者] [hash] [时间]
```

### 实施清单

1. **列容器**：在 `RefBadges` 外包一层固定宽度容器，替换现在的行内平铺：
   - `.graph-refs { flex: 0 0 clamp(96px, 12vw, 160px); min-width: 0; overflow: hidden; }`
   - 容器内只渲染一个 summary chip：`✓ 当前分支 +N`（无当前分支时 `HEAD +N`）
   - chip 文本省略用 `text-overflow: ellipsis`，不再出现半截徽章
2. **数据**：复用 `summarizeRefBadges(refs, hash, currentBranch)`；
   summary 文本取 `visible[0]`（当前分支/HEAD）与 `hidden.length`；
   完整列表在 hover/focus 弹层里展示（弹层可直接复用现有 `.ref-popover` 与
   `KIND_LABEL`）。
3. **交互**：
   - chip hover / focus / click 打开弹层；`Escape`、外部点击关闭；
   - 弹层按类型分组或逐行标注 `Local branch / Remote branch / Tag`；
   - `aria-haspopup="dialog"`、`aria-expanded`、`aria-label` 列出全部 ref 名。
4. **表头（可选但推荐）**：在 `.graph` 顶部加一行与行同 padding 的列头：
   `BRANCH / TAG | GRAPH | COMMIT MESSAGE`，其中 BRANCH/TAG 与 `.graph-refs`
   同宽，GRAPH 从 `graphWidth` 开始，避免列错位。
5. **响应式**：宽度 < 900px 时把 ref 列压到 `96px`，只显示 `+N` + 当前分支
   首字母；< 700px 时可隐藏列（ref 仍可从详情面板/侧栏查看）。
6. **测试**：
   - 复用并扩展 `CommitGraphParts.test.ts` 的 summary 用例；
   - 新增 jsdom 用例：6 个 ref 时 summary 文本为 `dev +3`，弹层列出 5 个 hidden；
   - 断言 `.graph-refs` 的 `clientWidth` 不随 ref 数量变化。

### 切换步骤（从方案 1 到方案 2）

1. `CommitGraphParts.tsx`：把 `RefBadges` 的平铺渲染换成 summary chip + 弹层
   （保留 `summarizeRefBadges`、`KIND_LABEL`、portal 逻辑）。
2. `styles.css`：新增 `.graph-refs`，删除/停用 `.ref-badges` 的行内 flex 规则；
   `.ref-popover` 原样复用。
3. `CommitGraph.tsx`：`RefBadges` 外层加 `.graph-refs` 容器（不改数据流）。
4. 可选：加表头行；跑 `npm run lint && npm test && npm run build`，浏览器 1024
   宽核对主题不再被压缩。

### 验收标准

- 一行 6 个 ref 时，主题区域宽度与无 ref 时一致（±8px）；
- 任何窗口宽度下不出现半截徽章；
- 弹层能完整列出所有 ref 及类型，键盘可操作；
- 现有右键菜单、批量选择、CI 点位置不受影响。

### 代价与风险

- 固定列会占用 graph 车道右侧空间；极窄窗口需要降级为隐藏列。
- 表头行与 lane 的 `graphWidth` 必须同步，否则列头会错位。
- 改动集中在渲染层，服务端 `refs` 数据与方案 1 完全一致，不需要迁移。

## 修复记录：annotated tag 未剥离（2026-11-29）

现象：方案 1 上线后仍看不到 tag 徽章。根因不在前端：annotated tag 的
`git for-each-ref %(objectname)` 返回的是 **tag 对象**（如 v0.3.21 = `3b339da`），
而提交行用的是剥离后的 commit（`19868ac`），`ref.hash === commit.hash` 永不成立。
轻量 tag 不受影响，所以此前没有暴露。

修复：refs 查询增加 `%(*objectname)`，`parseRefs` 对 `type === 'tag'` 且存在剥离值时
使用 commit hash。影响的不只是徽章，按 tag 检出也会落到正确提交。
验证：`/api/refs` 返回 `v0.3.21 -> 19868ac`；图中 `chore(release): 0.3.21` 行显示
黄色 `v0.3.21` 徽章。

## 已知限制

- 徽章只为**已加载的提交页**渲染（默认 200 条）；tag 指向更早提交时不会出现在当前
  图里，需要 Load more 或后续做 tag 定位。
