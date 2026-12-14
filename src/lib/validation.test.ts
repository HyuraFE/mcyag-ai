import { describe, expect, it } from 'vitest';
import {
  AUTO_TITLE_MAX_LENGTH,
  DEFAULT_CONVERSATION_TITLE,
  MAX_API_KEY_LENGTH,
  MAX_BASE_URL_LENGTH,
  MAX_CONVERSATION_TITLE_LENGTH,
  MAX_CUSTOM_SYSTEM_PROMPT_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_MODEL_ID_LENGTH,
  chatPostSchema,
  conversationCreateSchema,
  conversationUpdateSchema,
  formatValidationError,
  generateConversationTitle,
  httpsUrlSchema,
  messageFeedbackSchema,
  modelsPostSchema,
  settingsPutSchema,
} from './validation';

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';

describe('httpsUrlSchema', () => {
  it('menerima URL https:// yang valid dan memangkas spasi', () => {
    const parsed = httpsUrlSchema.safeParse('  https://llm.pylex.my.id/v1  ');
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toBe('https://llm.pylex.my.id/v1');
    }
  });

  it('menolak skema selain https://, kredensial tertanam, dan panjang berlebih', () => {
    const invalidUrls = [
      '',
      '   ',
      'http://llm.pylex.my.id/v1',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@example.com/v1',
      'https://user@example.com/v1',
      'not-a-url',
      `https://example.com/${'a'.repeat(MAX_BASE_URL_LENGTH)}`,
    ];

    for (const url of invalidUrls) {
      expect(httpsUrlSchema.safeParse(url).success).toBe(false);
    }
  });
});

describe('settingsPutSchema', () => {
  it('menerima payload preset bawaan dan menormalisasi customSystemPrompt kosong menjadi null', () => {
    const parsed = settingsPutSchema.safeParse({
      providerPreset: 'pylex',
      modelId: '  gpt-4o-mini  ',
      customSystemPrompt: '   ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.providerPreset).toBe('pylex');
      expect(parsed.data.modelId).toBe('gpt-4o-mini');
      expect(parsed.data.customSystemPrompt).toBeNull();
      expect(parsed.data.apiKey).toBeUndefined();
    }
  });

  it('menerima preset custom dengan baseUrl https:// valid dan customSystemPrompt terisi', () => {
    const parsed = settingsPutSchema.safeParse({
      providerPreset: 'custom',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test-valid-key-1234',
      modelId: 'custom-model/v1',
      customSystemPrompt: 'Jawab ringkas dalam poin.',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.baseUrl).toBe('https://api.example.com/v1');
      expect(parsed.data.customSystemPrompt).toBe('Jawab ringkas dalam poin.');
    }
  });

  it('menolak preset custom tanpa baseUrl https:// yang valid', () => {
    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'custom',
        modelId: 'gpt-4o',
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'custom',
        baseUrl: 'http://insecure.example.com/v1',
        modelId: 'gpt-4o',
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'custom',
        baseUrl: 'https://user:secret@example.com/v1',
        modelId: 'gpt-4o',
      }).success,
    ).toBe(false);
  });

  it('menegakkan batas panjang modelId, customSystemPrompt, apiKey, serta menolak control chars', () => {
    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'openai',
        modelId: 'a'.repeat(MAX_MODEL_ID_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'openai',
        modelId: 'gpt-4o\nInjected-Header: 1',
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'openrouter',
        modelId: 'openai/gpt-4o',
        customSystemPrompt: 'x'.repeat(MAX_CUSTOM_SYSTEM_PROMPT_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'openrouter',
        modelId: 'openai/gpt-4o',
        apiKey: 'k'.repeat(MAX_API_KEY_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'openrouter',
        modelId: 'openai/gpt-4o',
        apiKey: 'sk-bad\r\nkey',
      }).success,
    ).toBe(false);

    expect(
      settingsPutSchema.safeParse({
        providerPreset: 'unknown-provider',
        modelId: 'gpt-4o',
      }).success,
    ).toBe(false);
  });
});

