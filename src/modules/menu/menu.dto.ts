import { z } from "zod";
import { paginationQuery } from "../../shared/pagination.js";
import type { AllergenRecord, CategoryRecord, DishRecord } from "./menu.repository.js";

// ─── DTO d'ENTRÉE : schémas Zod stricts ──────────────────────────────────────
// strictObject : un paramètre inconnu est refusé (400 VALIDATION_ERROR).

// GET /dishes?category=&available=&allergenFree=&q=&page=&pageSize=
export const dishListQuerySchema = z.strictObject({
  category: z.coerce.number().int().min(1).optional(), // id de catégorie
  // ⚠️ pas z.coerce.boolean() : il transformerait la chaîne "false" en true
  available: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  // "gluten,lait" → ["gluten", "lait"]
  allergenFree: z
    .string()
    .transform((s) =>
      s
        .split(",")
        .map((code) => code.trim())
        .filter(Boolean),
    )
    .optional(),
  q: z.string().trim().max(50).optional(),
  ...paginationQuery, // page (≥ 1, défaut 1) et pageSize (1 à 50, défaut 20)
});

export type DishListQuery = z.infer<typeof dishListQuerySchema>;

// :id dans l'URL — entier strictement positif (sinon 400)
export const idParamSchema = z.strictObject({
  id: z.coerce.number().int().positive(),
});

// ─── DTO de SORTIE : la forme exacte du contrat ──────────────────────────────
// On recopie champ par champ : rien d'autre ne sort (pas de categoryId interne…).

export function toCategoryDto(c: CategoryRecord) {
  return { id: c.id, name: c.name, position: c.position };
}

export function toAllergenDto(a: AllergenRecord) {
  return { id: a.id, code: a.code, label: a.label };
}

export function toDishDto(d: DishRecord) {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    priceCents: d.priceCents,
    available: d.available,
    stock: d.stock,
    category: { id: d.category.id, name: d.category.name },
    allergens: d.allergens.map((a) => ({ code: a.code, label: a.label })),
  };
}

export type DishDto = ReturnType<typeof toDishDto>;
