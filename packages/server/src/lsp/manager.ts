/**
 * LSP Manager - Manages language server lifecycle
 *
 * Handles spawning, health checking, and restarting LSP servers.
 */

import { EventEmitter } from 'events';
import { LSPClient } from './client.js';
import { JavaLSPClient } from './java.js';
import { PythonLSPClient } from './python.js';

export interface LSPServerConfig {
  language: string;
  rootPath: string;
  maxRestarts?: number;
  restartDelay?: number;
  healthCheckInterval?: number;
}

export interface ServerStatus {
  language: string;
  rootPath: string;
  isRunning: boolean;
  restartCount: number;
  lastError?: string;
  lastHealthCheck?: Date;
  pid?: number;
}

export class LSPManager extends EventEmitter {
  private servers: Map<string, LSPClient> = new Map();
  private serverStatus: Map<string, ServerStatus> = new Map();
  private healthCheckIntervals: Map<string, NodeJS.Timeout> = new Map();
  private readonly maxRestarts: number;
  private readonly restartDelay: number;
  private readonly healthCheckInterval: number;

  constructor(
    maxRestarts = 3,
    restartDelay = 5000,
    healthCheckInterval = 30000
  ) {
    super();
    this.maxRestarts = maxRestarts;
    this.restartDelay = restartDelay;
    this.healthCheckInterval = healthCheckInterval;
  }

  /**
   * Get or create an LSP server for a language and workspace
   */
  async getServer(language: string, rootPath: string): Promise<LSPClient> {
    const key = this.getServerKey(language, rootPath);

    // Return existing server if running
    if (this.servers.has(key)) {
      const server = this.servers.get(key)!;
      const status = this.serverStatus.get(key)!;

      if (status.isRunning) {
        return server;
      }

      // Server exists but not running - try to restart
      await this.restartServer(key);
      return this.servers.get(key)!;
    }

    // Create new server
    return await this.createServer({ language, rootPath });
  }

  /**
   * Create and start a new LSP server
   */
  private async createServer(config: LSPServerConfig): Promise<LSPClient> {
    const key = this.getServerKey(config.language, config.rootPath);

    // Create appropriate client based on language
    let client: LSPClient;
    switch (config.language.toLowerCase()) {
      case 'java':
        client = new JavaLSPClient(config.rootPath);
        break;
      case 'python':
        client = new PythonLSPClient(config.rootPath);
        break;
      default:
        throw new Error(`Unsupported language: ${config.language}`);
    }

    // Initialize status
    this.serverStatus.set(key, {
      language: config.language,
      rootPath: config.rootPath,
      isRunning: false,
      restartCount: 0,
    });

    // Set up error handler
    client.on('error', (error) => this.handleServerError(key, error));
    client.on('exit', (code) => this.handleServerExit(key, code));

    // Start the server
    try {
      await client.start();

      const status = this.serverStatus.get(key)!;
      status.isRunning = true;
      status.pid = client.getPid();
      status.lastHealthCheck = new Date();

      this.servers.set(key, client);

      // Start health checks
      this.startHealthCheck(key);

      this.emit('serverStarted', { key, language: config.language, rootPath: config.rootPath });

      return client;
    } catch (error) {
      const status = this.serverStatus.get(key)!;
      status.lastError = error instanceof Error ? error.message : String(error);

      this.emit('serverError', { key, error });

      throw new Error(`Failed to start ${config.language} LSP server: ${status.lastError}`);
    }
  }

  /**
   * Restart a server
   */
  private async restartServer(key: string): Promise<void> {
    const status = this.serverStatus.get(key);
    if (!status) {
      throw new Error(`No status found for server: ${key}`);
    }

    // Check restart limit
    if (status.restartCount >= this.maxRestarts) {
      throw new Error(
        `Server ${key} exceeded max restarts (${this.maxRestarts}). Last error: ${status.lastError}`
      );
    }

    // Stop existing server
    await this.stopServer(key);

    // Wait before restarting
    await new Promise((resolve) => setTimeout(resolve, this.restartDelay));

    // Increment restart counter
    status.restartCount++;

    // Create new server
    await this.createServer({
      language: status.language,
      rootPath: status.rootPath,
    });

    this.emit('serverRestarted', { key, restartCount: status.restartCount });
  }

