import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { createContainer } from "../src/container.js";
import { hashPassword } from "../src/fourni/auth/index.js";
import { InMemoryMenuRepository } from "../src/modules/menu/menu.repository.js";
import { InMemoryUserRepository } from "../src/modules/users/user.repository.js";
import { menuData } from "./fixtures/menu.js";
import { noOrders } from "./fixtures/orders.js";

// Palier 2 : administration de la carte, en HTTP (Supertest) avec des repositories EN MÉMOIRE.

const testConfig: Config = {
  PORT: 0,
  DATABASE_URL: "file:./test.db",
  JWT_SECRET: "secret-de-test-assez-long",
  JWT_EXPIRES_IN: "1h",
  CORS_ORIGIN: "http://localhost:5173",
};

let app: Express;
let adminToken: string;
let staffToken: string;

async function login(email: string) {
  const res = await request(app).post("/auth/login").send({ email, password: "MotDePasse123!" });
  return res.body.token as string;
}

beforeEach(async () => {
  const users = new InMemoryUserRepository();
  const passwordHash = await hashPassword("MotDePasse123!");
  await users.create({ email: "admin@test.fr", name: "Admin", role: "ADMIN", passwordHash });
  await users.create({ email: "staff@test.fr", name: "Cuisine", role: "STAFF", passwordHash });

  // Le plat 2 (Le Classique) a déjà été commandé
  const menu = new InMemoryMenuRepository({ ...menuData, orderedDishIds: [2] });
  app = createApp(createContainer(testConfig, { users, menu, orders: noOrders }));
  adminToken = await login("admin@test.fr");
  staffToken = await login("staff@test.fr");
});

const newDish = { name: "Tarte citron", priceCents: 450, categoryId: 1, allergens: ["gluten"] };

describe("POST /dishes", () => {
  it("401 sans token, 403 pour la cuisine", async () => {
    expect((await request(app).post("/dishes").send(newDish)).status).toBe(401);
    const res = await request(app).post("/dishes").set("Authorization", `Bearer ${staffToken}`).send(newDish);
    expect(res.status).toBe(403);
  });

  it("201 + Location + valeurs par défaut", async () => {
    const res = await request(app).post("/dishes").set("Authorization", `Bearer ${adminToken}`).send(newDish);
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/dishes/${res.body.id}`);
    expect(res.body).toMatchObject({ description: "", available: true, stock: null, allergens: [{ code: "gluten" }] });
  });

  it("nom déjà pris → 409, catégorie inconnue → 422, champ inconnu → 400", async () => {
    const post = (body: object) => request(app).post("/dishes").set("Authorization", `Bearer ${adminToken}`).send(body);
    expect((await post({ ...newDish, name: "Le Classique" })).body.error.code).toBe("CONFLICT");
    expect((await post({ ...newDish, categoryId: 999 })).body.error.code).toBe("INVALID_REFERENCE");
    expect((await post({ ...newDish, allergens: ["kryptonite"] })).body.error.code).toBe("INVALID_REFERENCE");
    expect((await post({ ...newDish, promo: true })).status).toBe(400);
  });
});

describe("PATCH /dishes/:id", () => {
  it("modifie seulement les champs envoyés ; corps vide → 400", async () => {
    const patch = (body: object) => request(app).patch("/dishes/3").set("Authorization", `Bearer ${adminToken}`).send(body);
    const res = await patch({ priceCents: 999 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ priceCents: 999, name: "Burger végé" });
    expect((await patch({})).status).toBe(400);
  });
});

describe("DELETE /dishes/:id", () => {
  it("204 pour un plat jamais commandé, 409 pour un plat déjà commandé, 404 sinon", async () => {
    const del = (id: number) => request(app).delete(`/dishes/${id}`).set("Authorization", `Bearer ${adminToken}`);
    expect((await del(3)).status).toBe(204);
    expect((await del(3)).status).toBe(404);
    expect((await del(2)).body.error.code).toBe("CONFLICT");
  });
});