const DIRECTOR = '@cf/google/gemma-4-26b-a4b-it';
const NARRATOR = '@cf/deepgram/aura-1';

export default {
  async fetch(request, env) {
    if (!env.SPACE_AI_KEY || request.headers.get('Authorization') !== `Bearer ${env.SPACE_AI_KEY}`) {
      return new Response('Unauthorized', { status: 401 });
    }
    const route = new URL(request.url).pathname;
    if (request.method !== 'POST' || !['/plan', '/voice'].includes(route)) {
      return new Response('Unknown operation', { status: 404 });
    }
    const body = await request.text();
    if (body.length > 7000) return new Response('Input too large', { status: 413 });
    try {
      const input = JSON.parse(body);
      if (route === '/voice') {
        if (typeof input.text !== 'string' || input.text.length < 20 || input.text.length > 240) {
          return new Response('Invalid narration segment', { status: 400 });
        }
        const audio = await env.AI.run(NARRATOR, { text: input.text, speaker: 'zeus', encoding: 'mp3' }, { returnRawResponse: true });
        if (!audio.ok) return new Response('Narration unavailable', { status: 503 });
        return new Response(audio.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
      }
      const prompt = `Write a sourced astronomy YouTube Short for VDstudio using only the facts below. Make one strong opening question and resolve it by the final scene. Distinguish visualizations, false color and direct observations correctly. Never invent a quote, claim or asset. Use plain English with ASCII punctuation and spell out scientific expressions. Keep the title under 88 characters. Return one JSON object with title and scenes. Exactly five scenes. Each scene has asset_id from the available assets list, caption of 8 to 45 characters, and voice of 16 to 21 short words. Use both assets and choose footage that illustrates the line. Maximum 610 characters of narration in total. No markdown.\n${JSON.stringify(input)}`;
      const response = await env.AI.run(DIRECTOR, {
        messages: [{ role: 'user', content: prompt }], max_completion_tokens: 850,
        response_format: { type: 'json_object' }, temperature: 0.35,
      });
      const output = response.choices?.[0]?.message?.content ?? response.response;
      if (typeof output !== 'string') throw new TypeError('Missing model output');
      const text = output.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
      return Response.json(JSON.parse(text));
    } catch (error) {
      if (/quota|daily limit|neurons/i.test(String(error))) {
        return new Response('Workers AI quota reached', { status: 429 });
      }
      return new Response('Workers AI request failed', { status: 502 });
    }
  },
};
