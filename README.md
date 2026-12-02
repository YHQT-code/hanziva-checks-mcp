# HANZIVA Checks MCP

Check branching stories, compare file manifests, and audit CSV joins from an MCP client. The server uses stdio and processes the text you supply locally.

- **Check interactive fiction.** Find missing destinations, unreachable passages, and branches with no reachable ending in StoryGraph JSON or static Twee.
- **Check a delivery.** Compare the SHA-256 entries in two FileLedger manifests. Get a count of added, removed, modified, and unchanged files. Request individual rows when you need more detail.
- **Audit a CSV join.** Estimate how many rows a join will produce and spot duplicate keys that multiply its matches.

## Install as an editor plugin

Use this public GitHub repository to install the plugin. It launches the pinned HANZIVA Checks v0.2.0 package locally over stdio using `npx --ignore-scripts`. It needs Node.js 24 or later and npm on the client's `PATH`. First launch can download the package and its dependencies. [Pinned release](https://github.com/YHQT-code/hanziva-checks-mcp/releases/tag/v0.2.0)

### Claude Code

```sh
claude plugin marketplace add YHQT-code/hanziva-checks-mcp
claude plugin install hanziva-checks@hanziva-labs
claude plugin list
```

### GitHub Copilot CLI

```sh
copilot plugin marketplace add YHQT-code/hanziva-checks-mcp
copilot plugin install hanziva-checks@hanziva-labs
copilot plugin list
```

### Codex CLI

Use this path when `codex plugin marketplace --help` is available in your version. The direct `codex mcp add` setup is documented below.

```sh
codex plugin marketplace add YHQT-code/hanziva-checks-mcp
codex plugin add hanziva-checks@hanziva-labs
codex plugin list --marketplace hanziva-labs
```

### Antigravity CLI

```sh
agy plugin install https://github.com/YHQT-code/hanziva-checks-mcp
agy plugin list
```

