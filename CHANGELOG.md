# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Streamable HTTP transport at `/mcp` (stateless, recommended). A dropped connection now fails that one call instead of hanging the client; the command itself keeps running in Tabby. `/sse` stays available for older clients.

### Fixed
- Each client connection now gets its own MCP server instance. Before, with several SSE clients connected, every tool result went to the client that connected last, and was lost once that client disconnected.

### Changed
- Upgraded `@modelcontextprotocol/sdk` to 1.22.0. Later versions need TypeScript 5, which Tabby's Angular 15 build does not use.

### Security
- Added bearer token authentication for every route except `/health`. A token is generated on first start and can be shown, copied or regenerated in settings. `?token=` is accepted for clients that cannot send headers. `/messages` is authorized by its SSE session, which stops working once its token is regenerated or auth is re-enabled.
- Auth can be turned off only while `listenHost` is a loopback address; on any other address the token is always required.
- In localhost mode, requests with a non-loopback `Host` header are rejected, which blocks DNS rebinding. With auth turned off, requests with a non-loopback `Origin` header are rejected too, which blocks other websites.
- Localhost mode also listens on `[::1]`, so `localhost` URLs work when they resolve to IPv6.
- Stopping the server now closes open connections, and starting it while it is already running is a no-op.

### Breaking
- Existing MCP client configs must add `Authorization: Bearer <token>` (or `?token=<token>`).

## [1.1.0] - 2026-10-08

### Added
- Configurable MCP server listen address for network access.

## [1.0.3] - 2026-06-01

### Changed
- Merged PR #9 from wolgy/fix/sse-heartbeat — adds SSE heartbeat keep-alive and dead-connection cleanup to prevent proxy/NAT timeouts.

## [1.0.2] - 2026-06-01

### Changed
- Promoted the plugin to the first stable npm release available for publishing.
- Refreshed README with production-focused setup and SSE client examples.
- Simplified command boundary markers to a compact tmux-mcp-style protocol.

### Fixed
- Fixed no-argument MCP tool registration for `get_ssh_session_list`.
- Pinned MCP/Zod dependencies for compatibility with Tabby's TypeScript build toolchain.
- Made Docker builds more reliable by skipping unnecessary Electron binary downloads.

## [0.0.2] - 2025-06-27

### Added
- Pair Programming Mode with confirmation dialog
- Command History tracking and management
- Command Output Storage with pagination support
- STDIO bridge for connecting to MCP server

### Fixed
- JSON syntax errors in README examples
- Terminal buffer retrieval for long outputs
- Command execution feedback mechanism

## [0.0.1] - 2025-04-12

### Added
- Initial release of Tabby-MCP
- MCP server implementation for Tabby terminal
- Terminal control capabilities for AI assistants
- SSH session management tools
- Terminal buffer access functionality
- Command execution and abortion tools
- Configuration options for MCP servers