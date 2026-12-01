# HelloTranslate

A self-hosted, model-agnostic translator powered by local and remote LLMs.

Vite · SolidJS · TypeScript · Tailwind CSS · daisyUI

## Features (early MVP)

- Responsive, two-pane text translation and streaming output.
- Compare two configured models, copy, swap languages, cancel requests and dark mode.
- Model adapters for Hy-MT3, Ollama TranslateGemma and general chat models.
- A small Node.js server keeps the inference URL and API key out of the browser.
- No database, telemetry, external frontend assets, or server-side translation history.
- Push-to-talk browser speech input (Chrome/Safari where supported).
- Web app manifest for home-screen installation. Offline translation is not supported.

## Run

Use Node.js 22 or Docker with Compose.

```sh
cp .env.example .env
# Edit .env: use real model aliases, your LiteLLM URL, a restricted API key and a strong password.
docker compose up --build -d
```

The Docker port is bound to localhost:8080. Put an HTTPS reverse proxy in front. The default application authentication is HTTP Basic with a single configured account; do not use it over cleartext public HTTP. Alternatively, protect every route with your own authentication proxy and explicitly set ALLOW_UNAUTHENTICATED=true with AUTH_PASSWORD unset. There is no user/account database yet.

When using Docker, the backend address must be reachable from inside the container: localhost inside a container does not refer to your host or another container. Use your existing LiteLLM service hostname/network or a reachable internal URL.

### Local development

```sh
npm install
npm run dev:api
# In another terminal:
npm run dev
npm test
npm run build
```

Open the URL shown by Vite. To run the production build locally, use npm start.

## Voice input

Select the spoken source language (not Auto), then hold the microphone button with a mouse, finger, or Space/Enter while the button is focused. Release to replace the source text with the recognized phrase and immediately translate it. The browser may ask for microphone/speech permission on first use. If the permission prompt interrupts the gesture, grant access and hold again.

The microphone is shown only in secure contexts (HTTPS or localhost) with a supported SpeechRecognition/webkitSpeechRecognition API. Browser support and continuous recognition behavior vary; Safari/iOS and Chrome need real-device testing. The browser may send audio to its own online speech service, even if your translation model is local. HelloTranslate does not capture or upload the audio to its own server. No new backend configuration is required.

Settings → Voice input exposes Continuous recognition (default: on) and Interim results (default: off). Interim text is previewed while holding the microphone, but only final recognized text is sent for translation after release. Cancelling or failing restores the previous input. With continuous recognition disabled, the browser may stop after a single phrase even while the button is held. Browser errors include the native error code and message if provided. Preferences are saved locally per browser/PWA.

Speech recognition is isolated in src/speech/ behind a stop/cancel interface so a server-side provider can be added later.

### iOS home-screen web app (PWA)

On a tested iPhone, browser speech recognition worked in Safari with Siri disabled, but the installed home-screen app immediately failed with `aborted` and the native message `Siri and Dictation are disabled`, even with keyboard Dictation enabled. Enabling Siri restored speech recognition in the PWA; disabling Siri reproduced the failure.

If you encounter this error, check **Settings → General → Keyboard → Dictation** and enable Siri under **Settings → Siri (or Apple Intelligence & Siri) → Talk to Siri**. If you prefer to keep Siri disabled, use the site in Safari instead. This is an observed iOS/WebKit limitation; behavior may differ by iOS version. Microphone permission alone was not sufficient in the tested configuration.

Related upstream issue: [WebKit bug #225298](https://bugs.webkit.org/show_bug.cgi?id=225298).


## Model configuration

MODELS_JSON is a JSON array of id (exact LiteLLM alias), label and adapter. Only listed models can be invoked. LITELLM_URL is an OpenAI-compatible API base ending in /v1 (without /chat/completions).

| Adapter | Intended backend |
| --- | --- |
| hy-mt3 | Hy-MT3 with standard chat completions |
| translategemma | Ollama TranslateGemma text template; requires explicit source language |
| generic | General instruction-tuned chat models, with auto source language option |

Reference templates: [Hy-MT3](https://huggingface.co/tencent/Hy-MT3-7B), [TranslateGemma on Ollama](https://ollama.com/library/translategemma). Original Transformers TranslateGemma structured messages are not implemented. The initial language list is a common subset, not the full coverage of every model. The Hy-MT3 adapter infers source from the text even when a source is selected.

## Privacy and limitations

Translations are sent to the configured upstream API. Configure LiteLLM logging, provider routing and retention appropriately; an upstream provider may process or retain text. Only use local upstream models for fully local processing. The app stores the theme preference locally, not translation history. Maximum input is 12,000 characters; up to four concurrent upstream requests are allowed. Use an authenticated reverse proxy and an appropriately restricted LiteLLM key with rate limits if exposing the service.

This is an early MVP. Live model integration, iOS installation, ARM64 Docker builds, and production security hardening still require validation. No license has been selected yet.

## Next steps

- Validate with live models, add integration and browser tests.
- Full language coverage per model, UI localization, optional server-side speech recognition, document translation.
- Per-user accounts if needed; optional server-side history with explicit consent.
