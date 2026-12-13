# Hybrid AI Python Tutor Worker (`chsfg-tutor`)

This Cloudflare Worker proxies requests from the browser IDE (`https://stwho.github.io/chsfg-ide/`) to:

1. **Primary:** Google Gemini (`gemini-3.5-flash-lite`) when `GEMINI_API_KEY` is configured as a Worker secret.
2. **Automatic Fallback:** Cloudflare Workers AI (`@cf/qwen/qwen2.5-coder-32b-instruct`, with `@cf/google/gemma-4-26b-a4b-it` as secondary safety net).

## Attaching Your Free-Tier `GEMINI_API_KEY` Secret Privately

Never commit your Gemini API key into source code or GitHub. Add it directly in Cloudflare:

1. Open the **Cloudflare Dashboard** and go to **Workers & Pages**.
2. Select the **`chsfg-tutor`** Worker.
3. Go to **Settings > Variables and Secrets**.
4. Click **+ Add**, choose **Secret**, set Name to `GEMINI_API_KEY`, paste your Google AI Studio key, and click **Deploy / Save**.

Verify it is active by visiting `https://chsfg-tutor.mygdan.workers.dev/api/health` — `"geminiConfigured"` will change from `false` to `true`.

## Protection Built Into the Worker

- **Origin Lock:** Only requests with `Origin` in `ALLOWED_ORIGINS` (`https://stwho.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`) are accepted.
- **Per-Student Rate Limiter (`STUDENT_LIMITER`):** 4 requests per 60 seconds keyed by `IP + clientId` so students sharing one school Wi-Fi IP do not block each other.
- **Per-IP Ceiling (`CLASSROOM_LIMITER`):** 60 requests per 60 seconds per IP.
- **Server-Side Socratic System Prompt:** Enforces 3-step progressive hints and prevents handing out full solutions.
