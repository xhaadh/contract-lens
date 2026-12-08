import { isAbsolute, relative } from 'node:path';

/**
 * How the command talks to the outside world. The real program passes the
 * terminal and the environment. Tests pass their own, to capture the output.
 */
export interface CliIo {
  /** Writes to standard output, where reports go. */
  readonly stdout: (text: string) => void;
  /** Writes to standard error, where problems with running the command go. */
  readonly stderr: (text: string) => void;
  /** The folder the command runs in. Relative paths start here. */
  readonly cwd: string;
  /** Environment variables, for ${NAME} in configuration files. */
  readonly env: Readonly<Record<string, string | undefined>>;
}

/** A path relative to the current folder, which is easier to read. Paths outside it are shown in full. */
export function displayPath(path: string, cwd: string): string {
  const relativePath = relative(cwd, path);
  return relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath) ? path : relativePath;
}
