import { createServer } from "./server.js";

const port = Number(process.env.API_PORT ?? 4000);

createServer()
  .then((app) => app.listen({ port, host: "0.0.0.0" }))
  .then((addr) => console.log(`wayfare api listening on ${addr}`))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
