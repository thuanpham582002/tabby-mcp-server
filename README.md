# Tabby MCP Server

[![npm version](https://img.shields.io/npm/v/tabby-mcp.svg)](https://www.npmjs.com/package/tabby-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![GitHub issues](https://img.shields.io/github/issues/thuanpham582002/tabby-mcp-server.svg)](https://github.com/thuanpham582002/tabby-mcp-server/issues)
[![GitHub stars](https://img.shields.io/github/stars/thuanpham582002/tabby-mcp-server.svg)](https://github.com/thuanpham582002/tabby-mcp-server/stargazers)

A [Tabby Terminal](https://github.com/Eugeny/tabby) plugin that exposes your active terminal sessions through the [Model Context Protocol (MCP)](https://modelcontextprotocol.io/). It lets MCP-compatible AI clients discover terminal tabs, execute commands, read terminal buffers, and retrieve long command output.

> Tabby stays the terminal UI. Your AI client connects to Tabby through MCP.

## Highlights

- **MCP server inside Tabby** — Streamable HTTP endpoint at `http://localhost:3001/mcp`, plus legacy SSE at `/sse`
- **Terminal session discovery** — list local and SSH-backed Tabby terminal sessions
- **Command execution** — run commands in a selected Tabby terminal tab
- **Robust output capture** — simple marker protocol with exit-code parsing
- **Terminal buffer access** — read visible/history buffer ranges from a tab
- **Long output pagination** — retrieve full command output by `outputId`
- **Pair programming mode** — optional confirmation dialogs and user feedback
- **Docker-based build** — reproducible local plugin builds for Tabby

## Demo

[![Tabby MCP Plugin - AI Terminal Integration Demo](https://img.youtube.com/vi/uFWBGiD4x9c/0.jpg)](https://youtu.be/uFWBGiD4x9c)

## Table of Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Connecting MCP Clients](#connecting-mcp-clients)
  - [Streamable HTTP clients](#streamable-http-clients)
  - [Legacy SSE clients](#legacy-sse-clients)
  - [Claude Code](#claude-code)
  - [Codex / OpenAI Codex CLI](#codex--openai-codex-cli)
- [Tools](#tools)
- [Configuration](#configuration)
- [Development](#development)
- [License](#license)

## Requirements

- Tabby Terminal installed and running
- Docker, for local builds
- macOS for the provided install script path
- An MCP client that supports Streamable HTTP (Claude Code, Cursor, Windsurf, Codex and others) or, for older clients, SSE

## Installation

### Option 1: Tabby Plugin Store

1. Open Tabby
2. Go to **Settings → Plugins**
3. Install **Tabby MCP**
4. Restart Tabby
5. Open **Settings → Plugins → MCP** and confirm the server configuration

### Option 2: Local Docker Build

```bash
git clone https://github.com/thuanpham582002/tabby-mcp-server.git
cd tabby-mcp-server

make build-dist
bash scripts/copy_to_plugin_folder.sh
```

The install script copies the plugin to:

```text
~/Library/Application Support/tabby/plugins/node_modules/tabby-mcp
```

Restart Tabby after installing or updating the plugin.

If your local Tabby installation requires bundled plugin dependencies, build the full package:

```bash
make build-dist-with-deps
bash scripts/copy_to_plugin_folder.sh
```

## Quick Start

1. Start or restart Tabby
2. Open at least one terminal tab
3. Copy the auth token from **Settings → Plugins → MCP → Auth Token** (see [Authentication](#authentication)):

```bash
export TABBY_MCP_TOKEN=<your-token>
```

4. Verify the MCP server is running:

```bash
curl http://localhost:3001/health
# OK
```

5. List Tabby terminal sessions:

```bash
curl -X POST http://localhost:3001/api/tool/get_ssh_session_list \
  -H "Authorization: Bearer $TABBY_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

6. Execute a command in a session:

```bash
curl -X POST http://localhost:3001/api/tool/exec_command \
  -H "Authorization: Bearer $TABBY_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"command":"pwd","tabId":"0"}'
```

## Connecting MCP Clients

Tabby-MCP provides:

```text
MCP endpoint:    http://localhost:3001/mcp   (Streamable HTTP, recommended)
SSE endpoint:    http://localhost:3001/sse   (legacy)
Health endpoint: http://localhost:3001/health
HTTP test API:   http://localhost:3001/api/tool/<tool-name>
```

The Tabby plugin must be running before clients can connect.

### Authentication

The server requires a bearer token on `/mcp`, `/sse` and `/api/tool/*` (`/health` is open). `/messages` is authorized by the session ID that `/sse` hands out, so MCP clients don't need to send the token there; a session stops working once the token it connected with is regenerated, or when auth is turned back on. A random token is generated on first start; copy or regenerate it in **Settings → Plugins → MCP → Auth Token**.

Clients send it as a header:

```text
Authorization: Bearer <token>
```

If your client cannot set headers, append it to the URL instead: `http://localhost:3001/mcp?token=<token>`. The header is safer, because URLs can end up in logs.

By default the server listens on `127.0.0.1` only and rejects requests whose `Host` header is not a loopback name (this blocks DNS rebinding). To allow remote clients, set **Listen Address** (`listenHost`) to `0.0.0.0`, or `::` for IPv4 and IPv6 (see [Configuration](#configuration)); on any non-loopback address the token is always required. You can turn auth off only while listening on localhost. Turning it off lets any local process run commands in your terminals; requests from web pages on other sites (a non-loopback `Origin` header) are still rejected.

The token is stored in plain text in Tabby's config file, and Tabby config sync uploads it along with the rest of your settings. Over all interfaces, traffic is plain HTTP, so anyone who can watch your network traffic can read the token. Use it only on trusted networks, or tunnel the connection (for example `ssh -L 3001:127.0.0.1:3001`).

### Streamable HTTP clients

Use this configuration for clients that support Streamable HTTP:

```json
{
  "mcpServers": {
    "tabby-mcp": {
      "type": "http",
      "url": "http://localhost:3001/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

For Cursor-style clients, place it in the MCP config file, for example:

```text
~/.cursor/mcp.json
```

If a connection drops, the client gets an error for that call instead of
waiting forever (the command keeps running in Tabby).

### Legacy SSE clients

For clients that only support SSE, use `"type": "sse"` and
`http://localhost:3001/sse` in the configuration above. SSE keeps one
long-lived stream open per client and is deprecated in the MCP specification.

### Claude Code

```bash
claude mcp add --transport http tabby-mcp http://localhost:3001/mcp \
  --header "Authorization: Bearer <token>"
```

### Codex / OpenAI Codex CLI

Use the Streamable HTTP configuration supported by your Codex client:

```json
{
  "mcpServers": {
    "tabby-mcp": {
      "type": "http",
      "url": "http://localhost:3001/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

For TOML-based configs, map the same URL and header using your client's Streamable HTTP syntax.

## Tools

| Tool | Description | Parameters |
| --- | --- | --- |
| `get_ssh_session_list` | List available Tabby terminal sessions | none |
| `exec_command` | Execute a shell command in a terminal tab | `command`, `tabId`, `commandExplanation` |
| `get_terminal_buffer` | Read terminal buffer content | `tabId`, `startLine`, `endLine` |
| `get_command_output` | Retrieve full/paginated command output | `outputId`, `startLine`, `maxLines` |

## Configuration

Default plugin configuration:

```json
{
  "mcp": {
    "enabled": true,
    "startOnBoot": true,
    "port": 3001,
    "listenHost": "127.0.0.1",
    "authEnabled": true,
    "authToken": "<generated on first start>",
    "serverUrl": "http://localhost:3001",
    "enableDebugLogging": true,
    "pairProgrammingMode": {
      "enabled": true,
      "showConfirmationDialog": true,
      "autoFocusTerminal": true
    }
  }
}
```

Configure these options in Tabby under **Settings → Plugins → MCP**.

To accept connections from other machines or environments such as WSL, set
`listenHost` to `0.0.0.0` in the MCP settings. This makes the server reachable
over the network; use an address reachable from your MCP client in its server
URL and apply any needed firewall restrictions. Clients must send the auth token
(see [Authentication](#authentication)).

### Pair Programming Mode

Pair Programming Mode adds safety prompts when an AI client executes commands:

- confirmation before command execution
- optional terminal auto-focus
- command rejection with feedback
- command result dialog and history tracking

## Development

Clone and build:

```bash
git clone https://github.com/thuanpham582002/tabby-mcp-server.git
cd tabby-mcp-server
make build-dist
```

Install into local Tabby:

```bash
bash scripts/copy_to_plugin_folder.sh
```

Restart Tabby and verify:

```bash
curl http://localhost:3001/health
```

### Build targets

```bash
make build-dist            # Build dist only
make build-dist-with-deps  # Build dist and copy node_modules
make help                  # Show available targets
```

## License

MIT — see [LICENSE](LICENSE).

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/thuanpham582002">Pham Tien Thuan</a>
</p>
