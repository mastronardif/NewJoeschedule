import { createApp } from "./app.js";
import { createPool, createStore } from "./store.js";

const store = createStore(createPool());
await store.migrate();
await store.seedIfEmpty();

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";

createApp(store).listen(port, host, () => {
  console.log(`JoeSchedule listening on ${host}:${port}`);
});

// Node ignores this signal by default when it runs as a container's main process.
process.on("SIGTERM", () => process.exit(0));
