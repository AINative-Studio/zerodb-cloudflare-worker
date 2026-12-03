/**
 * ZeroDB Cloudflare Worker
 * Edge proxy for ZeroDB vector search — sub-50ms globally
 *
 * Deploy: wrangler deploy
 * Docs: https://ainative.studio/products/zerodb
 */

export interface Env {
  ZERODB_API_KEY: string;
  ZERODB_BASE_URL?: string;
  ALLOWED_ORIGINS?: string;
}

const DEFAULT_BASE_URL = 'https://api.ainative.studio';

function corsHeaders(origin: string, allowed: string): HeadersInit {
  const allowedList = allowed ? allowed.split(',').map((o) => o.trim()) : ['*'];
  const isAllowed = allowedList.includes('*') || allowedList.includes(origin);
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '*';
    const allowed = env.ALLOWED_ORIGINS ?? '*';
    const cors = corsHeaders(origin, allowed);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const baseUrl = (env.ZERODB_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, '');

    // Route: POST /search — vector similarity search
    if (url.pathname === '/search' && request.method === 'POST') {
      const body = await request.json() as {
        namespace: string;
        query?: string;
        vector?: number[];
        top_k?: number;
      };

      // `query` (text) has no upstream equivalent: VectorSearchRequest requires
      // `vector` and declares no text field, so a text-only call could never
      // have worked. It previously forwarded `query` and returned the upstream
      // error, which read as a transient API fault rather than an unsupported
      // feature. Reject it here with an explanation instead.
      if (!body.vector && body.query) {
        return Response.json(
          {
            error: 'text_query_unsupported',
            detail:
              'This endpoint searches by vector only. Embed the text first, ' +
              'then pass the result as `vector`.',
          },
          { status: 400, headers: cors },
        );
      }

      if (!body.vector) {
        return Response.json(
          { error: 'vector_required', detail: '`vector` is required.' },
          { status: 400, headers: cors },
        );
      }

      const upstream = await fetch(`${baseUrl}/api/v1/public/v1/vectors/search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.ZERODB_API_KEY}`,
        },
        body: JSON.stringify({
          namespace: body.namespace,
          vector: body.vector,
          top_k: body.top_k ?? 10,
        }),
      });

      const data = await upstream.json();
      return Response.json(data, {
        status: upstream.status,
        headers: cors,
      });
    }

    // Route: POST /upsert — store a vector
    if (url.pathname === '/upsert' && request.method === 'POST') {
      const body = await request.json();

      const upstream = await fetch(`${baseUrl}/api/v1/public/v1/vectors/upsert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.ZERODB_API_KEY}`,
        },
        body: JSON.stringify(body),
      });

      const data = await upstream.json();
      return Response.json(data, {
        status: upstream.status,
        headers: cors,
      });
    }

    // Route: GET /health
    if (url.pathname === '/health') {
      return Response.json(
        { status: 'ok', service: 'zerodb-cloudflare-worker', version: '1.0.0' },
        { headers: cors }
      );
    }

    return Response.json(
      { error: 'Not found', routes: ['POST /search', 'POST /upsert', 'GET /health'] },
      { status: 404, headers: cors }
    );
  },
};
