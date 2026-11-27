import express from "express";
import { authErrorHandler, installSecurity } from "./fourni/auth/index.js";
import { createMenuRouter } from "./modules/menu/menu.routes.js";
import { errorHandler, notFound } from "./shared/errors.js";
import type { Container } from "./container.js";
import { createOrderRouter } from "./modules/orders/order.routes.js";
// Factory : fabrique une application Express à partir d'un container.
// Les tests appellent createApp() avec des repositories en mémoire.
export function createApp(container: Container) {
  const app = express();

  // 1. Sécurité (Helmet, CORS, parseur JSON 100 ko) — AVANT les routes
  installSecurity(app, { corsOrigin: container.config.CORS_ORIGIN });

  // 2. Routes
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/auth", container.auth.router);
  app.use(createMenuRouter(container.menuController, container.auth)); // carte : lecture publique, admin protégé
  app.use(createOrderRouter(container.orderController, container.auth)); // commandes : connecté

  // 3. Aucune route n'a répondu → 404
  app.use(notFound);

  // 4. Erreurs : d'abord celles du module auth (et JSON invalide), puis les nôtres
  app.use(authErrorHandler);
  app.use(errorHandler);

  return app;
}