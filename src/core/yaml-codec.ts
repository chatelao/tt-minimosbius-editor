import YAML from 'yaml';
import { validateConfigSchema } from '../schema/validator';
import type { CompiledBitstream, MiniMosbiusConfig } from './types';

export function exportConfigToYaml(cfg: MiniMosbiusConfig, compiled: CompiledBitstream): string {
  const docObj: MiniMosbiusConfig = {
    ...cfg,
    bitstream: {
      status: compiled.status,
      hex_48: compiled.hex_48,
      hamming_weight: compiled.hamming_weight,
      flashable: compiled.flashable,
    },
  };

  const doc = new YAML.Document(docObj, { schema: 'core' });
  if (doc.directives) {
    doc.directives.yaml = { version: '1.2' };
  }
  return doc.toString({
    lineWidth: 120,
    minContentWidth: 20,
    indent: 2,
  });
}

export interface YamlImportResult {
  ok: boolean;
  config?: MiniMosbiusConfig;
  errors: string[];
}

export function importConfigFromYaml(yamlText: string): YamlImportResult {
  let parsed: unknown;
  try {
    parsed = YAML.parse(yamlText, {
      schema: 'core',
      strict: true,
      uniqueKeys: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [`YAML Syntax Error: ${msg}`] };
  }

  const validation = validateConfigSchema(parsed);
  if (!validation.valid) {
    return { ok: false, errors: validation.errors };
  }

  return {
    ok: true,
    config: parsed as MiniMosbiusConfig,
    errors: [],
  };
}