  /**
   * Stop a server
   */
  async stopServer(key: string): Promise<void> {
    const server = this.servers.get(key);
    const status = this.serverStatus.get(key);

    if (!server || !status) {
      return;
    }

    // Stop health checks
    this.stopHealthCheck(key);

    // Stop the server
    try {
      await server.stop();
    } catch (error) {
      console.error(`Error stopping server ${key}:`, error);
    }

    status.isRunning = false;
    this.servers.delete(key);

    this.emit('serverStopped', { key });
  }

  /**
   * Stop all servers
   */
  async stopAll(): Promise<void> {
    const keys = Array.from(this.servers.keys());
    await Promise.all(keys.map((key) => this.stopServer(key)));
  }

  /**
   * Handle server error
   */
  private handleServerError(key: string, error: Error): void {
    const status = this.serverStatus.get(key);
    if (!status) return;

    status.lastError = error.message;
    this.emit('serverError', { key, error });

    // Try to restart
    this.restartServer(key).catch((restartError) => {
      console.error(`Failed to restart server ${key}:`, restartError);
    });
  }

  /**
   * Handle server exit
   */
  private handleServerExit(key: string, code: number | null): void {
    const status = this.serverStatus.get(key);
    if (!status) return;

    status.isRunning = false;

    this.emit('serverExit', { key, code });

    // Auto-restart if exit was unexpected (code !== 0)
    if (code !== 0 && status.restartCount < this.maxRestarts) {
      this.restartServer(key).catch((error) => {
        console.error(`Failed to restart server ${key}:`, error);
      });
    }
  }

  /**
   * Start health checks for a server
   */
  private startHealthCheck(key: string): void {
    this.stopHealthCheck(key); // Clear existing interval

    const interval = setInterval(() => {
      this.checkServerHealth(key).catch((error) => {
        console.error(`Health check failed for ${key}:`, error);
      });
    }, this.healthCheckInterval);

    this.healthCheckIntervals.set(key, interval);
  }

  /**
   * Stop health checks for a server
   */
  private stopHealthCheck(key: string): void {
    const interval = this.healthCheckIntervals.get(key);
    if (interval) {
      clearInterval(interval);
      this.healthCheckIntervals.delete(key);
    }
  }

  /**
   * Check server health
   */
  private async checkServerHealth(key: string): Promise<void> {
    const server = this.servers.get(key);
    const status = this.serverStatus.get(key);

    if (!server || !status || !status.isRunning) {
      return;
    }

    try {
      const isHealthy = await server.checkHealth();

      if (isHealthy) {
        status.lastHealthCheck = new Date();
      } else {
        throw new Error('Health check returned unhealthy');
      }
    } catch (error) {
      status.lastError = error instanceof Error ? error.message : String(error);
      this.emit('healthCheckFailed', { key, error });

      // Restart unhealthy server
      await this.restartServer(key);
    }
  }

  /**
   * Get status of all servers
   */
  getStatus(): ServerStatus[] {
    return Array.from(this.serverStatus.values());
  }

  /**
   * Get status of a specific server
   */
  getServerStatus(language: string, rootPath: string): ServerStatus | undefined {
    const key = this.getServerKey(language, rootPath);
    return this.serverStatus.get(key);
  }

  /**
   * Generate unique key for a server
   */
  private getServerKey(language: string, rootPath: string): string {
    return `${language}:${rootPath}`;
  }
}

// Singleton instance
let globalManager: LSPManager | null = null;

export function getLSPManager(): LSPManager {
  if (!globalManager) {
    globalManager = new LSPManager();
  }
  return globalManager;
}

export function shutdownLSPManager(): Promise<void> {
  if (globalManager) {
    return globalManager.stopAll();
  }
  return Promise.resolve();
}
