import { type RequestHandler, Router } from 'express';
import { z } from 'zod';

import type { Ctx } from '../../context';
import { playerFilters } from '../../domain/enums';
import type { AdminPlayerDetail, AdminPlayerRow } from '../../dto/admin';
import { resetUsername } from '../../services/account';
import { listPlayers, playerDetail } from '../../services/admin-players';

const idParam = (id: unknown) => z.uuid().parse(id);

/** The Players page: search players, see one player's record, reset a username. Ban and the rest are in moderation.ts. */
export function playerRoutes(ctx: Ctx, admin: RequestHandler) {
  const r = Router();

  r.get('/admin/players', admin, async (req, res) => {
    const q = z
      .object({
        q: z.string().max(100).optional(),
        filter: z.enum(playerFilters).default('all'),
        offset: z.coerce.number().int().min(0).max(100_000).default(0),
      })
      .parse(req.query);
    res.json((await listPlayers(ctx, q)) satisfies AdminPlayerRow[]);
  });

  r.get('/admin/players/:id', admin, async (req, res) => {
    res.json((await playerDetail(ctx, idParam(req.params.id))) satisfies AdminPlayerDetail);
  });

  r.post('/admin/users/:id/reset-username', admin, async (req, res) => {
    await resetUsername(ctx, idParam(req.params.id));
    res.status(204).end();
  });

  return r;
}
