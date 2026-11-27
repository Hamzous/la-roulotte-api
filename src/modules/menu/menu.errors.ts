import { AppError } from "../../shared/errors.js";

// Les erreurs métier de la carte, écrites une seule fois (utilisées par le service ET le repository Prisma).

// 409 : le nom d'un plat est unique (@unique dans le schéma)
export const dishNameTaken = () => new AppError(409, "CONFLICT", "Un plat porte déjà ce nom");

// 422 : la catégorie ou un code allergène n'existe pas
export const invalidReference = (details: { path: string; message: string }[]) =>
  new AppError(422, "INVALID_REFERENCE", "Catégorie ou allergène inconnu", details);
