import type { Request, Response } from "express";
import { createDishSchema, dishListQuerySchema, idParamSchema, updateDishSchema } from "./menu.dto.js";
import type { MenuService } from "./menu.service.js";

// Le controller fait le lien HTTP ↔ métier :
// 1. valide l'entrée (Zod → 400 si invalide), 2. appelle le service, 3. renvoie la réponse.
// Pas de try/catch : Express 5 transmet tout seul les erreurs des fonctions async au gestionnaire d'erreurs.
export class MenuController {
  constructor(private readonly service: MenuService) {}

  // Fonctions fléchées : `this` reste lié quand Express appelle la méthode.
  listCategories = async (_req: Request, res: Response) => {
    res.json(await this.service.listCategories());
  };

  listAllergens = async (_req: Request, res: Response) => {
    res.json(await this.service.listAllergens());
  };

  listDishes = async (req: Request, res: Response) => {
    const query = dishListQuerySchema.parse(req.query);
    res.json(await this.service.listDishes(query));
  };

  getDish = async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(await this.service.getDish(id));
  };

    // ─── Palier 2 : administration (ADMIN) ───

  createDish = async (req: Request, res: Response) => {
    const body = createDishSchema.parse(req.body);
    const dish = await this.service.createDish(body);
    res.status(201).location(`/dishes/${dish.id}`).json(dish);
  };

  updateDish = async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    const body = updateDishSchema.parse(req.body);
    res.json(await this.service.updateDish(id, body));
  };

  deleteDish = async (req: Request, res: Response) => {
    const { id } = idParamSchema.parse(req.params);
    await this.service.deleteDish(id);
    res.status(204).end();
  };
}
