import { prepareDatabase, StaffDirectory } from "@lumen/db";
import { listen } from "@lumen/http";
import { createAuthServer } from "./server.js";

const urls = await prepareDatabase();
const directory = new StaffDirectory(urls.auth);
const port = Number(process.env.PORT ?? 4004);

listen(createAuthServer(directory), port).then((bound) => {
  console.log(`auth listening on ${bound}`);
});
