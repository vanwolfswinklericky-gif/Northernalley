import { z } from 'zod';

const DISPLAY_NAME_MAX_LENGTH = 200;

export const displayNameSchema = z
  .string()
  .max(DISPLAY_NAME_MAX_LENGTH, `Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.`)
  .transform((value) =>
    value
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );

export const optionalDisplayNameSchema = displayNameSchema.nullable().optional();
