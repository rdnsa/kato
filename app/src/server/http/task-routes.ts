/** The staff task link; the token in the path is the only credential (BR-07). */
import { Router } from "express";
import { readUpload } from "./request";
import { sendJpeg } from "./respond";

export const taskRoutes = Router()
  .get("/api/v1/tasks/:token", async (req, res) => {
    res.json(await res.locals.app.tasks.task(req.params.token));
  })
  .post("/api/v1/tasks/:token/accept", async (req, res) => {
    res.json(await res.locals.app.tasks.acceptTask(req.params.token));
  })
  .post("/api/v1/tasks/:token/proof", async (req, res) => {
    const photo = await (await readUpload(req)).requirePhoto();
    res.json(await res.locals.app.tasks.completeTask(req.params.token, photo));
  })
  .get("/api/v1/tasks/:token/photo", async (req, res) => {
    sendJpeg(res, await res.locals.app.tasks.taskReportPhoto(req.params.token));
  });
