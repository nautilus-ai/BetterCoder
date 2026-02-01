/**
 * Structured Logging System
 *
 * Provides consistent logging with levels, contexts, and metadata.
 * Used throughout the MCP server for debugging and monitoring.
 */

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

export interface LogContext {
  component?: string;
  repo_id?: string;
  file_path?: string;
  tool?: string;
  [key: string]: unknown;
}

export interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  context?: LogContext;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

class Logger {
  private level: LogLevel;
  private enableConsole: boolean;
  private enableFile: boolean;
  private logFile: string | null;
  private logBuffer: LogEntry[] = [];
  private maxBufferSize: number = 1000;

  constructor(
    level: LogLevel = LogLevel.INFO,
    enableConsole = true,
    enableFile = false,
    logFile: string | null = null
  ) {
    this.level = level;
    this.enableConsole = enableConsole;
    this.enableFile = enableFile;
    this.logFile = logFile;
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  debug(message: string, context?: LogContext): void {
    this.log(LogLevel.DEBUG, message, context);
  }

  info(message: string, context?: LogContext): void {
    this.log(LogLevel.INFO, message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log(LogLevel.WARN, message, context);
  }

  error(message: string, error?: Error, context?: LogContext): void {
    const errorInfo = error
      ? {
          name: error.name,
          message: error.message,
          stack: error.stack,
        }
      : undefined;

    this.log(LogLevel.ERROR, message, context, errorInfo);
  }

  private log(
    level: LogLevel,
    message: string,
    context?: LogContext,
    error?: { name: string; message: string; stack?: string }
  ): void {
    if (level < this.level) {
      return;
    }

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: LogLevel[level],
      message,
      context,
      error,
    };

    // Add to buffer
    this.logBuffer.push(entry);
    if (this.logBuffer.length > this.maxBufferSize) {
      this.logBuffer.shift();
    }

    // Console output
    if (this.enableConsole) {
      this.writeToConsole(entry);
    }

    // File output
    if (this.enableFile && this.logFile) {
      this.writeToFile(entry);
    }
  }

  private writeToConsole(entry: LogEntry): void {
    const levelColors = {
      DEBUG: '\x1b[36m', // Cyan
      INFO: '\x1b[32m', // Green
      WARN: '\x1b[33m', // Yellow
      ERROR: '\x1b[31m', // Red
    };

    const reset = '\x1b[0m';
    const color = levelColors[entry.level as keyof typeof levelColors] || '';

    let logMessage = `${color}[${entry.timestamp}] ${entry.level}${reset}: ${entry.message}`;

    if (entry.context) {
      const contextStr = Object.entries(entry.context)
        .map(([key, value]) => `${key}=${value}`)
        .join(' ');
      logMessage += ` {${contextStr}}`;
    }

    if (entry.error) {
      logMessage += `\n  Error: ${entry.error.name}: ${entry.error.message}`;
      if (entry.error.stack) {
        logMessage += `\n${entry.error.stack}`;
      }
    }

    console.log(logMessage);
  }

  private writeToFile(entry: LogEntry): void {
    if (!this.logFile) return;

    const fs = require('fs');
    const logLine = JSON.stringify(entry) + '\n';

    try {
      fs.appendFileSync(this.logFile, logLine);
    } catch (error) {
      console.error('Failed to write to log file:', error);
    }
  }

  /**
   * Get recent log entries
   */
  getRecentLogs(count = 100): LogEntry[] {
    return this.logBuffer.slice(-count);
  }

  /**
   * Clear log buffer
   */
  clearBuffer(): void {
    this.logBuffer = [];
  }

  /**
   * Create a child logger with additional context
   */
  child(context: LogContext): ChildLogger {
    return new ChildLogger(this, context);
  }
}

/**
 * Child logger that inherits from parent with additional context
 */
class ChildLogger {
  constructor(
    private parent: Logger,
    private context: LogContext
  ) {}

  debug(message: string, additionalContext?: LogContext): void {
    this.parent.debug(message, { ...this.context, ...additionalContext });
  }

  info(message: string, additionalContext?: LogContext): void {
    this.parent.info(message, { ...this.context, ...additionalContext });
  }

  warn(message: string, additionalContext?: LogContext): void {
    this.parent.warn(message, { ...this.context, ...additionalContext });
  }

  error(message: string, error?: Error, additionalContext?: LogContext): void {
    this.parent.error(message, error, { ...this.context, ...additionalContext });
  }

  child(context: LogContext): ChildLogger {
    return new ChildLogger(this.parent, { ...this.context, ...context });
  }
}

/**
 * Singleton logger instance
 */
let defaultLogger: Logger | null = null;

export function getLogger(): Logger {
  if (!defaultLogger) {
    defaultLogger = new Logger(
      process.env.LOG_LEVEL === 'debug' ? LogLevel.DEBUG : LogLevel.INFO,
      true,
      process.env.LOG_FILE ? true : false,
      process.env.LOG_FILE || null
    );
  }
  return defaultLogger;
}

export function setLogger(logger: Logger): void {
  defaultLogger = logger;
}

export { Logger, ChildLogger };