describe('modelsPostSchema', () => {
  it('menerima payload kosong (pakai pengaturan tersimpan) atau preset dengan apiKey uji', () => {
    expect(modelsPostSchema.safeParse({}).success).toBe(true);
    expect(
      modelsPostSchema.safeParse({
        providerPreset: 'pylex',
        baseUrl: '',
        apiKey: 'sk-preview-key-9999',
      }).success,
    ).toBe(true);
  });

  it('menolak preset custom tanpa baseUrl https:// dan menolak baseUrl non-https', () => {
    expect(
      modelsPostSchema.safeParse({
        providerPreset: 'custom',
      }).success,
    ).toBe(false);

    expect(
      modelsPostSchema.safeParse({
        providerPreset: 'custom',
        baseUrl: 'http://127.0.0.1:8080/v1',
      }).success,
    ).toBe(false);

    expect(
      modelsPostSchema.safeParse({
        providerPreset: 'pylex',
        baseUrl: 'http://evil.example.com/v1',
      }).success,
    ).toBe(false);
  });
});

describe('chatPostSchema', () => {
  it('menerima pesan normal dengan default mode santai dan regenerate false', () => {
    const parsed = chatPostSchema.safeParse({
      message: '  Halo Miyagi, bantu cek soal ini.  ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.message).toBe('Halo Miyagi, bantu cek soal ini.');
      expect(parsed.data.mode).toBe('santai');
      expect(parsed.data.regenerate).toBe(false);
      expect(parsed.data.conversationId).toBeUndefined();
    }
  });

  it('menerima mode fokus dan regenerate true dengan conversationId valid tanpa message', () => {
    const parsed = chatPostSchema.safeParse({
      conversationId: VALID_UUID,
      mode: 'fokus',
      regenerate: true,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.mode).toBe('fokus');
      expect(parsed.data.regenerate).toBe(true);
      expect(parsed.data.conversationId).toBe(VALID_UUID);
    }
  });

  it('menolak regenerate tanpa conversationId, pesan kosong, pesan melebihi batas, UUID rusak, dan mode asing', () => {
    expect(
      chatPostSchema.safeParse({
        regenerate: true,
      }).success,
    ).toBe(false);

    expect(
      chatPostSchema.safeParse({
        message: '   ',
      }).success,
    ).toBe(false);

    expect(
      chatPostSchema.safeParse({
        message: 'a'.repeat(MAX_MESSAGE_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      chatPostSchema.safeParse({
        conversationId: 'bukan-uuid',
        message: 'Halo',
      }).success,
    ).toBe(false);

    expect(
      chatPostSchema.safeParse({
        message: 'Halo',
        mode: 'galak',
      }).success,
    ).toBe(false);
  });

  it('menerima pesan tepat di batas MAX_MESSAGE_LENGTH', () => {
    expect(
      chatPostSchema.safeParse({
        message: 'a'.repeat(MAX_MESSAGE_LENGTH),
      }).success,
    ).toBe(true);
  });
});

describe('conversationCreateSchema & conversationUpdateSchema', () => {
  it('menerima pembuatan percakapan dengan default mode santai dan judul opsional', () => {
    const minimal = conversationCreateSchema.safeParse({});
    expect(minimal.success).toBe(true);
    if (minimal.success) {
      expect(minimal.data.mode).toBe('santai');
      expect(minimal.data.title).toBeUndefined();
    }

    const withTitle = conversationCreateSchema.safeParse({
      title: '  Integral Parsial  ',
      mode: 'fokus',
    });
    expect(withTitle.success).toBe(true);
    if (withTitle.success) {
      expect(withTitle.data.title).toBe('Integral Parsial');
      expect(withTitle.data.mode).toBe('fokus');
    }
  });

  it('menolak judul kosong, multiline, atau melebihi batas panjang', () => {
    expect(conversationCreateSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(
      conversationCreateSchema.safeParse({ title: 'Baris 1\nBaris 2' }).success,
    ).toBe(false);
    expect(
      conversationCreateSchema.safeParse({
        title: 'x'.repeat(MAX_CONVERSATION_TITLE_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it('mewajibkan minimal satu field pada conversationUpdateSchema', () => {
    expect(conversationUpdateSchema.safeParse({}).success).toBe(false);
    expect(conversationUpdateSchema.safeParse({ title: 'Judul Baru' }).success).toBe(
      true,
    );
    expect(conversationUpdateSchema.safeParse({ mode: 'fokus' }).success).toBe(true);
    expect(
      conversationUpdateSchema.safeParse({ title: 'Judul Baru', mode: 'santai' }).success,
    ).toBe(true);
  });
});

describe('messageFeedbackSchema', () => {
  it('hanya menerima like atau null', () => {
    expect(messageFeedbackSchema.safeParse({ feedback: 'like' }).success).toBe(true);
    expect(messageFeedbackSchema.safeParse({ feedback: null }).success).toBe(true);
    expect(messageFeedbackSchema.safeParse({ feedback: 'dislike' }).success).toBe(false);
    expect(messageFeedbackSchema.safeParse({ feedback: '' }).success).toBe(false);
    expect(messageFeedbackSchema.safeParse({}).success).toBe(false);
  });
});

describe('generateConversationTitle', () => {
  it('mengembalikan judul default untuk pesan kosong atau hanya whitespace/prefix', () => {
    expect(generateConversationTitle('')).toBe(DEFAULT_CONVERSATION_TITLE);
    expect(generateConversationTitle('   \n\t  ')).toBe(DEFAULT_CONVERSATION_TITLE);
    expect(generateConversationTitle('###   ')).toBe(DEFAULT_CONVERSATION_TITLE);
  });

  it('merapikan newline, tab, spasi ganda, dan prefix markdown tanpa merusak angka negatif', () => {
    expect(generateConversationTitle('  Halo\n\nMiyagi\tapa   kabar?  ')).toBe(
      'Halo Miyagi apa kabar?',
    );
    expect(generateConversationTitle('## Cara kerja async await di TS')).toBe(
      'Cara kerja async await di TS',
    );
    expect(generateConversationTitle('-5 + 3 = berapa?')).toBe('-5 + 3 = berapa?');
  });

  it('memotong kalimat panjang rapi pada batas kata dengan elipsis', () => {
    const longMessage =
      'Tolong jelaskan langkah mengerjakan turunan fungsi trigonometri sin kuadrat x dengan sangat rinci';
    const title = generateConversationTitle(longMessage);

    expect(Array.from(title).length).toBeLessThanOrEqual(AUTO_TITLE_MAX_LENGTH);
    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toMatch(/\s…$/);
  });

  it('memotong token tunggal sangat panjang dan menangani emoji tanpa membelah surrogate pair', () => {
    const longToken = 'https://example.com/' + 'segment'.repeat(20);
    const title = generateConversationTitle(longToken, 30);
    expect(Array.from(title).length).toBeLessThanOrEqual(30);
    expect(title.endsWith('…')).toBe(true);

    const emojiMessage = '🌸'.repeat(40);
    const emojiTitle = generateConversationTitle(emojiMessage, 10);
    expect(Array.from(emojiTitle).length).toBe(10);
    expect(emojiTitle).toBe(`${'🌸'.repeat(9)}…`);
  });

  it('membatasi maxLength agar tidak melebihi MAX_CONVERSATION_TITLE_LENGTH', () => {
    const veryLong = 'kata '.repeat(40);
    const title = generateConversationTitle(veryLong, 500);
    expect(Array.from(title).length).toBeLessThanOrEqual(MAX_CONVERSATION_TITLE_LENGTH);
  });
});

describe('formatValidationError', () => {
  it('mengembalikan pesan error ringkas tanpa pernah membocorkan API key atau secret', () => {
    const secretApiKey = `sk-live-SUPERSECRET-${'9'.repeat(MAX_API_KEY_LENGTH)}`;
    const parsed = settingsPutSchema.safeParse({
      providerPreset: 'openai',
      modelId: 'gpt-4o',
      apiKey: secretApiKey,
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const message = formatValidationError(parsed.error);
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toContain('sk-live-SUPERSECRET');
      expect(message).not.toContain(secretApiKey);
    }

    const controlCharSecret = 'sk-secret-token\nmalicious';
    const parsed2 = settingsPutSchema.safeParse({
      providerPreset: 'openai',
      modelId: 'gpt-4o',
      apiKey: controlCharSecret,
    });

    expect(parsed2.success).toBe(false);
    if (!parsed2.success) {
      const message2 = formatValidationError(parsed2.error);
      expect(message2).not.toContain('sk-secret-token');
      expect(message2).not.toContain('malicious');
    }
  });
});
