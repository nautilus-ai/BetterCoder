/**
 * Utility functions
 */

import { execSync } from 'child_process';

/**
 * Find executable in PATH
 */
export async function which(command: string): Promise<string | null> {
  try {
    const result = execSync(`which ${command}`, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();

    return result || null;
  } catch {
    return null;
  }
}
