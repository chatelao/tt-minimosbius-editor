import Ajv2020 from 'ajv/dist/2020';
import schemaJson from './minimosbius-config-0.5.schema.json';
import type { MiniMosbiusConfig } from '../core/types';

const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
});

const validateFn = ajv.compile<MiniMosbiusConfig>(schemaJson);

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateConfigSchema(data: unknown): SchemaValidationResult {
  const valid = validateFn(data);
  if (valid) {
    return { valid: true, errors: [] };
  }
  const errors = (validateFn.errors ?? []).map((err) => {
    const path = err.instancePath || '(root)';
    return `${path}: ${err.message ?? 'validation error'}`;
  });
  return { valid: false, errors };
}
