import "dotenv/config";
import { loadConfig } from "./config.js";
import { getPrisma } from "./db.js";
import { createContainer } from "./container.js";
import { createApp } from "./app.js";
import { PrismaUserRepository } from "./modules/users/user.repository.js";

const config = loadConfig();
const prisma = getPrisma(config.DATABASE_URL);

const container = createContainer(config, {
  users: new PrismaUserRepository(prisma),
});

createApp(container).listen(config.PORT, () => {
  console.log(`API sur http://localhost:${config.PORT}`);
});