/**
 * Reads JSON and YAML files, such as OpenAPI documents and configuration
 * files, with clear messages when they can't be read or parsed.
 */
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { parseDocument } from 'yaml';

/** What an error about a file can say about it. */
export interface FileErrorDetails {
  readonly filePath: string;
  /** For syntax errors, the line of the problem, counting from 1. */
  readonly line?: number;
  /** For syntax errors, the column of the problem, counting from 1. */
  readonly column?: number;
  readonly cause?: unknown;
}

/** Creates the error to throw for a file, such as an OpenApiFileError. */
export type FileErrorFactory = (message: string, details: FileErrorDetails) => Error;

type FileFormat = 'json' | 'yaml';

const FORMATS_BY_EXTENSION: Readonly<Record<string, FileFormat>> = {
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

/**
 * Reads and parses a .json, .yaml or .yml file.
 *
 * @param label What the file is, for messages, such as "OpenAPI file".
 * @param createError Creates the error that is thrown when the file can't be read or parsed.
 */
export async function readDataFile(filePath: string, label: string, createError: FileErrorFactory): Promise<unknown> {
  // Read first, so that a missing file or a folder is reported as that, even when its name has no extension.
  const text = await readText(filePath, label, createError);
  const format = detectFormat(filePath, createError);
  return format === 'json' ? parseJson(text, filePath, createError) : parseYaml(text, filePath, createError);
}

function detectFormat(filePath: string, createError: FileErrorFactory): FileFormat {
  const extension = extname(filePath).toLowerCase();
  const format = FORMATS_BY_EXTENSION[extension];
  if (format === undefined) {
    const found = extension === '' ? 'has no file extension' : `has the extension "${extension}"`;
    throw createError(`Can't read "${filePath}", because it ${found}. Use a .json, .yaml or .yml file.`, { filePath });
  }
  return format;
}

async function readText(filePath: string, label: string, createError: FileErrorFactory): Promise<string> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    throw readError(filePath, label, error, createError);
  }
  // Some Windows editors start files with an invisible "byte order mark" character.
  // JSON.parse rejects it, so remove it first.
  if (text.startsWith('\uFEFF')) {
    text = text.slice(1);
  }
  // Windows ends lines with "\r\n". JSON and YAML read both endings the same way, but the
  // YAML library quotes lines in its error messages, which would then end with a stray "\r".
  text = text.replace(/\r\n?/g, '\n');
  if (text.trim() === '') {
    throw createError(`The file "${filePath}" is empty.`, { filePath });
  }
  return text;
}

/** Turns a file system error into a message that says what went wrong. */
function readError(filePath: string, label: string, error: unknown, createError: FileErrorFactory): Error {
  const fullPath = resolve(filePath);
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  const details = { filePath, cause: error };

  switch (code) {
    case 'ENOENT':
      return createError(`${capitalize(label)} not found: ${fullPath}`, details);
    case 'EISDIR':
      return createError(`Expected ${withArticle(label)}, but found a folder: ${fullPath}`, details);
    case 'EACCES':
    case 'EPERM':
      return createError(`Permission denied when reading ${fullPath}`, details);
    default: {
      const reason = error instanceof Error ? error.message : String(error);
      return createError(`Could not read ${fullPath}: ${reason}`, details);
    }
  }
}

function parseJson(text: string, filePath: string, createError: FileErrorFactory): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Node's message says where the problem is as a character position, such as
    // "at position 84". Convert that to a line and column, which editors show.
    const position = /at position (\d+)/.exec(reason)?.[1];
    if (position === undefined) {
      throw createError(`Invalid JSON in "${filePath}": ${reason}`, { filePath, cause: error });
    }
    const { line, column } = lineAndColumn(text, Number(position));
    const shortReason = reason.replace(/\s*in JSON at position \d+.*$/s, '');
    throw createError(`Invalid JSON in "${filePath}" at line ${line}, column ${column}: ${shortReason}`, {
      filePath,
      line,
      column,
      cause: error,
    });
  }
}

/** Converts a character position in `text` to a line and column, both counting from 1. */
function lineAndColumn(text: string, position: number): { line: number; column: number } {
  const lines = text.slice(0, position).split('\n');
  return { line: lines.length, column: (lines.at(-1) ?? '').length + 1 };
}

function parseYaml(text: string, filePath: string, createError: FileErrorFactory): unknown {
  // `merge: true` supports "<<" merge keys, which some YAML files use to reuse blocks.
  const document = parseDocument(text, { merge: true });
  const [error] = document.errors;
  if (error !== undefined) {
    // The library's message already includes the line, the column and a snippet of the file.
    const position = error.linePos?.[0];
    throw createError(`Invalid YAML in "${filePath}": ${error.message}`, {
      filePath,
      ...(position === undefined ? {} : { line: position.line, column: position.col }),
      cause: error,
    });
  }
  try {
    return document.toJS();
  } catch (error) {
    // For example, aliases that expand too many times, which could exhaust memory.
    const reason = error instanceof Error ? error.message : String(error);
    throw createError(`Could not read the YAML in "${filePath}": ${reason}`, { filePath, cause: error });
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Such as "an OpenAPI file" or "a configuration file". */
function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}
