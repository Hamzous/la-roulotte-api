import "dotenv/config";
import { loadConfig } from "./config.js";
import { createContainer } from "./container.js";
import { createApp } from "./app.js";
import { InMemoryUserRepository } from "./modules/users/user.repository.js";

const config = loadConfig();

// Temporaire : en mémoire tant que Prisma n'est pas en place
const container = createContainer(config, { users: new InMemoryUserRepository() });

createApp(container).listen(config.PORT, () => {
  console.log(`API sur http://localhost:${config.PORT}`);
});