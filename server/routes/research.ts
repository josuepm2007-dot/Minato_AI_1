import { Router } from 'express';
import { z } from 'zod';
import { redactSecrets } from '../cryptoVault.ts';
import type { ResearchHub } from '../capabilities/researchHub.ts';
import {
  getDefaultResearchCache,
  webFetchForResearch,
} from '../capabilities/webResearch.ts';
import { parseWithSchema } from '../validation.ts';

const researchSearchSchema = z.object({
  query: z.string().trim().min(1, 'La consulta de búsqueda es obligatoria.').max(2000),
  engines: z.array(z.string().trim().max(40)).max(10).optional(),
  maxResultsPerEngine: z.coerce.number().int().min(1).max(10).optional(),
  maxTotalHits: z.coerce.number().int().min(1).max(25).optional(),
  language: z.string().trim().max(16).optional(),
  bypassCache: z.boolean().optional(),
});

const researchFetchSchema = z.object({
  url: z.string().trim().url('URL inválida.').max(1000),
  maxChars: z.coerce.number().int().min(400).max(24_000).optional(),
  bypassCache: z.boolean().optional(),
});

const researchDeepSchema = z.object({
  query: z.string().trim().min(1, 'La consulta de investigación es obligatoria.').max(8000),
  mode: z.enum(['auto', 'off', 'web', 'deep', 'repos']).default('auto'),
  urls: z.array(z.string().trim().max(1000)).max(6).optional(),
  engines: z.array(z.string().trim().max(40)).max(10).optional(),
  language: z.string().trim().max(16).optional(),
  maxDepth: z.enum(['quick', 'deep']).optional(),
});

export function createResearchRouter(researchHub: ResearchHub): Router {
  const router = Router();

  router.get('/engines', (_req, res) => {
    res.json({
      engines: researchHub.getSearchRegistry().listAdapters(),
      cache: getDefaultResearchCache().getStats(),
    });
  });

  router.post('/search', async (req, res) => {
    try {
      const parsed = parseWithSchema(researchSearchSchema, req.body || {});
      const result = await researchHub.getSearchRegistry().searchMultiEngine(parsed.query, {
        engines: parsed.engines,
        maxResultsPerEngine: parsed.maxResultsPerEngine,
        maxTotalHits: parsed.maxTotalHits,
        language: parsed.language,
        bypassCache: parsed.bypassCache,
      });
      res.json({ ok: true, ...result });
    } catch (err: unknown) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  });

  router.post('/fetch', async (req, res) => {
    try {
      const parsed = parseWithSchema(researchFetchSchema, req.body || {});
      const result = await webFetchForResearch(parsed.url, {
        maxChars: parsed.maxChars,
        bypassCache: parsed.bypassCache,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  });

  router.post('/deep', async (req, res) => {
    try {
      const parsed = parseWithSchema(researchDeepSchema, req.body || {});
      const bundle = await researchHub.runResearch({
        query: parsed.query,
        mode: parsed.mode,
        urls: parsed.urls,
        engines: parsed.engines,
        language: parsed.language,
        maxDepth: parsed.maxDepth,
      });
      res.json({ ok: true, research: bundle });
    } catch (err: unknown) {
      res.status(400).json({
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  });

  router.post('/cache/clear', (_req, res) => {
    getDefaultResearchCache().clear();
    res.json({ ok: true, cache: getDefaultResearchCache().getStats() });
  });

  return router;
}
