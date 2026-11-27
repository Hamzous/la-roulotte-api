import { Router } from "express";
import type { Auth } from "../../fourni/auth/index.js";
import type { MenuController } from "./menu.controller.js";

// Les routes de la carte.
// Lecture : PUBLIQUE (pas de requireAuth).
// Administration (palier 2) : connecté (401 sinon) ET rôle ADMIN (403 sinon).
export function createMenuRouter(controller: MenuController, auth: Auth) {
  const router = Router();
  const adminOnly = [auth.requireAuth, auth.requireRole("ADMIN")];

  router.get("/categories", controller.listCategories);
  router.get("/allergens", controller.listAllergens);
  router.get("/dishes", controller.listDishes);
  router.get("/dishes/:id", controller.getDish);

  router.post("/dishes", ...adminOnly, controller.createDish);

  return router;
}
