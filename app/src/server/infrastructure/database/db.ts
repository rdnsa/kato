/** D1 persistence, one repository per aggregate over a shared connection. */
import { JobQueue } from "./jobs";
import { People } from "./people";
import { Places } from "./places";
import { Prompts } from "./prompts";
import { ReadModels } from "./read-models";
import { Sessions } from "./sessions";
import { SettingsRevisions } from "./settings";
import { Sql } from "./sql";
import { Tickets } from "./tickets";

export class Db {
  private readonly sql: Sql;
  readonly tickets: Tickets;
  readonly places: Places;
  readonly people: People;
  readonly sessions: Sessions;
  readonly settings: SettingsRevisions;
  readonly prompts: Prompts;
  readonly jobs: JobQueue;
  readonly readModels: ReadModels;

  constructor(d1: D1Database) {
    this.sql = new Sql(d1);
    this.tickets = new Tickets(this.sql);
    this.places = new Places(this.sql);
    this.people = new People(this.sql);
    this.sessions = new Sessions(this.sql);
    this.settings = new SettingsRevisions(this.sql);
    this.prompts = new Prompts(this.sql);
    this.jobs = new JobQueue(this.sql);
    this.readModels = new ReadModels(this.sql);
  }

  ping() {
    return this.sql.first("SELECT 1 AS ok");
  }
}
