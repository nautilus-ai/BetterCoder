/**
 * Python LSP Client - Pyright Language Server
 */

import { spawn } from 'child_process';
import { LSPClient } from './client.js';
import { existsSync } from 'fs';
import { which } from '../utils.js';

export class PythonLSPClient extends LSPClient {
  constructor(rootPath: string) {
    super(rootPath);
  }

  /**
   * Start the Pyright LSP server
   */
  async start(): Promise<void> {
    if (this.process) {
      throw new Error('Python LSP server already running');
    }

    // Find pyright-langserver
    // Try npx first, then check if installed globally
    const pyrightCmd = await this.findPyright();

    if (!pyrightCmd) {
      throw new Error(
        'Pyright not found. Please install it: npm install -g pyright'
      );
    }

    // Spawn Pyright process
    const args = ['--stdio'];

    this.process = spawn(pyrightCmd, args, {
      cwd: this.rootPath,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
    });

    // Handle stdout
    this.process.stdout?.on('data', (data) => {
      this.handleData(data);
    });

    // Handle stderr
    this.process.stderr?.on('data', (data) => {
      // Pyright logs initialization info to stderr, which is normal
      const message = data.toString();
      if (!message.includes('Pyright language server') && !message.includes('Starting')) {
        console.error(`Python LSP stderr: ${message}`);
      }
    });

    // Handle exit
    this.process.on('exit', (code) => {
      this.emit('exit', code);
    });

    // Handle errors
    this.process.on('error', (error) => {
      this.emit('error', error);
    });

    // Wait a bit for server to start, then initialize
    await new Promise((resolve) => setTimeout(resolve, 500));
    await this.initialize();
  }

  /**
   * Find pyright executable
   */
  private async findPyright(): Promise<string | null> {
    // Try npx pyright-langserver
    const npxPyright = 'npx pyright-langserver';
    try {
      const { execSync } = require('child_process');
      execSync('npx --version', { stdio: 'ignore' });
      return npxPyright;
    } catch {
      // npx not available
    }

    // Try global pyright-langserver
    const globalPyright = await which('pyright-langserver');
    if (globalPyright) {
      return globalPyright;
    }

    // Try pyright
    const pyright = await which('pyright');
    if (pyright) {
      return pyright;
    }

    return null;
  }

  /**
   * Check if server is healthy
   */
  async checkHealth(): Promise<boolean> {
    if (!this.process || !this.isInitialized) {
      return false;
    }

    // Pyright-specific health check
    // Check if process is still running
    return this.process.exitCode === null;
  }
}
