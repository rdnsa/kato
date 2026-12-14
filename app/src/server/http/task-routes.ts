/** The staff task link; the token in the path is the only credential (BR-07). */
import { readUpload } from "./request";
import { jpeg, json } from "./respond";
import type { Route } from "./router";

export const taskRoutes: Route[] = [
  ["GET", /^\/api\/v1\/tasks\/([^/]+)$/, async ({ app, params }) => json(await app.tasks.task(params[0]!))],
  ["POST", /^\/api\/v1\/tasks\/([^/]+)\/accept$/, async ({ app, params }) => json(await app.tasks.acceptTask(params[0]!))],
  [
    "POST",
    /^\/api\/v1\/tasks\/([^/]+)\/proof$/,
    async ({ app, params, request }) => json(await app.tasks.completeTask(params[0]!, await (await readUpload(request)).requirePhoto())),
  ],
  ["GET", /^\/api\/v1\/tasks\/([^/]+)\/photo$/, async ({ app, params }) => jpeg(await app.tasks.taskReportPhoto(params[0]!))],
];
