# 工坊口述资料取证台

用离线规则给中文口述记录划分发言、查找工艺术语、辨别局部语气和引述主体，然后按原话检索、核对和整理归档材料。词表和样本面向资料整理演示，采用合成数据及有限的简繁归一表。

## 运行

Node.js 22.16 及以上。开发依赖已锁定。依赖准备好后运行：

```sh
npm test
npm run build
npm run acceptance
```

运行验收会处理两份合成记录，从原文验证「壓邊」的义项、归属和字符区间，检查否定检索，再以人工核对的证据签出引用卡和档案包。输出 JSON。可以在命令结尾用 `--out result.json` 原子写入文件。

## 输入

- 词表是 `{version, senses}`。每个义项有 `id,label,kind,forms,positive,negative,collections`。支持词或反向词为空时使用空列表。资料组参与候选排序。
- 转录是 `{id,title,collection,locale,turns}`，每轮为 `{id,speaker,body}`。原文偏移用 UTF-16 码元，范围左闭右开。保留原文，规范化用于查词和检索。
- 资料集是 `{label,sources,reviews}`，其中 `sources` 含上述转录，`reviews` 可省略或使用 `[{source,items}]`。复核条目绑定 edition、turn、mention 和原 span，指定 `operation,value,reviewer,reason`，另有唯一 id。后一次修改同一事项时引用 `supersedes`。动作包括 bind、exclude、assertion、attribution。
- 标签分类为 material、process、motif、tool、product。归属区分本人、转述及未确定。断言区分肯定、否定、未定和问句，供检索与引用分别判断。

## 办理命令

以下命令都用 `node dist/src/cli.js` 启动。词表、资料、查询及其他条件使用 JSON 文件。

| 操作 | 参数 |
|---|---|
| annotate、audit | 词表文件 单份转录文件 |
| compare、change-report | 词表 旧转录 新转录。change-report 后面加复查条件文件 |
| catalog、receipt | 词表 资料集 |
| inventory-changes | 词表 资料集 旧目录收据 |
| search、concordance、evidence-board、term-cases | 词表 资料集 条件 |
| glossary-report、coverage | 词表 资料集，可附筛选条件 |
| relations、review-queue | 词表 资料集 资料编号 |
| review-report | 词表 资料集 资料编号，可附分页条件 |
| neighbors、occurrences | 词表 资料集 资料编号 发言编号。occurrences 另需词形 |
| proof、bundle、verify-bundle、metrics | 词表 资料集 资料编号 条件 |
| release-preview、release | 词表 资料集 条件 |
| verify-release | 已输出的档案包 |
| collisions | 词表 逐行转录的 JSONL 文件 |

检索条件可用字符串，或提供 `caption`、`collections`、`senses`、`voice`、`modes`、`attribution`、`max`。引号内为完整词组，前置减号排除该词组。默认只查肯定的意见，歧义、无归属和人工排除项不进入索引。排序根据发言中的词、词组和原话类型给分，结果返回原句、命中位置、实际被引人和当前复核记录。

核准引用卡时传 `edition,title,citations,relations`。citations 列出 turn 和 claim，relations 引用同版关系；关系两端必须同时在卡上。发档范围由 audience、collections、maxPending 和 allowReported 决定，先预览，再用 `{scope,digest}` 核准。归档摘要用于检测内容变化。

评估材料包含 edition、逐条金标 rows 和可选 queries。rows 用 turn、span 和 outcome 指定 tag 或 ignore，tag 可另给 sense、mode 和 voice。查询测试用 id、slice、input、expected、forbid 描述期望检索 ID；无适用样本的指标返回 null。版本变化报告展示待确认位置，并将原资料与人工决定的指纹一并标出。
