import { PostgresStore, prepareDatabase } from "@lumen/db";
import { listen } from "@lumen/http";
import { createActionsServer } from "./server.js";

const urls = await prepareDatabase();
const store = new PostgresStore(urls.actions);
const port = Number(process.env.PORT ?? 4002);

listen(createActionsServer(store), port).then((bound) => {
  console.log(`actions listening on ${bound}`);
});
