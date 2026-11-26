import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

// L'erreur « métier » de l'application.
// Les services la lancent, sans jamais toucher à req/res.
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

// Quand aucune route ne correspond : 404 au format du contrat.
export const notFound: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", "Ressource introuvable"));
};

// Le gestionnaire d'erreurs UNIQUE de l'application, placé en tout dernier.
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // 1. Nos erreurs métier
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined && { details: err.details }),
      },
    });
    return;
  }

  // 2. Les erreurs de validation Zod → 400
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Données invalides",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
    });
    return;
  }

  // 3. Tout le reste : erreur imprévue → 500, sans détail technique
  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Erreur interne du serveur" } });
};