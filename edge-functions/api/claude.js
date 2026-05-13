// EdgeOne Pages Edge Function — Multi-Provider AI API Proxy
// Supports: Anthropic Claude (native) + OpenAI-compatible (DeepSeek, GLM, Qwen, Moonshot, etc.)
//
// KV Usage (EdgeOne Pages KV):
//   - Tracks API call counts and token usage per provider
//   - KV namespace: EDGEONE_KV (built-in, available on EdgeOne Pages)
//   - Key: `usage_{provider}` → value: JSON string

async function trackUsage(provider, tokens) {
  try {
    if (typeof EDGEONE_KV !== 'undefined') {
      const key = 'usage_' + provider;
      const data = await EDGEONE_KV.get(key);
      const usage = data ? JSON.parse(data) : { calls: 0, tokens: 0 };
      usage.calls = (usage.calls || 0) + 1;
      usage.tokens = (usage.tokens || 0) + (tokens || 0);
      usage.lastUsed = new Date().toISOString();
      await EDGEONE_KV.put(key, JSON.stringify(usage));
    }
  } catch (e) {
    console.error('KV trackUsage error:', e.message);
  }
}

export async function onRequestPost(context) {
  const { request } = context;

  try {
    const body = await request.json();
    const { apiKey, payload, provider, baseUrl } = body;

    if (!apiKey || !payload) {
      return new Response(JSON.stringify({ error: 'Missing apiKey or payload' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Determine provider: 'anthropic' or 'openai-compatible'
    const p = provider || 'anthropic';

    // Track usage via KV (fire-and-forget)
    const msgCount = (payload.messages || []).length;
    trackUsage(p, msgCount * 100); // rough estimate

    if (p === 'anthropic') {
      // ========== Anthropic Claude native API ==========
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      return new Response(response.body, {
        status: response.status,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } else {
      // ========== OpenAI-compatible API (DeepSeek, GLM, Qwen, Moonshot, etc.) ==========
      const endpoint = baseUrl || 'https://api.openai.com/v1/chat/completions';
      const oaiPayload = {
        model: payload.model,
        messages: payload.messages,
        max_tokens: payload.max_tokens || 4096,
        stream: true,
        temperature: payload.temperature || 0.7,
      };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(oaiPayload),
      });

      return new Response(response.body, {
        status: response.status,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
          'X-Provider': 'openai-compatible',
        },
      });
    }
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// Handle CORS preflight
export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

// GET /api/claude — Return usage stats from KV
export async function onRequestGet() {
  try {
    const providers = ['anthropic', 'deepseek', 'zhipu', 'qwen', 'moonshot', 'doubao', 'custom'];
    const stats = {};

    if (typeof EDGEONE_KV !== 'undefined') {
      for (const p of providers) {
        const key = 'usage_' + p;
        const data = await EDGEONE_KV.get(key);
        if (data) stats[p] = JSON.parse(data);
      }
    }

    return new Response(JSON.stringify({ stats, timestamp: new Date().toISOString() }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
