import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import http from "node:http";
import { EventBus } from "../src/shared/event.js";
import { app } from "../src/app.js";
import { eventBus } from "../src/container.js";
import { createHmac } from "node:crypto";

const signTestToken = ({ id, role }: { id: string; role: string }) => {
  const encoded = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encoded({ alg: "HS256", typ: "JWT" });
  const payload = encoded({ id, role, iat: Math.floor(Date.now() / 1000) });
  const unsigned = `${header}.${payload}`;
  const secret = process.env.JWT_SECRET ?? "test-secret";
  const signature = createHmac("sha256", secret)
    .update(unsigned)
    .digest("base64url");

  return `${unsigned}.${signature}`;
};

describe("Palier 3 - Events, SSE et X-Request-Id", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("EventBus : subscribe renvoie une fonction de désabonnement et publish notifie les abonnés", () => {
    const bus = new EventBus();
    const received: string[] = [];

    const unsubscribe = bus.subscribe("order.created", (order) => {
      received.push(String(order.id));
    });

    bus.publish("order.created", { id: 1, status: "RECEIVED" } as never);
    unsubscribe();
    bus.publish("order.created", { id: 2, status: "RECEIVED" } as never);

    expect(received).toEqual(["1"]);
  });

  it("X-Request-Id : présent sur 200, 404 et erreurs", async () => {
    const notFoundRes = await request(app).get("/route-inexistante-404");
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers["x-request-id"]).toBeTruthy();

    const customId = "req-test-12345";
    const echoRes = await request(app)
      .get("/route-inexistante-404")
      .set("X-Request-Id", customId);
    expect(echoRes.headers["x-request-id"]).toBe(customId);
  });

  it("GET /events : retourne 401 sans token", async () => {
    const res = await request(app).get("/events");
    expect(res.status).toBe(401);
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("GET /events : filtre order.created (STAFF/ADMIN vs CLIENT) et order.updated (propriétaire vs autre client)", async () => {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Adresse serveur invalide");
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const staffToken = signTestToken({ id: "u-staff", role: "STAFF" });
    const ownerToken = signTestToken({ id: "1", role: "CUSTOMER" });
    const otherClientToken = signTestToken({
      id: "2",
      role: "CUSTOMER",
    });

    const openStream = (token: string) => {
      const controller = new AbortController();
      const chunks: string[] = [];

      const promise = fetch(`${baseUrl}/events`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      }).then(async (res) => {
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("text/event-stream");
        if (!res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            chunks.push(decoder.decode(value, { stream: true }));
          }
        } catch {
          // Interrompu par abort() en fin de test
        }
      });

      return {
        chunks,
        close: () => {
          controller.abort();
          return promise;
        },
      };
    };

    const staffStream = openStream(staffToken);
    const ownerStream = openStream(ownerToken);
    const otherStream = openStream(otherClientToken);

    await new Promise((r) => setTimeout(r, 50));

    eventBus.publish("order.created", {
      id: 10,
      userId: 1,
      status: "RECEIVED",
    } as never);

    eventBus.publish("order.updated", {
      id: 10,
      userId: 1,
      status: "READY",
    } as never);

    await new Promise((r) => setTimeout(r, 50));

    await Promise.all([
      staffStream.close(),
      ownerStream.close(),
      otherStream.close(),
      new Promise<void>((resolve) => server.close(() => resolve())),
    ]);

    const staffText = staffStream.chunks.join("");
    const ownerText = ownerStream.chunks.join("");
    const otherText = otherStream.chunks.join("");

    expect(staffText).toContain("event: order.created\n");
    expect(staffText).toContain('data: {"id":10,"userId":1,"status":"RECEIVED"}\n\n');
    expect(staffText).toContain("event: order.updated\n");

    expect(ownerText).not.toContain("event: order.created");
    expect(ownerText).toContain("event: order.updated\n");
    expect(ownerText).toContain('"status":"READY"');

    expect(otherText).not.toContain("event: order.created");
    expect(otherText).not.toContain("event: order.updated");
  });
});