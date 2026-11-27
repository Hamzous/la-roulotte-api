import "dotenv/config";
import { readFileSync } from "node:fs";
import { hashPassword } from "../src/fourni/auth/index.js";
import type { Role } from "../src/generated/prisma/enums.js";
import { getPrisma } from "../src/db.js";

// La forme du fichier donnees/menu.json fourni par le kit.
type Menu = {
  categories: { name: string; position: number }[];
  allergens: { code: string; label: string }[];
  dishes: {
    name: string;
    description: string;
    priceCents: number;
    category: string; // nom de la catégorie
    allergens: string[]; // codes des allergènes
    available: boolean;
    stock: number | null; // portions restantes, null = illimité
  }[];
  users: { email: string; name: string; password: string; role: Role }[];
};

const menu: Menu = JSON.parse(readFileSync(new URL("./menu.json", import.meta.url), "utf8"));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL manquant dans .env");
const prisma = getPrisma(databaseUrl);

async function main() {
  // 1. Vider la base : des enfants vers les parents, sinon les clés étrangères bloquent.
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.dish.deleteMany(); // vide aussi la table de liaison Dish ↔ Allergen
  await prisma.category.deleteMany();
  await prisma.allergen.deleteMany();
  await prisma.user.deleteMany();

  // 2. Catégories et allergènes
  await prisma.category.createMany({ data: menu.categories });
  await prisma.allergen.createMany({ data: menu.allergens });

  // 3. Plats, reliés à leur catégorie (1-n) et à leurs allergènes (n-n) par leurs clés uniques
  for (const d of menu.dishes) {
    await prisma.dish.create({
      data: {
        name: d.name,
        description: d.description,
        priceCents: d.priceCents,
        available: d.available,
        stock: d.stock,
        category: { connect: { name: d.category } },
        allergens: { connect: d.allergens.map((code) => ({ code })) },
      },
    });
  }

  // 4. Comptes de démonstration, mots de passe hachés (jamais en clair en base)
  for (const u of menu.users) {
    await prisma.user.create({
      data: { email: u.email, name: u.name, role: u.role, passwordHash: await hashPassword(u.password) },
    });
  }

  console.log(
    `Seed terminé : ${menu.categories.length} catégories, ${menu.allergens.length} allergènes, ` +
      `${menu.dishes.length} plats, ${menu.users.length} comptes.`,
  );
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
