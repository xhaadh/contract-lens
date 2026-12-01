/**
 * Reads an OpenAPI document from a JSON or YAML file on disk.
 */
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { parseDocument } from 'yaml';
import { OpenApiFileError } from './errors.js';
import { parseOpenApiDocument } from './parse.js';
import type { OpenApiDocument } from './types.js';

type FileFormat = 'json' | 'yaml';

const FORMATS_BY_EXTENSION: Readonly<Record<string, FileFormat>> = {
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

/**
 * Reads an OpenAPI 3.0 or 3.1 document from a .json, .yaml or .yml file,
 * checks it, and returns a summary of its operations and responses.
 *
 * @throws {OpenApiFileError} If the file can't be read, or isn't valid JSON or YAML.
 * @throws {InvalidOpenApiDocumentError} If the file isn't a valid OpenAPI document.
 */
export async function loadOpenApiDocument(filePath: string): Promise<OpenApiDocument> {
  const format = detectFormat(filePath);
  const text = await readText(filePath);
  const data = format === 'json' ? parseJson(text, filePath) : parseYaml(text, filePath);
  return parseOpenApiDocument(data, { source: filePath });
}

function detectFormat(filePath: string): FileFormat {
  const extension = extname(filePath).toLowerCase();
  const format = FORMATS_BY_EXTENSION[extension];
  if (format === undefined) {
    const found = extension === '' ? 'has no file extension' : `has the extension "${extension}"`;
    throw new OpenApiFileError(`Can't read "${filePath}", because it ${found}. Use a .json, .yaml or .yml file.`, {
      filePath,
    });
  }
  return format;
}

async function readText(filePath: string): Promise<string> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    throw readError(filePath, error);
  }
  // Some Windows editors start files with an invisible "byte order mark" character.
  // JSON.parse rejects it, so remove it first.
  if (text.startsWith('﻿')) {
    text = text.slice(1);
  }
  if (text.trim() === '') {
    throw new OpenApiFileError(`The file "${filePath}" is empty.`, { filePath });
  }
  return text;
}

/** Turns a file system error into a message that says what went wrong. */
function readError(filePath: string, error: unknown): OpenApiFileError {
  const fullPath = resolve(filePath);
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  const details = { filePath, cause: error };

  switch (code) {
    case 'ENOENT':
      return new OpenApiFileError(`OpenAPI file not found: ${fullPath}`, details);
    case 'EISDIR':
      return new OpenApiFileError(`Expected an OpenAPI file, but found a folder: ${fullPath}`, details);
    case 'EACCES':
    case 'EPERM':
      return new OpenApiFileError(`Permission denied when reading ${fullPath}`, details);
    default: {
      const reason = error instanceof Error ? error.message : String(error);
      return new OpenApiFileError(`Could not read ${fullPath}: ${reason}`, details);
    }
  }
}

function parseJson(text: string, filePath: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Node's message says where the problem is as a character position, such as
    // "at position 84". Convert that to a line and column, which editors show.
    const position = /at position (\d+)/.exec(reason)?.[1];
    if (position === undefined) {
      throw new OpenApiFileError(`Invalid JSON in "${filePath}": ${reason}`, { filePath, cause: error });
    }
    const { line, column } = lineAndColumn(text, Number(position));
    const shortReason = reason.replace(/\s*in JSON at position \d+.*$/s, '');
    throw new OpenApiFileError(`Invalid JSON in "${filePath}" at line ${line}, column ${column}: ${shortReason}`, {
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

function parseYaml(text: string, filePath: string): unknown {
  // `merge: true` supports "<<" merge keys, which some YAML files use to reuse blocks.
  const document = parseDocument(text, { merge: true });
  const [error] = document.errors;
  if (error !== undefined) {
    // The library's message already includes the line, the column and a snippet of the file.
    const position = error.linePos?.[0];
    throw new OpenApiFileError(`Invalid YAML in "${filePath}": ${error.message}`, {
      filePath,
      line: position?.line,
      column: position?.col,
      cause: error,
    });
  }
  try {
    return document.toJS();
  } catch (error) {
    // For example, aliases that expand too many times, which could exhaust memory.
    const reason = error instanceof Error ? error.message : String(error);
    throw new OpenApiFileError(`Could not read the YAML in "${filePath}": ${reason}`, { filePath, cause: error });
  }
}
