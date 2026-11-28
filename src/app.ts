import express from "express";
import { authErrorHandler, installSecurity } from "./fourni/auth/index.js";
import { createMenuRouter } from "./modules/menu/menu.routes.js";
import { errorHandler, notFound } from "./shared/errors.js";
import type { Container } from "./container.js";
import { createOrderRouter } from "./modules/orders/order.routes.js";
import { requestIdMiddleware } from "./shared/request-id.js";
import { eventsRouter } from "./modules/events/events.routes.js";
import { eventBus } from "./container.js";


// Factory : fabrique l'app Express (vraie BDD ou mémoire pour les tests)
export function createApp(container: Container) {
  const app = express();
  app.use(requestIdMiddleware);

  // 1. Sécurité (Helmet, CORS, JSON) — avant les routes
  installSecurity(app, { corsOrigin: container.config.CORS_ORIGIN });

  // 2. Routes
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/auth", container.auth.router); // connexion
  app.use(createMenuRouter(container.menuController, container.auth)); // carte : lecture publique, écriture ADMIN
  app.use(createOrderRouter(container.orderController, container.auth)); // commandes : connecté
  app.use("/events", eventsRouter(eventBus, container.auth.requireAuth));

  // 3. Aucune route trouvée → 404
  app.use(notFound);

  // 4. Erreurs → JSON { error: { code, message } }
  app.use(authErrorHandler);
  app.use(errorHandler);

  return app;
}
