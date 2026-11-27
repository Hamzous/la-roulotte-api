import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { createContainer } from "../src/container.js";
import { hashPassword, type Role } from "../src/fourni/auth/index.js";
import { InMemoryMenuRepository } from "../src/modules/menu/menu.repository.js";
import { InMemoryUserRepository } from "../src/modules/users/user.repository.js";
import { menuData } from "./fixtures/menu.js";
import { noOrders } from "./fixtures/orders.js";

// Tests HTTP de l'administration de la carte (palier 2), toujours SANS base de données.

const testConfig: Config = {
  PORT: 0,
  DATABASE_URL: "file:./test.db",
  JWT_SECRET: "secret-de-test-assez-long",
  JWT_EXPIRES_IN: "1h",
  CORS_ORIGIN: "http://localhost:5173",
};

const PASSWORD = "motdepasse-123";
let passwordHash: string;
let app: Express;
let users: InMemoryUserRepository;

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD); // bcrypt est lent : on hache une seule fois
});

beforeEach(() => {
  users = new InMemoryUserRepository();
  app = createApp(createContainer(testConfig, { users, menu: new InMemoryMenuRepository(menuData), orders: noOrders }));
});

// Crée un compte avec ce rôle, se connecte, renvoie l'en-tête Authorization
async function authAs(role: Role) {
  const email = `${role.toLowerCase()}@test.fr`;
  await users.create({ email, name: role, passwordHash, role });
  const login = await request(app).post("/auth/login").send({ email, password: PASSWORD });
  return `Bearer ${login.body.token}`;
}

// Un plat valide : seulement les champs obligatoires du contrat
const nouveauPlat = { name: "Le Végétarien", priceCents: 1200, categoryId: 1 };

describe("POST /dishes", () => {
  it("sans token → 401", async () => {
    const res = await request(app).post("/dishes").send(nouveauPlat);
    expect(res.status).toBe(401);
  });

  it("client (CUSTOMER) → 403 FORBIDDEN", async () => {
    const res = await request(app).post("/dishes").set("Authorization", await authAs("CUSTOMER")).send(nouveauPlat);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("ADMIN → 201, en-tête Location, valeurs par défaut du contrat, et le plat existe ensuite", async () => {
    const res = await request(app)
      .post("/dishes")
      .set("Authorization", await authAs("ADMIN"))
      .send({ ...nouveauPlat, allergens: ["gluten", "lait"] });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/dishes/${res.body.id}`);
    expect(res.body).toMatchObject({
      name: "Le Végétarien",
      description: "", // défaut
      available: true, // défaut
      stock: null, // défaut : illimité
      category: { id: 1, name: "Burgers" },
    });
    expect(res.body.allergens.map((a: { code: string }) => a.code)).toEqual(["gluten", "lait"]);

    const lu = await request(app).get(res.headers.location);
    expect(lu.status).toBe(200);
    expect(lu.body.name).toBe("Le Végétarien");
  });

  it("nom déjà pris → 409 CONFLICT", async () => {
    const res = await request(app)
      .post("/dishes")
      .set("Authorization", await authAs("ADMIN"))
      .send({ ...nouveauPlat, name: "Le Classique" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("catégorie ou allergène inconnu → 422 INVALID_REFERENCE avec le détail", async () => {
    const res = await request(app)
      .post("/dishes")
      .set("Authorization", await authAs("ADMIN"))
      .send({ ...nouveauPlat, categoryId: 99, allergens: ["gluten", "kryptonite"] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INVALID_REFERENCE");
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(["categoryId", "allergens"]);
  });

  it("champ inconnu (mass assignment) → 400", async () => {
    const res = await request(app)
      .post("/dishes")
      .set("Authorization", await authAs("ADMIN"))
      .send({ ...nouveauPlat, id: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("prix hors limites ou stock négatif → 400", async () => {
    const admin = await authAs("ADMIN");
    const prix = await request(app).post("/dishes").set("Authorization", admin).send({ ...nouveauPlat, priceCents: 10 });
    const stock = await request(app).post("/dishes").set("Authorization", admin).send({ ...nouveauPlat, stock: -1 });
    expect(prix.status).toBe(400);
    expect(stock.status).toBe(400);
  });
});
