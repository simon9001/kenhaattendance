// src/utils/params.helper.ts
import type{ Context } from 'hono';

export function getRequiredParam(c: Context, paramName: string): string {
  const param = c.req.param(paramName);
  if (!param) {
    throw new Error(`${paramName} is required`);
  }
  return param;
}

export function getOptionalParam(c: Context, paramName: string): string | undefined {
  return c.req.param(paramName);
}