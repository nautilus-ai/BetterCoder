/**
 * Java LSP Client - Eclipse JDT Language Server
 */

import { spawn } from 'child_process';
import { LSPClient } from './client.js';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

export class JavaLSPClient extends LSPClient {
  private jdtLsPath: string;
  private workspaceDir: string;

  constructor(rootPath: string) {
    super(rootPath);

    // Default JDT LS installation paths
    // Users should install JDT LS separately
    const possiblePaths = [
      process.env.JDT_LS_PATH,
      join(homedir(), '.local/share/eclipse.jdt.ls'),
      join(homedir(), '.bettercoder/jdt-ls'),
      '/opt/jdt-ls',
      '/usr/local/share/jdt-ls',
    ].filter(Boolean) as string[];

    this.jdtLsPath = possiblePaths.find((p) => existsSync(p)) || possiblePaths[0];
    const dataDir = process.env.MCP_DATA_DIR || join(homedir(), '.bettercoder');
    this.workspaceDir = join(dataDir, 'jdt-workspace', this.getWorkspaceName());
  }

  /**
   * Start the Java LSP server
   */
  async start(): Promise<void> {
    if (this.process) {
      throw new Error('Java LSP server already running');
    }

    // Check if JDT LS is installed
    if (!existsSync(this.jdtLsPath)) {
      throw new Error(
        `Eclipse JDT LS not found at ${this.jdtLsPath}. ` +
        'Please install it from https://github.com/eclipse/eclipse.jdt.ls'
      );
    }

    // Find Java
    const javaHome = process.env.JAVA_HOME || '/usr/lib/jvm/default';
    const javaCmd = join(javaHome, 'bin', 'java');

    if (!existsSync(javaCmd)) {
      throw new Error(
        `Java not found at ${javaCmd}. Please set JAVA_HOME environment variable.`
      );
    }

    // JDT LS JAR location
    const pluginsDir = join(this.jdtLsPath, 'plugins');
    const launcherJar = this.findLauncherJar(pluginsDir);

    if (!launcherJar) {
      throw new Error(`JDT LS launcher JAR not found in ${pluginsDir}`);
    }

    // Configuration directory
    const configDir = this.getConfigDir();

    // Spawn JDT LS process
    const args = [
      '-Declipse.application=org.eclipse.jdt.ls.core.id1',
      '-Dosgi.bundles.defaultStartLevel=4',
      '-Declipse.product=org.eclipse.jdt.ls.core.product',
      '-Dlog.level=WARNING',
      '-noverify',
      '-Xmx1G',
      '-jar', launcherJar,
      '-configuration', configDir,
      '-data', this.workspaceDir,
    ];

    this.process = spawn(javaCmd, args, {
      cwd: this.rootPath,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    // Handle stdout
    this.process.stdout?.on('data', (data) => {
      this.handleData(data);
    });

    // Handle stderr
    this.process.stderr?.on('data', (data) => {
      console.error(`Java LSP stderr: ${data.toString()}`);
    });

    // Handle exit
    this.process.on('exit', (code) => {
      this.emit('exit', code);
    });

    // Handle errors
    this.process.on('error', (error) => {
      this.emit('error', error);
    });

    // Wait for server to be ready and initialize
    await this.waitForReady();
    await this.initialize();
  }

  /**
   * Wait for server to be ready
   */
  private async waitForReady(): Promise<void> {
    return new Promise((resolve) => {
      // JDT LS is ready when stdout starts receiving data
      const handler = () => {
        this.process?.stdout?.off('data', handler);
        // Give it a bit more time to fully initialize
        setTimeout(resolve, 1000);
      };
      this.process?.stdout?.once('data', handler);

      // Timeout after 30 seconds
      setTimeout(() => {
        this.process?.stdout?.off('data', handler);
        resolve();
      }, 30000);
    });
  }

  /**
   * Find the launcher JAR file
   */
  private findLauncherJar(pluginsDir: string): string | null {
    if (!existsSync(pluginsDir)) {
      return null;
    }

    const { readdirSync } = require('fs');
    const files = readdirSync(pluginsDir);

    const launcherFile = files.find(
      (f: string) => f.startsWith('org.eclipse.equinox.launcher_') && f.endsWith('.jar')
    );

    return launcherFile ? join(pluginsDir, launcherFile) : null;
  }

  /**
   * Get configuration directory based on OS
   */
  private getConfigDir(): string {
    const platform = process.platform;
    let configName: string;

    if (platform === 'darwin') {
      configName = 'config_mac';
    } else if (platform === 'win32') {
      configName = 'config_win';
    } else {
      configName = 'config_linux';
    }

    return join(this.jdtLsPath, configName);
  }

  /**
   * Generate workspace name from root path
   */
  private getWorkspaceName(): string {
    // Use hash of root path to avoid filesystem issues
    const crypto = require('crypto');
    return crypto.createHash('md5').update(this.rootPath).digest('hex');
  }
}
