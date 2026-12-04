import { defineConfig, loadEnv, type Plugin } from 'vite';
import { configDefaults } from 'vitest/config';

// В dev отдаём /api/analyze той же функцией, что и на Vercel. Ключ читается из .env.local
// только на стороне Node и в клиентский бандл не попадает (нет префикса VITE_).
function localApi(env: Record<string, string>): Plugin {
  return {
    name: 'rebrief-local-api',
    configureServer(server) {
      server.middlewares.use('/api/analyze', async (req, res) => {
        const { handleAnalyze } = await server.ssrLoadModule('/api/analyze.ts');
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const response: Response = await handleAnalyze(
          new Request('http://localhost/api/analyze', {
            method: req.method,
            headers: { 'content-type': 'application/json' },
            body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
          }),
          { GEMINI_API_KEY: env.GEMINI_API_KEY, GEMINI_MODEL: env.GEMINI_MODEL },
        );
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [localApi(loadEnv(mode, process.cwd(), ''))],
  test: { exclude: [...configDefaults.exclude, 'tests/e2e/**', '**/dist*/**'] },
}));
