# zerodb-cloudflare-worker

Cloudflare Worker that proxies [ZeroDB](https://ainative.studio/products/zerodb) vector search at the edge — globally distributed, sub-50ms latency.

## Deploy in 30 seconds

```bash
# Install Wrangler
npm install -g wrangler

# Clone and configure
git clone https://github.com/AINative-Studio/zerodb-cloudflare-worker
cd zerodb-cloudflare-worker

# Set your ZeroDB API key as a secret
wrangler secret put ZERODB_API_KEY

# Deploy globally
wrangler deploy
```

## API

### `POST /search`

Searches by vector. Embed your text first and pass the embedding as `vector`.

```json
{
  "namespace": "my-docs",
  "vector": [0.1, 0.2, "..."],
  "top_k": 10
}
```

A `query` string is not supported — the upstream vector-search endpoint takes
no text field — and returns `400 text_query_unsupported`.

### `POST /upsert`
```json
{
  "id": "doc-1",
  "namespace": "my-docs",
  "content": "Document text",
  "vector": [0.1, 0.2, "..."],
  "metadata": {}
}
```

### `GET /health`
Returns `{ "status": "ok" }`.

## Resources

- [ZeroDB Docs](https://docs.ainative.studio)
- [AINative Studio](https://ainative.studio)
- [Cloudflare Workers](https://workers.cloudflare.com)
