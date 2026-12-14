import { Router } from 'express';
import { z } from 'zod';

import type { Ctx } from '../context';
import { me, requireAuth } from '../middleware/auth';
import { issueChallenge, registerIosKey } from '../services/attestation';

/** App Attest key registration (iOS). Android needs no registration: each upload carries a Play Integrity token. */
export function attestRoutes(ctx: Ctx) {
  const r = Router();
  const auth = requireAuth(ctx);

  r.get('/attest/challenge', auth, async (req, res) => {
    res.json({ challenge: await issueChallenge(ctx, me(req)) });
  });

  r.post('/attest/ios', auth, async (req, res) => {
    const body = z
      .object({
        keyId: z.string().min(1).max(200),
        attestation: z.string().min(1).max(20_000),
        challenge: z.string().min(1).max(200),
      })
      .parse(req.body);
    await registerIosKey(ctx, me(req), body);
    res.status(204).end();
  });

  return r;
}
