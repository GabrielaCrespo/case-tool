import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS, localConnectionOf, mergeSettings, normalizeLocalUrl } from './ai-settings.service.js';
import type { ChatLlmConnection } from './chat-llm-client.js';
import { ChatLlmClient } from './chat-llm-client.js';

/**
 * El modelo propio (llama.cpp en Kaggle, detrás de ngrok): cómo se guarda su
 * URL y cómo se le llama. Sin red: `fetch` es de mentira.
 */
const NGROK = 'https://ejemplo-de-prueba.ngrok-free.dev';

describe('URL del modelo local', () => {
  it('le añade /v1 a la URL tal como la da ngrok', () => {
    expect(normalizeLocalUrl(NGROK)).toBe(`${NGROK}/v1`);
    expect(normalizeLocalUrl(`${NGROK}/`)).toBe(`${NGROK}/v1`);
  });

  it('no duplica /v1 y quita las rutas pegadas de más', () => {
    expect(normalizeLocalUrl(`${NGROK}/v1/`)).toBe(`${NGROK}/v1`);
    expect(normalizeLocalUrl(`${NGROK}/v1/chat/completions`)).toBe(`${NGROK}/v1`);
    expect(normalizeLocalUrl(`${NGROK}/v1/models`)).toBe(`${NGROK}/v1`);
  });

  it('se guarda junto al modelo y no toca la configuración de la nube', () => {
    const next = mergeSettings(DEFAULT_AI_SETTINGS, { local_base_url: NGROK, local_model: 'qwen' });

    expect(next).toEqual({ ...DEFAULT_AI_SETTINGS, localBaseUrl: `${NGROK}/v1`, localModel: 'qwen' });
  });

  it('vaciar la URL quita el modelo local', () => {
    const configured = { ...DEFAULT_AI_SETTINGS, localBaseUrl: `${NGROK}/v1`, localModel: 'qwen' };

    expect(mergeSettings(configured, { local_base_url: '' })).toMatchObject({ localBaseUrl: null, localModel: null });
    expect(localConnectionOf(mergeSettings(configured, { local_base_url: null }))).toBeNull();
  });

  it('sin URL o sin modelo no hay conexión local', () => {
    expect(localConnectionOf(DEFAULT_AI_SETTINGS)).toBeNull();
    expect(localConnectionOf({ ...DEFAULT_AI_SETTINGS, localBaseUrl: `${NGROK}/v1` })).toBeNull();
  });
});

describe('ChatLlmClient con el modelo local', () => {
  const saved = { generic: process.env.CHAT_LLM_API_KEY, local: process.env.LOCAL_LLM_API_KEY };
  const client = new ChatLlmClient();
  const local: ChatLlmConnection = localConnectionOf({
    ...DEFAULT_AI_SETTINGS,
    localBaseUrl: `${NGROK}/v1`,
    localModel: 'unsloth/Qwen3.5-35B-A3B-GGUF:UD-Q4_K_XL',
  })!;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.CHAT_LLM_API_KEY = 'llave-de-groq';
    delete process.env.LOCAL_LLM_API_KEY;
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const [key, value] of [
      ['CHAT_LLM_API_KEY', saved.generic],
      ['LOCAL_LLM_API_KEY', saved.local],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('apaga el razonamiento, pasa la cabecera de ngrok y no manda la llave de la nube', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }), {
        status: 200,
      }),
    );

    await client.complete(local, [{ role: 'user', content: 'hola' }]);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe(`${NGROK}/v1/chat/completions`);
    expect(headers.Authorization).toBeUndefined();
    expect(headers['ngrok-skip-browser-warning']).toBe('1');
    expect(JSON.parse(init.body as string).chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('si el modelo local tiene llave propia, usa ésa', async () => {
    process.env.LOCAL_LLM_API_KEY = 'llave-local';
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 }),
    );

    await client.complete(local, [{ role: 'user', content: 'hola' }]);

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer llave-local');
  });

  it('lee los modelos que sirve el servidor para no tener que copiar el nombre', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: 'unsloth/Qwen3.5-35B-A3B-GGUF:UD-Q4_K_XL' }] }), { status: 200 }),
    );

    await expect(client.listModels(`${NGROK}/v1`)).resolves.toEqual(['unsloth/Qwen3.5-35B-A3B-GGUF:UD-Q4_K_XL']);
    expect(fetchMock.mock.calls[0][0]).toBe(`${NGROK}/v1/models`);
  });

  it('una URL vieja de ngrok se explica en el error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ERR_NGROK_3200', { status: 404 }));

    await expect(client.listModels(`${NGROK}/v1`)).rejects.toThrow('404');
  });
});
