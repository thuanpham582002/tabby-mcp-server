import { Injectable } from '@angular/core';
import { ConfigProvider } from 'tabby-core';
import { LOOPBACK_HOST } from './mcpAuth';

/**
 * Provider for MCP module configuration defaults
 */
@Injectable()
export class McpConfigProvider extends ConfigProvider {
  /**
   * Default configuration values
   */
  defaults = {
    mcp: {
      startOnBoot: true,
      enabled: true,
      port: 3001,
      // Bind address. Loopback (127.0.0.1, also [::1]) = this machine only;
      // anything else (e.g. 0.0.0.0, ::) exposes the server to the network.
      listenHost: LOOPBACK_HOST,
      // Require a bearer token. Ignored (always required) unless listening on loopback.
      authEnabled: true,
      // Generated on first server start
      authToken: '',
      serverUrl: 'http://localhost:3001',
      enableDebugLogging: true,
      pairProgrammingMode: {
        enabled: false,
        autoFocusTerminal: true,
        showConfirmationDialog: true,
        showResultDialog: true
      }
    },
    hotkeys: {
      'mcp-abort-command': [
        'Ctrl-Shift-C',  // Sử dụng Ctrl-Shift-C để tránh conflict với Ctrl-C thông thường
      ],
    },
  };

  /**
   * Platform-specific defaults
   */
  platformDefaults = { };
}