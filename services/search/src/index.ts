import { prepareDatabase, SearchReader } from "@lumen/db";
import { listen } from "@lumen/http";
import { createSearchServer } from "./server.js";

const urls = await prepareDatabase();
const reader = new SearchReader(urls.search);
const port = Number(process.env.PORT ?? 4001);

listen(createSearchServer(reader), port).then((bound) => {
  console.log(`search listening on ${bound}`);
});
