import "dotenv/config";
import { loadConfig } from "./config.js";
import { getPrisma } from "./db.js";
import { createContainer } from "./container.js";
import { createApp } from "./app.js";
import { PrismaMenuRepository } from "./modules/menu/prisma-menu.repository.js";
import { PrismaUserRepository } from "./modules/users/user.repository.js";
import { PrismaOrderRepository } from "./modules/orders/order.repository.js";

const config = loadConfig();
const prisma = getPrisma(config.DATABASE_URL);

const container = createContainer(config, {
  users: new PrismaUserRepository(prisma),
  menu: new PrismaMenuRepository(prisma),
  orders: new PrismaOrderRepository(prisma),
});

createApp(container).listen(config.PORT, () => {
  console.log(`API sur http://localhost:${config.PORT}`);
});