Antigravity loads the server as `hanziva-checks_local`. [Manage Antigravity plugins](https://antigravity.google/docs/marketplace?tab=cli)

### Gemini CLI

```sh
gemini extensions install https://github.com/YHQT-code/hanziva-checks-mcp
gemini extensions list
gemini mcp list
```

If Gemini CLI cannot clone the repository, clone it with Git and install the local checkout.

```sh
git clone https://github.com/YHQT-code/hanziva-checks-mcp.git
gemini extensions install ./hanziva-checks-mcp
gemini mcp list
```

Google continues to support model access through Gemini CLI for eligible enterprise licenses and paid API credentials. Google directs personal Gemini Code Assist and Google AI Pro or Ultra users to Antigravity CLI. [Manage Gemini CLI extensions](https://geminicli.com/docs/extensions/reference/#manage-extensions) · [Google's migration announcement](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)

Start a new session after installing. If your client shows an MCP server review, check the command and package URL before approving it.

For marketplace updates and removal, see your client’s documentation. [Claude Code](https://code.claude.com/docs/en/plugins/create-marketplace) · [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/plugins-finding-installing)

## Connect an MCP client

Use Node.js 24 or later and npm to install the pinned GitHub Release package. [Official MCP Registry listing](https://registry.modelcontextprotocol.io/?q=hanziva-checks-mcp)

```sh
npm install --global --ignore-scripts https://github.com/YHQT-code/hanziva-checks-mcp/releases/download/v0.2.0/hanziva-checks-mcp-0.2.0.tgz
```

The client must launch `hanziva-checks-mcp` over stdio. In clients that use `mcpServers`, add this entry.

```json
{
  "mcpServers": {
    "hanziva-checks": {
      "command": "hanziva-checks-mcp",
      "args": []
    }
  }
}
```

If the client has a different PATH from your terminal, set `command` to the absolute path of the installed executable. Codex CLI users can add the same command with `codex mcp add hanziva-checks -- hanziva-checks-mcp`.

The VS Code install link opens a configuration review for the same pinned package through `npx`. For manual VS Code configuration, use `servers` as the top-level key and set `type` to `stdio`. [Open in VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522hanziva-checks%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522--yes%2522%252C%2522--ignore-scripts%2522%252C%2522--package%253Dhttps%253A%252F%252Fgithub.com%252FYHQT-code%252Fhanziva-checks-mcp%252Freleases%252Fdownload%252Fv0.2.0%252Fhanziva-checks-mcp-0.2.0.tgz%2522%252C%2522hanziva-checks-mcp%2522%255D%257D) · [VS Code MCP configuration](https://code.visualstudio.com/docs/agent-customization/mcp-servers)

For clients with MCPB support, download the bundle and open it with the client's bundle installer. It includes the JavaScript dependencies and needs Node.js 24 or later. [Download the MCP bundle](https://github.com/YHQT-code/hanziva-checks-mcp/releases/download/v0.2.0/hanziva-checks-mcp-0.2.0.mcpb)

## Try the checks

The following examples use public synthetic data. If your MCP client also uses a hosted model, its own data-handling settings apply to the source text you share with it.

1. For `storygraph_check`, set `format` to `twee` and pass the Waiting room story text as `source`. The check reports passages with no reachable ending. [Sample story](https://raw.githubusercontent.com/YHQT-code/hanziva-storygraph/npm-v0.1.0/guides/waiting-room.twee) · [StoryGraph walkthrough](https://yhqt-code.github.io/hanziva-storygraph/guides/twee.html)
2. For `bundlediff_compare`, pass the two sample manifests as text using `before` and `after`. The sample expects one file in each change category. Set `includePaths` to `true` and `limit` to `2` to inspect two change rows. [Before manifest](https://raw.githubusercontent.com/YHQT-code/hanziva-bundlediff/npm-v0.1.0/examples/before.json) · [After manifest](https://raw.githubusercontent.com/YHQT-code/hanziva-bundlediff/npm-v0.1.0/examples/after.json) · [BundleDiff walkthrough](https://yhqt-code.github.io/hanziva-bundlediff/guides/same-size.html)

To try a composite CSV join, pass this JSON as the arguments to `csv_join_audit`.

```json
{
  "left": "sku,region\n001,US\n001,US\n002,US\n003,EU\n,US\n",
  "right": "item,market\n001,US\n001,US\n001,US\n002,US\n004,EU\n,US\n",
  "keyPairs": [
    {"left": "sku", "right": "item"},
    {"left": "region", "right": "market"}
  ],
  "includeKeys": true,
  "limit": 2
}
```

The `001` / `US` key contributes six matches from two left rows and three right rows. The report projects 7 inner, 9 left, 9 right, and 11 full outer rows. With `limit: 2`, it displays the first two of four key groups.

## Tool inputs and results

| Tool | Inputs | Results |
| --- | --- | --- |
| `storygraph_check` | `source` and optional `format` (`json` by default or `twee`). | A validity flag, diagnostics, the total diagnostic count, and a truncation flag. |
| `bundlediff_compare` | `before`, `after`, optional `includePaths` (default `false`), and optional `limit` (default 25, maximum 100). | Four change counters. With path details enabled, returns bounded rows, the total row count, and a truncation flag. |
| `csv_join_audit` | `left` and `right` CSV text, one to three `keyPairs` objects with `left` and `right` header names, optional `includeKeys` (default `false`), and optional `limit` (1–100, default 25). | Input and unmatched row counts, distinct key counts, and projected inner, left, right, and full outer join sizes. |

Inputs are limited to 256 KiB (UTF-8) per text field. Manifest paths are limited to 4,096 UTF-8 bytes and 64 components. Use the standalone command-line tools for larger story or manifest files. This server supports static Twee links. Twee macros and JavaScript can create links at runtime that require testing in a story player. [StoryGraph CLI](https://github.com/YHQT-code/hanziva-storygraph#check-a-story-from-a-node-terminal) · [BundleDiff CLI](https://github.com/YHQT-code/hanziva-bundlediff#compare-manifests-from-a-terminal)

### CSV join semantics

Supply comma-delimited CSV with a header row. Pair columns by exact header name and use each column at most once per side. Key cells match as exact, case-sensitive text and preserve leading zeros and surrounding spaces. An empty or whitespace-only key component makes its row unmatched.

The default `hanziva-csv-join-audit/v1` report contains only counts in `rows`, `keys`, and `projected`. `rows` includes each side's blank and unmatched row counts, with blank rows included in unmatched totals. `keys` reports distinct nonblank matched, one-sided, and duplicate keys, including keys repeated on both sides.

Set `includeKeys` to `true` to return key-value previews in `groups`, ordered by matching output rows from most to fewest. Each group includes key values in pair order, the row count on each side, and the number of matching output rows. `totalGroups` counts all distinct nonblank keys across both inputs. `truncated` indicates that some groups are omitted, and `shortenedKeys` indicates that a displayed value was shortened to 160 Unicode code points including the ellipsis.

Each CSV supports up to 20,000 data rows and 100 columns within the per-input byte limit. Use the browser edition for larger CSV files. [DataKit CSV Join Audit](https://yhqt-code.github.io/hanziva-labs/datakit/join/)

## Develop locally

```sh
npm ci --ignore-scripts
npm test
```

The integration test starts the stdio server with the official MCP client SDK. This project reuses the published StoryGraph and BundleDiff engines and the DataKit CSV parser and join logic. [StoryGraph engine](https://github.com/YHQT-code/hanziva-storygraph/releases/tag/npm-v0.1.0) · [BundleDiff engine](https://github.com/YHQT-code/hanziva-bundlediff/releases/tag/npm-v0.1.0) · [DataKit source](https://github.com/YHQT-code/hanziva-labs/tree/csv-join-audit-v0.1.0/datakit)

To build the MCPB from the source checkout, stage production dependencies and pack with the pinned tool. [MCPB CLI documentation](https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md)

```sh
stage="$(mktemp -d)"
cp -R package.json package-lock.json manifest.json .mcpbignore LICENSE README.md src "$stage/"
(cd "$stage" && npm ci --omit=dev --ignore-scripts)
npm exec --yes --ignore-scripts --package=@anthropic-ai/mcpb@2.1.2 -- \
  mcpb pack "$stage" "$PWD/hanziva-checks-mcp-0.2.0.mcpb"
```

## 中文

HANZIVA Checks MCP 在本机通过 stdio 运行，需要 Node.js 24 或更高版本。它可以检查静态 Twee 或 StoryGraph JSON 中的分支和结局，也可以比较两份 FileLedger 文件清单。清单比较默认只返回统计数字，设置 `includePaths: true` 后可查看文件路径。

CSV 合并预检支持为两份 CSV 指定一至三对键列，统计空键、未匹配行和重复键，并预估内连接、左连接、右连接及全外连接的输出行数。默认只返回计数。设置 `includeKeys: true` 后可查看按匹配行数排列的键组，用 `limit` 限定条数。每份 CSV 最多 256 KiB，较大的文件可用浏览器版。 [浏览器版](https://yhqt-code.github.io/hanziva-labs/datakit/join/) · [公开发行包](https://github.com/YHQT-code/hanziva-checks-mcp/releases/tag/v0.2.0)
