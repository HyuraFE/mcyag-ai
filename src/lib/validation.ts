import { z } from 'zod';
import { PROVIDER_PRESETS } from './providers';

export const CHAT_MODES = ['santai', 'fokus'] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const FEEDBACK_VALUES = ['like'] as const;
export type MessageFeedback = (typeof FEEDBACK_VALUES)[number] | null;

export const MAX_MESSAGE_LENGTH = 16_000;
export const MAX_CUSTOM_SYSTEM_PROMPT_LENGTH = 2_000;
export const MAX_CONVERSATION_TITLE_LENGTH = 80;
export const AUTO_TITLE_MAX_LENGTH = 60;
export const DEFAULT_CONVERSATION_TITLE = 'Obrolan Baru';
export const MAX_MODEL_ID_LENGTH = 200;
export const MAX_BASE_URL_LENGTH = 500;
export const MAX_API_KEY_LENGTH = 512;
export const MAX_CONTEXT_MESSAGES = 20;

const CONTROL_CHAR_PATTERN = /[\r\n\0]/;

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export const chatModeSchema = z.enum(CHAT_MODES);
export const providerPresetSchema = z.enum(PROVIDER_PRESETS);
export const uuidSchema = z.uuid('ID tidak valid.');

export const httpsUrlSchema = z
  .string()
  .trim()
  .min(1, 'Base URL tidak boleh kosong.')
  .max(MAX_BASE_URL_LENGTH, `Base URL maksimal ${MAX_BASE_URL_LENGTH} karakter.`)
  .refine(isValidHttpsUrl, {
    message: 'Base URL harus menggunakan https:// yang valid tanpa kredensial tertanam.',
  });

export const modelIdSchema = z
  .string()
  .trim()
  .min(1, 'Model ID tidak boleh kosong.')
  .max(MAX_MODEL_ID_LENGTH, `Model ID maksimal ${MAX_MODEL_ID_LENGTH} karakter.`)
  .refine((val) => !CONTROL_CHAR_PATTERN.test(val), {
    message: 'Model ID mengandung karakter tidak valid.',
  });

export const apiKeySchema = z
  .string()
  .trim()
  .min(1, 'API key tidak boleh kosong.')
  .max(MAX_API_KEY_LENGTH, `API key maksimal ${MAX_API_KEY_LENGTH} karakter.`)
  .refine((val) => !CONTROL_CHAR_PATTERN.test(val), {
    message: 'Format API key tidak valid.',
  });

export const customSystemPromptSchema = z
  .string()
  .trim()
  .max(
    MAX_CUSTOM_SYSTEM_PROMPT_LENGTH,
    `Custom system prompt maksimal ${MAX_CUSTOM_SYSTEM_PROMPT_LENGTH} karakter.`,
  )
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value.length === 0) {
      return null;
    }
    return value;
  });

export const conversationTitleSchema = z
  .string()
  .trim()
  .min(1, 'Judul percakapan tidak boleh kosong.')
  .max(
    MAX_CONVERSATION_TITLE_LENGTH,
    `Judul percakapan maksimal ${MAX_CONVERSATION_TITLE_LENGTH} karakter.`,
  )
  .refine((val) => !CONTROL_CHAR_PATTERN.test(val), {
    message: 'Judul percakapan harus berupa satu baris teks.',
  });

export const settingsPutSchema = z
  .object({
    providerPreset: providerPresetSchema,
    baseUrl: z
      .string()
      .trim()
      .max(MAX_BASE_URL_LENGTH, `Base URL maksimal ${MAX_BASE_URL_LENGTH} karakter.`)
      .optional(),
    apiKey: apiKeySchema.optional(),
    modelId: modelIdSchema,
    customSystemPrompt: customSystemPromptSchema,
  })
  .superRefine((data, ctx) => {
    if (data.providerPreset === 'custom') {
      if (!data.baseUrl || !isValidHttpsUrl(data.baseUrl)) {
        ctx.addIssue({
          code: 'custom',
          path: ['baseUrl'],
          message:
            'Base URL wajib berupa alamat https:// yang valid untuk preset custom.',
        });
      }
    }
  });

