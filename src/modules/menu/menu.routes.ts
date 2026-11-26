import { Router } from "express";
import type { MenuController } from "./menu.controller.js";

// Les routes de la carte. Toutes PUBLIQUES au palier 1 (pas de requireAuth).
// Au palier 2, POST / PATCH / DELETE /dishes seront réservées à l'ADMIN (requireRole).
export function createMenuRouter(controller: MenuController) {
  const router = Router();

  router.get("/categories", controller.listCategories);
  router.get("/allergens", controller.listAllergens);
  router.get("/dishes", controller.listDishes);
  router.get("/dishes/:id", controller.getDish);

  return router;
}
