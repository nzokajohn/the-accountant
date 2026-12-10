// Shared online AI helper: tries configured APIs (Gemini -> Groq -> OpenRouter) then keyless Pollinations fallback.

export const parseAiJsonText = (rawText) => {
  const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(cleaned);
};

export async function callAiJson({ prompt, geminiApiKey = '', inlineData = null, temperature }) {
  const errors = [];

  // 1. Google Gemini (if key configured in .env or passed)
  if (geminiApiKey) {
    try {
      const parts = [{ text: prompt }];
      if (inlineData) parts.push({ inlineData });
      const generationConfig = { responseMimeType: 'application/json' };
      if (temperature !== undefined) generationConfig.temperature = temperature;
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }], generationConfig })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return parseAiJsonText(text);
      }
      errors.push(`Gemini ${res.status}`);
    } catch (err) {
      errors.push(`Gemini: ${err.message}`);
    }
  }

  // 2. Groq free tier (text tasks when GROQ_API_KEY is configured in .env)
  if (process.env.GROQ_API_KEY && !inlineData) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
          ...(temperature !== undefined ? { temperature } : {})
        })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) return parseAiJsonText(text);
      }
      errors.push(`Groq ${res.status}`);
    } catch (err) {
      errors.push(`Groq: ${err.message}`);
    }
  }

  // 3. OpenRouter free tier (if OPENROUTER_API_KEY is configured in .env)
  if (process.env.OPENROUTER_API_KEY && (!inlineData || inlineData.mimeType?.startsWith('image/'))) {
    try {
      const content = inlineData
        ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${inlineData.mimeType};base64,${inlineData.data}` } }]
        : prompt;
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
        body: JSON.stringify({
          model: process.env.OPENROUTER_MODEL || 'google/gemma-3-27b-it:free',
          messages: [{ role: 'user', content }],
          response_format: { type: 'json_object' },
          ...(temperature !== undefined ? { temperature } : {})
        })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) return parseAiJsonText(text);
      }
      errors.push(`OpenRouter ${res.status}`);
    } catch (err) {
      errors.push(`OpenRouter: ${err.message}`);
    }
  }

  // 4. Pollinations free keyless online fallback (text & image OCR, Docker-ready)
  if (!inlineData || inlineData.mimeType?.startsWith('image/')) {
    try {
      const content = inlineData
        ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${inlineData.mimeType};base64,${inlineData.data}` } }]
        : prompt;
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai',
          messages: [{ role: 'user', content }],
          response_format: { type: 'json_object' },
          ...(temperature !== undefined ? { temperature } : {})
        })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) return parseAiJsonText(text);
      }
      errors.push(`Pollinations ${res.status}`);
    } catch (err) {
      errors.push(`Pollinations: ${err.message}`);
    }
  }

  throw new Error(`No AI provider succeeded (${errors.join(', ') || 'unsupported file format without Gemini API key'})`);
}
