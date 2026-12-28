import { app } from "./app";
import { backup } from "./backup";

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    const key = await backup(env, event.scheduledTime);
    console.log(JSON.stringify({ level: "info", message: "backup written", key }));
  },
} satisfies ExportedHandler<Env>;
