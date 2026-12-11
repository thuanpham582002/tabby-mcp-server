import { Injectable } from '@angular/core';

import { ExecToolCategory } from '../tools/terminal';

import express, { NextFunction, Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { z } from 'zod';
import { IncomingMessage, ServerResponse } from 'http';
import { ConfigService } from 'tabby-core';
import * as http from 'http';
import { McpLoggerService } from './mcpLogger.service';
import {
  LOOPBACK_HOST,
  extractToken,
  generateAuthToken,
  isLoopbackHost,
  isLoopbackOrigin,
  tokensMatch,
} from './mcpAuth';

interface Session {
  transport: SSEServerTransport;
  // Token the /sse request authenticated with; undefined if auth was off.
  token?: string;
}

function sendRpcError(res: Response, status: number, code: number, message: string): void {
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
}

function listenOn(server: http.Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

/**
 * The main MCP server service for Tabby
 * Combines both MCP and HTTP server functionality
 */
@Injectable({ providedIn: 'root' })
export class McpService {
  private sessions = new Map<string, Session>();
  private app: express.Application;
  private servers: http.Server[] = [];
  // Set at start: true in localhost mode. Enables the Host-header check and
  // allows auth to be turned off.
  private localOnly = true;
  private readonly KEEPALIVE_INTERVAL_MS = 15000;

  constructor(
    public config: ConfigService,
    private execToolCategory: ExecToolCategory,
    private logger: McpLoggerService
  ) {
    this.configureExpress();
  }

  /**
   * A fresh MCP server with every tool registered. Each connection needs its
   * own: an McpServer serves one transport at a time.
   */
  private createMcpServer(): McpServer {
    const server = new McpServer({
      name: "Tabby",
      version: "1.0.0"
    });
    this.execToolCategory.mcpTools.forEach(tool => server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: (tool.schema || {}) as z.ZodRawShape },
      async (args, extra) => tool.handler(args, extra)
    ));
    // Mostly dropped connections and malformed requests, so not error level.
    server.server.onerror = (err) => this.logger.warn('MCP server error:', err);
    return server;
  }

  /**
   * Write an SSE comment every interval while res is an open stream (/sse, or
   * a /mcp response while its tool runs), until it closes. Keeps idle
   * proxies/NAT from reaping the stream. See issue #8.
   */
  private keepAlive(res: Response): void {
    const timer = setInterval(() => {
      if (res.headersSent && !res.writableEnded && !res.destroyed) {
        res.write(": ping\n\n");
      }
    }, this.KEEPALIVE_INTERVAL_MS);
    res.on("close", () => clearInterval(timer));
  }

  /**
   * Configure Express server
   */
  private configureExpress(): void {
    this.app = express();
    // this.app.use(cors());
    // DO NOT ENABLE express.json() - MCP server handles JSON parsing 
    // IT WILL CAUSE PROBLEMS : MCP: Failed to reload client: Error POSTing to endpoint (HTTP 400): InternalServerError: stream is not readable
    // this.app.use(express.json());

    this.app.use(this.checkHostHeader);

    // Routes registered before requireAuth are not token-checked.
    this.app.get('/health', (_, res) => {
      res.status(200).send('OK');
    });

    // The SDK builds this URL itself (`/messages?sessionId=`), so a ?token= is not
    // carried over. The sessionId, handed out only over /sse, is the credential.
    this.app.post("/messages", async (req: Request, res: Response) => {
      const sessionId = req.query.sessionId;
      const session = typeof sessionId === 'string' ? this.sessions.get(sessionId) : undefined;
      if (!session) {
        res.status(400).send('No transport found for sessionId');
        return;
      }
      if (!this.isSessionAuthorized(session)) {
        this.logger.warn(`Closing session ${sessionId}: auth token changed or auth re-enabled`);
        session.transport.close();
        res.status(401).send('Unauthorized');
        return;
      }
      this.logger.info(`Received message for sessionId ${sessionId}`);
      await session.transport.handlePostMessage(req, res);
    });

    this.app.use(this.requireAuth);

    // Streamable HTTP, stateless: every POST gets its own server and transport,
    // and the result comes back on the response stream of that POST.
    this.app.post("/mcp", async (req: Request, res: Response) => {
      const server = this.createMcpServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => server.close());
      this.keepAlive(res);
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
      } catch (err) {
        this.logger.error('Error handling /mcp request:', err);
        if (res.headersSent) {
          res.destroy();
        } else {
          sendRpcError(res, 500, ErrorCode.InternalError, "Internal server error");
        }
      }
    });

    // Stateless mode has no server-initiated stream or session to delete.
    this.app.all("/mcp", (_, res) => {
      // -32000 (generic server error) is what the SDK itself sends for this.
      sendRpcError(res.set('Allow', 'POST'), 405, -32000, "Method not allowed");
    });

    // Legacy SSE transport, kept for clients without Streamable HTTP support.
    this.app.get("/sse", async (req: Request, res: Response) => {
      const transport = new SSEServerTransport(
        "/messages",
        res as unknown as ServerResponse<IncomingMessage>,
      );
      const sessionId = transport.sessionId;
      this.sessions.set(sessionId, { transport, token: res.locals.authToken });
      this.logger.info(`SSE connection opened for sessionId ${sessionId}`);

      res.on("close", () => {
        this.sessions.delete(sessionId);
        this.logger.info(`SSE connection closed for sessionId ${sessionId}`);
      });
      res.on("error", (err) => this.logger.error(`SSE connection error for sessionId ${sessionId}:`, err));
      this.keepAlive(res);

      try {
        await this.createMcpServer().connect(transport);
      } catch (err) {
        this.logger.error(`Failed to start SSE session ${sessionId}:`, err);
        res.end();
      }
    });

    // Configure API endpoints for tool access via HTTP
    this.configureToolEndpoints();
  }

  /**
   * In localhost mode, only accept loopback Host headers (blocks DNS rebinding).
   */
  private checkHostHeader = (req: Request, res: Response, next: NextFunction): void => {
    if (this.localOnly && !isLoopbackHost(req.hostname)) {
      this.logger.warn(`Rejected request with Host header: ${req.headers.host}`);
      res.status(403).send('Forbidden');
      return;
    }
    next();
  };

  private isAuthDisabled(): boolean {
    return this.config.store.mcp.authEnabled === false && this.localOnly;
  }

  /**
   * Token check for every route registered after it. Reads config per request,
   * so token and auth changes apply without a restart. With auth off, only
   * requests without a foreign Origin pass, so other websites cannot get in.
   */
  private requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const token = this.config.store.mcp.authToken;
    if (tokensMatch(extractToken(req), token)) {
      res.locals.authToken = token;
      next();
      return;
    }
    if (this.isAuthDisabled() && isLoopbackOrigin(req.headers.origin)) {
      next();
      return;
    }
    this.logger.warn(`Rejected unauthenticated request to ${req.path}`);
    res.status(401).set('WWW-Authenticate', 'Bearer').send('Unauthorized');
  };

  /**
   * A session stays valid only while the token it opened with is current, or
   * auth is off. Covers changes from any source (settings, config file, sync).
   */
  private isSessionAuthorized(session: Session): boolean {
    return this.isAuthDisabled() || tokensMatch(session.token, this.config.store.mcp.authToken);
  }

  /**
   * Return the auth token, generating and saving one if none exists yet.
   */
  public ensureAuthToken(): string {
    return this.config.store.mcp.authToken || this.regenerateAuthToken();
  }

  /**
   * Replace the auth token. Sessions opened with the old one stop working.
   */
  public regenerateAuthToken(): string {
    const token = generateAuthToken();
    this.config.store.mcp.authToken = token;
    this.config.save();
    return token;
  }

  /**
   * Configure API endpoints for tool access via HTTP
   */
  private configureToolEndpoints(): void {
    console.log('Configuring tool endpoints...');
    // Add API endpoints for each tool for direct HTTP access
    this.execToolCategory.mcpTools.forEach(tool => {
      console.log(`Configuring endpoint for tool: ${tool.name}`);
      this.app.post(`/api/tool/${tool.name}`, express.json(), async (req: Request, res: Response) => {
        try {
          // Explicitly cast the body to any to match the handler's expected parameter type
          const params: any = req.body;
          this.logger.info(`Executing tool ${tool.name} with params: ${JSON.stringify(params)}`);  
          const result = await tool.handler(params, {});
          res.json(result);
        } catch (error) {
          this.logger.error(`Error executing tool ${tool.name}:`, error);
          res.status(500).json({ error: error.message });
        }
      });
    });
  }

  /**
   * Initialize the MCP service
   */
  public async initialize(port: number, host: string = LOOPBACK_HOST): Promise<void> {
    // A second set of listeners would orphan the first (stop() could not close it).
    if (this.servers.length) {
      this.logger.info('[MCP Service] Already running');
      return;
    }
    this.ensureAuthToken();
    this.localOnly = isLoopbackHost(host);
    // `localhost` may resolve to IPv4 or IPv6 first, so localhost mode listens on
    // both. Only the first address is required.
    const addresses = this.localOnly ? [LOOPBACK_HOST, '::1'] : [host];

    const servers = addresses.map(() => {
      const server = http.createServer(this.app);
      server.on('error', (err) => this.logger.error('[MCP Service] MCP server error:', err));
      return server;
    });
    this.servers = servers;

    const results = await Promise.allSettled(
      servers.map((server, i) => listenOn(server, port, addresses[i]))
    );
    if (results[0].status === 'rejected') {
      await this.stop();
      throw results[0].reason;
    }
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        this.logger.warn(`[MCP Service] Not listening on ${addresses[i]}:${port}: ${result.reason?.message}`);
        this.servers = this.servers.filter(server => server !== servers[i]);
      } else {
        this.logger.info(`[MCP Service] MCP server listening on ${addresses[i]}:${port}`);
      }
    });
    if (!this.localOnly) {
      this.logger.warn('[MCP Service] Listening on all interfaces; auth token is always required');
    }
  }

  /**
   * Start the MCP server
   * This is a convenience method for the UI
   */
  public async startServer(port: number, host = '127.0.0.1'): Promise<void> {
    return this.initialize(port, host);
  }

  /**
   * Stop the MCP service
   */
  public async stop(): Promise<void> {
    if (!this.servers.length) {
      this.logger.info('[MCP Service] Not running');
      return;
    }

    try {
      this.sessions.forEach(session => session.transport.close());
      this.sessions.clear();

      // Drop open connections too, so none outlive this bind (a restart may use
      // a different listen address and auth policy).
      const servers = this.servers;
      this.servers = [];
      await Promise.all(servers.map(server => new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      })));

      this.logger.info('[MCP Service] MCP server stopped');
    } catch (err) {
      this.logger.error('[MCP Service] Failed to stop MCP server:', err);
      throw err;
    }
  }

  /**
   * Stop the MCP server
   * This is a convenience method for the UI
   */
  public async stopServer(): Promise<void> {
    return this.stop();
  }

  /**
   * Check if the MCP server is running
   * @returns true if the server is running, false otherwise
   */
  public isServerRunning(): boolean {
    return this.servers.some(server => server.listening);
  }
}

// Export types for tools
export * from '../type/types';
