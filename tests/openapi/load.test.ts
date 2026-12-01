import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidOpenApiDocumentError, loadOpenApiDocument, OpenApiFileError } from '../../src/index.js';
import { captureRejection } from '../helpers.js';

/** The full path of a file in tests/fixtures/openapi. */
function fixture(name: string): string {
  return fileURLToPath(new URL(`../fixtures/openapi/${name}`, import.meta.url));
}

const MINIMAL_YAML = ['openapi: 3.1.0', 'info:', '  title: Minimal API', '  version: 1.0.0', ''].join('\n');

let tempDir: string;

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'contractlens-'));
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

/** Writes a file into a temporary folder and returns its path. */
async function writeTempFile(name: string, content: string): Promise<string> {
  const filePath = join(tempDir, name);
  await writeFile(filePath, content, 'utf8');
  return filePath;
}

describe('loadOpenApiDocument', () => {
  describe('reading documents', () => {
    it('loads an OpenAPI 3.0 document from a YAML file', async () => {
      const document = await loadOpenApiDocument(fixture('doctors-3.0.yaml'));

      expect(document.version).toBe('3.0');
      expect(document.openapi).toBe('3.0.3');
      expect(document.info).toEqual({ title: 'Doctor Directory API', version: '1.0.0' });
      expect(document.source).toBe(fixture('doctors-3.0.yaml'));
      expect(document.operations.map(({ method, path }) => `${method.toUpperCase()} ${path}`)).toEqual([
        'GET /doctors',
        'POST /doctors',
        'GET /doctors/{doctorId}',
        'DELETE /doctors/{doctorId}',
      ]);
    });

    it('follows response references and keeps schema references as written', async () => {
      const document = await loadOpenApiDocument(fixture('doctors-3.0.yaml'));
      const getDoctor = document.operations.find((operation) => operation.operationId === 'getDoctor');

      expect(getDoctor).toEqual({
        method: 'get',
        path: '/doctors/{doctorId}',
        operationId: 'getDoctor',
        responses: [
          {
            statusCode: '200',
            description: 'The requested doctor.',
            content: [{ mediaType: 'application/json', schema: { $ref: '#/components/schemas/Doctor' } }],
          },
          {
            statusCode: '404',
            description: 'No doctor has this ID.',
            content: [{ mediaType: 'application/json', schema: { $ref: '#/components/schemas/Error' } }],
          },
        ],
      });
    });

    it('loads an OpenAPI 3.1 document from a JSON file', async () => {
      const document = await loadOpenApiDocument(fixture('doctors-3.1.json'));

      expect(document.version).toBe('3.1');
      expect(document.operations).toHaveLength(1);
      expect(document.operations[0]?.responses.map((response) => response.statusCode)).toEqual(['200', '4XX']);
    });

    it('accepts the .yml extension in any letter case', async () => {
      const filePath = await writeTempFile('openapi.YML', MINIMAL_YAML);

      const document = await loadOpenApiDocument(filePath);

      expect(document.info.title).toBe('Minimal API');
    });

    it('ignores a byte order mark at the start of the file', async () => {
      const json = JSON.stringify({ openapi: '3.1.0', info: { title: 'Minimal API', version: '1.0.0' } });
      const filePath = await writeTempFile('with-bom.json', `﻿${json}`);

      const document = await loadOpenApiDocument(filePath);

      expect(document.info.title).toBe('Minimal API');
    });

    it('supports YAML merge keys', async () => {
      const yaml = [
        'openapi: 3.1.0',
        'info:',
        '  title: Merge keys',
        '  version: 1.0.0',
        'x-shared-response: &okResponse',
        '  description: Everything worked.',
        'paths:',
        '  /status:',
        '    get:',
        '      responses:',
        "        '200':",
        '          <<: *okResponse',
        '',
      ].join('\n');
      const filePath = await writeTempFile('merge-keys.yaml', yaml);

      const document = await loadOpenApiDocument(filePath);

      expect(document.operations[0]?.responses[0]?.description).toBe('Everything worked.');
    });
  });

  describe('file problems', () => {
    it('reports a missing file with its full path', async () => {
      const error = await captureRejection(loadOpenApiDocument('does-not-exist.yaml'), OpenApiFileError);

      expect(error.message).toBe(`OpenAPI file not found: ${resolve('does-not-exist.yaml')}`);
      expect(error.filePath).toBe('does-not-exist.yaml');
    });

    it('reports a folder given instead of a file', async () => {
      const folder = join(tempDir, 'folder.yaml');
      await mkdir(folder);

      const error = await captureRejection(loadOpenApiDocument(folder), OpenApiFileError);

      expect(error.message).toBe(`Expected an OpenAPI file, but found a folder: ${folder}`);
    });

    it('rejects unsupported file extensions', async () => {
      const filePath = await writeTempFile('openapi.txt', MINIMAL_YAML);

      const error = await captureRejection(loadOpenApiDocument(filePath), OpenApiFileError);

      expect(error.message).toBe(
        `Can't read "${filePath}", because it has the extension ".txt". Use a .json, .yaml or .yml file.`,
      );
    });

    it('rejects empty files', async () => {
      const filePath = await writeTempFile('empty.yaml', '\n   \n');

      const error = await captureRejection(loadOpenApiDocument(filePath), OpenApiFileError);

      expect(error.message).toBe(`The file "${filePath}" is empty.`);
    });
  });

  describe('syntax errors', () => {
    it('reports invalid YAML with its line and column', async () => {
      const error = await captureRejection(loadOpenApiDocument(fixture('invalid-yaml.yaml')), OpenApiFileError);

      expect(error.line).toBe(5);
      expect(error.column).toBe(1);
      expect(error.message).toContain('All mapping items must start at the same column');
    });

    it('reports invalid JSON with its line and column', async () => {
      const filePath = fixture('invalid-json.json');

      const error = await captureRejection(loadOpenApiDocument(filePath), OpenApiFileError);

      expect(error.line).toBe(5);
      expect(error.column).toBe(3);
      expect(error.message).toMatch(new RegExp(`^Invalid JSON in ".+" at line 5, column 3: .+`));
    });

    it('rejects YAML with duplicate keys', async () => {
      const filePath = await writeTempFile('duplicate-keys.yaml', `${MINIMAL_YAML}openapi: 3.0.3\n`);

      const error = await captureRejection(loadOpenApiDocument(filePath), OpenApiFileError);

      expect(error.line).toBe(5);
      expect(error.message).toContain('Map keys must be unique');
    });
  });

  it('reports problems in the document together with the file path', async () => {
    const yaml = ['swagger: "2.0"', 'info:', '  title: Old API', '  version: 1.0.0', 'paths: {}', ''].join('\n');
    const filePath = await writeTempFile('swagger.yaml', yaml);

    const error = await captureRejection(loadOpenApiDocument(filePath), InvalidOpenApiDocumentError);

    expect(error.source).toBe(filePath);
    expect(error.message).toContain(`Invalid OpenAPI document "${filePath}"`);
    expect(error.issues).toEqual([{ location: ['swagger'], message: expect.stringContaining('Swagger 2.0') }]);
  });
});