export const modelsPostSchema = z
  .object({
    providerPreset: providerPresetSchema.optional(),
    baseUrl: z
      .string()
      .trim()
      .max(MAX_BASE_URL_LENGTH, `Base URL maksimal ${MAX_BASE_URL_LENGTH} karakter.`)
      .optional(),
    apiKey: apiKeySchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.providerPreset === 'custom') {
      if (!data.baseUrl || !isValidHttpsUrl(data.baseUrl)) {
        ctx.addIssue({
          code: 'custom',
          path: ['baseUrl'],
          message:
            'Base URL wajib berupa alamat https:// yang valid untuk preset custom.',
        });
      }
    } else if (data.baseUrl && !isValidHttpsUrl(data.baseUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'Base URL harus berupa alamat https:// yang valid.',
      });
    }
  });

export const chatPostSchema = z
  .object({
    conversationId: uuidSchema.optional(),
    message: z
      .string()
      .trim()
      .min(1, 'Pesan tidak boleh kosong.')
      .max(MAX_MESSAGE_LENGTH, `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.`)
      .optional(),
    mode: chatModeSchema.default('santai'),
    regenerate: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.regenerate) {
      if (!data.conversationId) {
        ctx.addIssue({
          code: 'custom',
          path: ['conversationId'],
          message: 'conversationId wajib diisi saat regenerate.',
        });
      }
      return;
    }

    if (!data.message || data.message.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['message'],
        message: 'Pesan tidak boleh kosong.',
      });
    }
  });

export const conversationCreateSchema = z.object({
  title: conversationTitleSchema.optional(),
  mode: chatModeSchema.default('santai'),
});

export const conversationUpdateSchema = z
  .object({
    title: conversationTitleSchema.optional(),
    mode: chatModeSchema.optional(),
  })
  .refine((data) => data.title !== undefined || data.mode !== undefined, {
    message: 'Minimal satu field (title atau mode) harus diisi.',
  });

export const messageFeedbackSchema = z.object({
  feedback: z.enum(FEEDBACK_VALUES).nullable(),
});

export type SettingsPutInput = z.infer<typeof settingsPutSchema>;
export type ModelsPostInput = z.infer<typeof modelsPostSchema>;
export type ChatPostInput = z.infer<typeof chatPostSchema>;
export type ConversationCreateInput = z.infer<typeof conversationCreateSchema>;
export type ConversationUpdateInput = z.infer<typeof conversationUpdateSchema>;
export type MessageFeedbackInput = z.infer<typeof messageFeedbackSchema>;

export function generateConversationTitle(
  firstMessage: string,
  maxLength: number = AUTO_TITLE_MAX_LENGTH,
): string {
  const safeMax = Math.max(
    1,
    Math.min(Math.floor(maxLength), MAX_CONVERSATION_TITLE_LENGTH),
  );

  const normalized = firstMessage
    .replace(/\s+/g, ' ')
    .replace(/^(?:#{1,6}|>|\*|-)\s+/, '')
    .trim();

  if (!normalized) {
    return DEFAULT_CONVERSATION_TITLE;
  }

  const chars = Array.from(normalized);
  if (chars.length <= safeMax) {
    return normalized;
  }

  if (safeMax === 1) {
    return '…';
  }

  const sliceLimit = safeMax - 1;
  const rawSlice = chars.slice(0, sliceLimit).join('');

  const lastSpaceIndex = rawSlice.lastIndexOf(' ');
  const cutCandidate =
    lastSpaceIndex >= Math.floor(sliceLimit * 0.5)
      ? rawSlice.slice(0, lastSpaceIndex)
      : rawSlice;

  const cleaned = cutCandidate.replace(/[\s,.;:!?-]+$/, '').trim();
  if (!cleaned) {
    return `${rawSlice.trim()}…`;
  }

  return `${cleaned}…`;
}

export function formatValidationError(error: z.ZodError): string {
  const firstIssue = error.issues[0];
  if (!firstIssue) {
    return 'Payload tidak valid.';
  }

  return firstIssue.message || 'Payload tidak valid.';
}
