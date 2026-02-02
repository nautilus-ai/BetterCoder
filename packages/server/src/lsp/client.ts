/**
 * Base LSP Client - Abstract base class for language server clients
 */

import { EventEmitter } from 'events';
import { ChildProcess } from 'child_process';

export interface LSPRequest {
  id: number;
  method: string;
  params: unknown;
}

export interface LSPResponse {
  id: number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  uri: string;
  range: Range;
}

export interface Diagnostic {
  range: Range;
  severity: number; // 1=Error, 2=Warning, 3=Info, 4=Hint
  message: string;
  source?: string;
  code?: string | number;
}

export abstract class LSPClient extends EventEmitter {
  protected process: ChildProcess | null = null;
  protected rootPath: string;
  protected requestId = 0;
  protected pendingRequests: Map<number, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }> = new Map();
  protected isInitialized = false;
  protected buffer = '';

  constructor(rootPath: string) {
    super();
    this.rootPath = rootPath;
  }

  /**
   * Start the LSP server
   */
  abstract start(): Promise<void>;

  /**
   * Stop the LSP server
   */
  async stop(): Promise<void> {
    if (this.process) {
      this.process.kill();
      this.process = null;
      this.isInitialized = false;
    }
  }

  /**
   * Get process ID
   */
  getPid(): number | undefined {
    return this.process?.pid;
  }

  /**
   * Check if server is healthy
   */
  async checkHealth(): Promise<boolean> {
    if (!this.process || !this.isInitialized) {
      return false;
    }

    // Simple health check: server process is running
    return this.process.exitCode === null;
  }

  /**
   * Send a request to the LSP server
   */
  protected async sendRequest(method: string, params: unknown): Promise<unknown> {
    if (!this.isInitialized) {
      throw new Error('LSP server not initialized');
    }

    const id = ++this.requestId;
    const request: LSPRequest = { id, method, params };

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });

      const message = JSON.stringify(request);
      const content = `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`;

      this.process?.stdin?.write(content, (error) => {
        if (error) {
          this.pendingRequests.delete(id);
          reject(error);
        }
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error(`Request timeout: ${method}`));
        }
      }, 10000);
    });
  }

  /**
   * Send a notification (no response expected)
   */
  protected sendNotification(method: string, params: unknown): void {
    const notification = { method, params };
    const message = JSON.stringify(notification);
    const content = `Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`;
    this.process?.stdin?.write(content);
  }

  /**
   * Handle data from LSP server
   */
  protected handleData(data: Buffer): void {
    this.buffer += data.toString();

    while (true) {
      // Parse Content-Length header
      const headerMatch = this.buffer.match(/Content-Length: (\d+)\r\n/);
      if (!headerMatch) break;

      const contentLength = parseInt(headerMatch[1], 10);
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const messageStart = headerEnd + 4;
      const messageEnd = messageStart + contentLength;

      if (this.buffer.length < messageEnd) break;

      // Extract message
      const messageText = this.buffer.substring(messageStart, messageEnd);
      this.buffer = this.buffer.substring(messageEnd);

      try {
        const message = JSON.parse(messageText);
        this.handleMessage(message);
      } catch (error) {
        console.error('Failed to parse LSP message:', error);
      }
    }
  }

  /**
   * Handle a parsed message from LSP server
   */
  protected handleMessage(message: unknown): void {
    const msg = message as LSPResponse & { method?: string };

    // Response to a request
    if ('id' in msg && typeof msg.id === 'number') {
      const pending = this.pendingRequests.get(msg.id);
      if (pending) {
        this.pendingRequests.delete(msg.id);

        if (msg.error) {
          pending.reject(new Error(msg.error.message));
        } else {
          pending.resolve(msg.result);
        }
      }
    }
    // Notification from server
    else if (msg.method) {
      this.emit('notification', msg);

      // Handle specific notifications
      if (msg.method === 'textDocument/publishDiagnostics') {
        this.emit('diagnostics', (msg as any).params);
      }
    }
  }

  /**
   * Initialize the LSP server
   */
  protected async initialize(): Promise<void> {
    const initParams = {
      processId: process.pid,
      rootUri: `file://${this.rootPath}`,
      capabilities: {
        textDocument: {
          completion: { completionItem: { snippetSupport: false } },
          hover: { contentFormat: ['plaintext', 'markdown'] },
          signatureHelp: {},
          definition: { linkSupport: false },
          references: {},
          documentHighlight: {},
          documentSymbol: {},
          codeAction: {},
          codeLens: {},
          formatting: {},
          rangeFormatting: {},
          rename: {},
        },
        workspace: {
          applyEdit: false,
          workspaceEdit: { documentChanges: false },
        },
      },
    };

    await this.sendRequest('initialize', initParams);
    this.sendNotification('initialized', {});
    this.isInitialized = true;
  }

  /**
   * Go to definition
   */
  async gotoDefinition(uri: string, position: Position): Promise<Location[]> {
    const result = await this.sendRequest('textDocument/definition', {
      textDocument: { uri },
      position,
    });

    if (!result) return [];

    // Result can be Location, Location[], or null
    if (Array.isArray(result)) {
      return result as Location[];
    } else if (result) {
      return [result as Location];
    }

    return [];
  }

  /**
   * Get hover information
   */
  async hover(uri: string, position: Position): Promise<string | null> {
    const result = await this.sendRequest('textDocument/hover', {
      textDocument: { uri },
      position,
    }) as { contents: unknown } | null;

    if (!result || !result.contents) return null;

    // Contents can be string, MarkedString, or array
    const contents = result.contents;
    if (typeof contents === 'string') {
      return contents;
    } else if (Array.isArray(contents)) {
      return contents.map((c) => (typeof c === 'string' ? c : c.value)).join('\n');
    } else if (typeof contents === 'object' && 'value' in contents) {
      return (contents as { value: string }).value;
    }

    return null;
  }

  /**
   * Find references
   */
  async findReferences(uri: string, position: Position): Promise<Location[]> {
    const result = await this.sendRequest('textDocument/references', {
      textDocument: { uri },
      position,
      context: { includeDeclaration: true },
    });

    if (!result || !Array.isArray(result)) return [];

    return result as Location[];
  }
}
