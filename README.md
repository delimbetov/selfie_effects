# Selfie Effects

A browser WebGPU demo that applies real-time shader effects to a selfie camera stream. It also supports deterministic image and pattern sources for development and testing.

## Run

```bash
npm install
npm run dev
```

Open the URL printed by Vite in a browser with WebGPU support and allow camera access.

Useful source modes:

- Camera: `/`
- Generated image: `/?source=image`
- Test pattern: `/?source=pattern`

## Test

```bash
npm test
npm run build
```
