import type { Request, Response } from "express";
import { createDishSchema, dishListQuerySchema, idParamSchema } from "./menu.dto.js";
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

  // POST /dishes (ADMIN) → 201 + en-tête Location vers le plat créé
  createDish = async (req: Request, res: Response) => {
    const input = createDishSchema.parse(req.body);
    const dish = await this.service.createDish(input);
    res.status(201).location(`/dishes/${dish.id}`).json(dish);
  };
}
