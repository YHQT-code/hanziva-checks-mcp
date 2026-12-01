# HANZIVA Checks MCP

Run StoryGraph and BundleDiff checks from an MCP client. The server uses stdio and runs on your machine. The client passes story or manifest text to each tool call. The server does not read your project files, modify them, or send the inputs over the network.

- **Check interactive fiction.** Find missing destinations, unreachable passages, and branches with no reachable ending in StoryGraph JSON or static Twee.
- **Check a delivery.** Compare the SHA-256 entries in two FileLedger manifests. Get a count of added, removed, modified, and unchanged files. Request individual rows when you need more detail.

## Connect an MCP client

Use Node.js 24 or later and npm. Install the pinned GitHub Release package:

```sh
npm install --global --ignore-scripts https://github.com/YHQT-code/hanziva-checks-mcp/releases/download/v0.1.0/hanziva-checks-mcp-0.1.0.tgz
```

The client must launch `hanziva-checks-mcp` over stdio. In clients that use the `mcpServers` configuration, add this entry:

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

If the client has a different PATH from your terminal, set `command` to the absolute path of the installed executable. Codex CLI users can add the same command with `codex mcp add hanziva-checks -- hanziva-checks-mcp`. Use the [VS Code install link](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522hanziva-checks%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522--yes%2522%252C%2522--ignore-scripts%2522%252C%2522--package%253Dhttps%253A%252F%252Fgithub.com%252FYHQT-code%252Fhanziva-checks-mcp%252Freleases%252Fdownload%252Fv0.1.0%252Fhanziva-checks-mcp-0.1.0.tgz%2522%252C%2522hanziva-checks-mcp%2522%255D%257D) to review a configuration that runs the same pinned package through npx. For manual VS Code configuration, use `servers` as the top-level key and set `type` to `stdio`. [VS Code MCP configuration](https://code.visualstudio.com/docs/agent-customization/mcp-servers)

For clients that support MCP bundles, download [hanziva-checks-mcp-0.1.0.mcpb](https://github.com/YHQT-code/hanziva-checks-mcp/releases/download/v0.1.0/hanziva-checks-mcp-0.1.0.mcpb) and open it with the client's bundle installer. The bundle includes its JavaScript dependencies. The client needs to launch it with Node.js 24 or later.

## Try both checks

The following examples use public synthetic data. If your MCP client also uses a hosted model, its own data-handling settings apply to the source text you share with it.

1. For `storygraph_check`, use `format: "twee"` and pass the text of [Waiting room](https://raw.githubusercontent.com/YHQT-code/hanziva-storygraph/npm-v0.1.0/guides/waiting-room.twee) as `source`. The check reports passages with no reachable ending. [StoryGraph walkthrough](https://yhqt-code.github.io/hanziva-storygraph/guides/twee.html)
2. For `bundlediff_compare`, pass the text of the [before manifest](https://raw.githubusercontent.com/YHQT-code/hanziva-bundlediff/npm-v0.1.0/examples/before.json) as `before` and the [after manifest](https://raw.githubusercontent.com/YHQT-code/hanziva-bundlediff/npm-v0.1.0/examples/after.json) as `after`. The sample expects one file in each change category. Set `includePaths: true` and `limit: 2` to inspect two change rows. [BundleDiff walkthrough](https://yhqt-code.github.io/hanziva-bundlediff/guides/same-size.html)

## Tool inputs and results

| Tool | Inputs | Results |
| --- | --- | --- |
| `storygraph_check` | `source` and optional `format` (`json` by default or `twee`). | A validity flag, diagnostics, the total diagnostic count, and a truncation flag. |
| `bundlediff_compare` | `before`, `after`, optional `includePaths` (default `false`), and optional `limit` (default 25, maximum 100). | Four change counters. With path details enabled, returns bounded rows, the total row count, and a truncation flag. |

Inputs are limited to 256 KiB (UTF-8) per text field. Manifest paths are limited to 4,096 UTF-8 bytes and 64 components. Use the standalone [StoryGraph CLI](https://github.com/YHQT-code/hanziva-storygraph#check-a-story-from-a-node-terminal) or [BundleDiff CLI](https://github.com/YHQT-code/hanziva-bundlediff#compare-manifests-from-a-terminal) for larger files. This server supports static Twee links. Twee macros and JavaScript can create links at runtime that require testing in a story player.

## Develop locally

```sh
npm ci --ignore-scripts
npm test
```

The integration test starts the stdio server with the official MCP client SDK. This project reuses the published [StoryGraph](https://github.com/YHQT-code/hanziva-storygraph/releases/tag/npm-v0.1.0) and [BundleDiff](https://github.com/YHQT-code/hanziva-bundlediff/releases/tag/npm-v0.1.0) engines.

To build the MCPB from the source checkout, stage production dependencies and pack with the pinned [MCPB CLI](https://github.com/modelcontextprotocol/mcpb/blob/main/CLI.md).

```sh
stage="$(mktemp -d)"
cp -R package.json package-lock.json manifest.json .mcpbignore LICENSE README.md src "$stage/"
(cd "$stage" && npm ci --omit=dev --ignore-scripts)
npm exec --yes --ignore-scripts --package=@anthropic-ai/mcpb@2.1.2 -- \
  mcpb pack "$stage" "$PWD/hanziva-checks-mcp-0.1.0.mcpb"
```

## 中文

HANZIVA Checks MCP 在本机通过 stdio 运行。它可以检查静态 Twee 或 StoryGraph JSON 的分支和结局，也可以比较两份 FileLedger 文件清单。清单比较默认仅返回四类计数。要查看文件路径，可显式设置 `includePaths: true`，并通过 `limit` 限定明细条数。安装需要 Node.js 24 或更高版本。 [公开发行包](https://github.com/YHQT-code/hanziva-checks-mcp/releases/tag/v0.1.0)
