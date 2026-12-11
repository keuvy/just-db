import type { Connection, Defaults, DumpFile, EngineInfo, ExportContent, ExportOptions, Health, Profile, ProfileSummary, Table, TableContent } from "../api";
import type { Client } from "./client";

export type View = "workspace" | "dumps" | "settings";
export type Notice = { text: string; kind: "info" | "success" | "error" | "warning" };
export type Resource<T> = { data: T; loading: boolean; error: string };
export type Parts = { schema: boolean; data: boolean };
export type Session = {
  database: string;
  format: string;
  databases: Resource<string[]>;
  testing: boolean;
  test?: Notice;
  schema: boolean;
  data: boolean;
  tableMode: "all" | "selected";
  tables: Resource<Table[]>;
  // Database the table list was loaded for; the list is stale when it differs.
  tablesFor: string;
  tablesRequest: number;
  // Structure and rows chosen for each listed table. Views have no rows.
  tableParts: Map<string, Parts>;
  tableFilter: string;
};

function newSession(profile: Profile): Session {
  return { database: profile.connection.database, format: profile.engine === "mysql" ? "sql" : "custom", databases: { data: [], loading: false, error: "" }, testing: false, schema: true, data: true, tableMode: "all", tables: { data: [], loading: false, error: "" }, tablesFor: "", tablesRequest: 0, tableParts: new Map(), tableFilter: "" };
}

export function chosenTables(session: Session): TableContent[] {
  return session.tables.data.flatMap(table => {
    const parts = session.tableParts.get(table.name);
    return parts && (parts.schema || parts.data) ? [{ name: table.name, schema: parts.schema, data: parts.data && !table.view }] : [];
  });
}

export function exportProblem(session: Session): string {
  if (!session.database.trim()) return "Choose a database above to continue.";
  if (session.tableMode === "all") return session.schema || session.data ? "" : "Choose table structure, table data, or both.";
  if (session.tables.loading) return "Loading tables...";
  if (session.tablesFor !== session.database.trim()) return "Load the table list, or export all tables.";
  const chosen = chosenTables(session);
  if (!chosen.length) return "Choose structure or data for at least one table.";
  if (session.format === "custom" && chosen.some(table => table.data && !table.schema) && chosen.some(table => table.schema)) return "A custom archive cannot mix data-only tables with tables that include structure. Choose SQL format, or add structure to those tables.";
  return "";
}

function content(schema: boolean, data: boolean): ExportContent {
  return schema && data ? "all" : schema ? "schema" : "data";
}

export function exportOptions(session: Session): ExportOptions {
  const problem = exportProblem(session);
  if (problem) throw new Error(problem);
  if (session.tableMode === "all") return { format: session.format, content: content(session.schema, session.data), tables: [] };
  // The same choice on every table is a whole-database export, which also keeps objects created after listing.
  const first = session.tables.data.find(table => !table.view);
  const parts = (name: string) => session.tableParts.get(name)!;
  const uniform = first && session.tables.data.every(table => parts(table.name).schema === parts(first.name).schema && (table.view || parts(table.name).data === parts(first.name).data));
  if (uniform) return { format: session.format, content: content(parts(first.name).schema, parts(first.name).data), tables: [] };
  return { format: session.format, content: "all", tables: [], perTable: chosenTables(session) };
}

export function filteredTables(session: Session): Table[] {
  const term = session.tableFilter.trim().toLocaleLowerCase();
  return term ? session.tables.data.filter(table => table.name.toLocaleLowerCase().includes(term)) : session.tables.data;
}
export type Source = { name: string; value: string | File; library: boolean; size?: number };
export type RestoreReview = Readonly<{
  profileName: string;
  engine: string;
  connection: Readonly<Connection>;
  format: string;
  source: Source;
  createDatabase: boolean;
  dropExisting: boolean;
  disableForeignKeys: boolean;
}>;

export function message(error: unknown, password = ""): string {
  let text = error instanceof Error ? error.message : String(error);
  if (password) text = text.replaceAll(password, "[redacted]");
  return text.replace(/((?:password|PGPASSWORD|MYSQL_PWD)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]");
}

export const dumpFileError = "Choose a .sql, .dump, .backup, .pgdump, .gz, or .zip file.";

export function fileFormat(name: string): string {
  if (/\.(gz|zip)$/i.test(name)) return "auto";
  if (/\.sql$/i.test(name)) return "sql";
  return /\.(dump|backup|pgdump)$/i.test(name) ? "custom" : "";
}

export function requiredTool(engines: EngineInfo[], engine: string, operation: "export" | "restore" | "client", format = ""): string {
  const info = engines.find(item => item.name === engine);
  if (!info) return "Tool availability has not loaded. Refresh tools in settings.";
  // The backend selects the executable after inspecting compressed contents.
  if (operation === "restore" && format === "auto" && engine !== "mysql" && (info.tools.client.found || info.tools.restore.found)) return "";
  const kind = operation === "export" ? "dump" : operation === "client" || engine === "mysql" || format === "sql" ? "client" : "restore";
  const tool = info.tools[kind];
  return tool.found ? "" : `${tool.name} is missing on the app host. Open Tools & settings for details.`;
}

export function dropExplanation(engine: string, format: string): string {
  if (engine === "mysql") return "Drops all base tables in the target database before running the SQL file.";
  if (format === "auto") return "After decompression, SQL dumps drop the public schema with CASCADE, recreate it, and reapply grants. PostgreSQL custom dumps drop the objects restored from the archive. Objects depending on the public schema can also be removed.";
  if (format === "sql") return "Drops the public schema with CASCADE, recreates it, and reapplies grants before running the SQL file. Objects depending on this schema can also be removed.";
  return "Drops existing objects restored from this archive using pg_restore --clean --if-exists.";
}

export function foreignKeyExplanation(engine: string): string {
  if (engine === "mysql") return "Runs the restore session with FOREIGN_KEY_CHECKS=0, so rows can load in any order or reference missing parents. Existing data is not rechecked afterwards.";
  return "Runs the restore session with session_replication_role=replica, which skips foreign key and trigger enforcement for loaded rows. Requires a superuser. Constraints created by the dump still validate existing rows.";
}

export class Workspace {
  onChange: () => void = () => {};
  view: View = "workspace";
  mode: "export" | "restore" = "export";
  health: Resource<Health | null> = { data: null, loading: true, error: "" };
  engines: Resource<EngineInfo[]> = { data: [], loading: true, error: "" };
  profiles: Resource<ProfileSummary[]> = { data: [], loading: true, error: "" };
  dumps: Resource<DumpFile[]> = { data: [], loading: false, error: "" };
  defaults: Defaults | null = null;
  defaultsError = "";
  selectedName = "";
  profile: Profile | null = null;
  profileLoading = false;
  profileError = "";
  sessions = new Map<string, Session>();
  source: Source | null = null;
  sourceMode: "file" | "library" = "file";
  restoreStep = 1;
  createDatabase = false;
  newDatabase = "";
  dropExisting = false;
  disableForeignKeys = false;
  review: RestoreReview | null = null;
  acknowledged = false;
  confirmation = "";
  restoreNotice?: Notice;
  private selectionGeneration = 0;
  private databaseGeneration = 0;
  private profileListGeneration = 0;
  private dumpGeneration = 0;
  private enginesGeneration = 0;

  constructor(readonly api: Client) {}

  async start(): Promise<void> {
    await Promise.allSettled([this.loadHealth(), this.loadEngines(), this.loadProfiles(), this.loadDefaults()]);
  }

  async loadHealth(): Promise<void> {
    this.health.loading = true;
    this.onChange();
    try { this.health.data = await this.api.getHealth(); this.health.error = ""; }
    catch (error) { this.health.error = message(error); }
    finally { this.health.loading = false; this.onChange(); }
  }

  async loadDefaults(): Promise<void> {
    try { this.defaults = await this.api.getDefaults(); this.defaultsError = ""; }
    catch (error) { this.defaultsError = message(error); }
    this.onChange();
  }

  async loadEngines(): Promise<void> {
    const generation = ++this.enginesGeneration;
    this.engines.loading = true;
    this.onChange();
    try {
      const data = await this.api.getEngines();
      if (generation === this.enginesGeneration) { this.engines.data = data; this.engines.error = ""; }
    } catch (error) { if (generation === this.enginesGeneration) this.engines.error = message(error); }
    finally { if (generation === this.enginesGeneration) { this.engines.loading = false; this.onChange(); } }
  }

  async loadProfiles(): Promise<void> {
    const generation = ++this.profileListGeneration;
    this.profiles.loading = true;
    this.onChange();
    try {
      const data = await this.api.listProfiles();
      if (generation !== this.profileListGeneration) return;
      this.profiles.data = data;
      this.profiles.error = "";
      if (this.selectedName && !data.some(item => item.name === this.selectedName)) this.clearProfile();
    } catch (error) { if (generation === this.profileListGeneration) this.profiles.error = message(error); }
    finally { if (generation === this.profileListGeneration) { this.profiles.loading = false; this.onChange(); } }
  }

  async loadDumps(): Promise<void> {
    const generation = ++this.dumpGeneration;
    this.dumps.loading = true;
    this.onChange();
    try {
      const data = await this.api.listDumps();
      if (generation === this.dumpGeneration) { this.dumps.data = data; this.dumps.error = ""; }
    } catch (error) { if (generation === this.dumpGeneration) this.dumps.error = message(error); }
    finally { if (generation === this.dumpGeneration) { this.dumps.loading = false; this.onChange(); } }
  }

  get session(): Session | undefined { return this.profile ? this.sessions.get(this.profile.name) : undefined; }

  clearProfile(): void {
    ++this.selectionGeneration;
    ++this.databaseGeneration;
    this.selectedName = "";
    this.profile = null;
    this.profileLoading = false;
    this.invalidateReview();
  }

  async selectProfile(name: string): Promise<void> {
    const generation = ++this.selectionGeneration;
    ++this.databaseGeneration;
    this.selectedName = name;
    this.profile = null;
    this.profileLoading = true;
    this.profileError = "";
    this.invalidateReview();
    this.onChange();
    try {
      const profile = await this.api.getProfile(name);
      if (generation !== this.selectionGeneration) return;
      this.profile = { ...profile, connection: { ...profile.connection } };
      if (!this.sessions.has(name)) this.sessions.set(name, newSession(profile));
      const session = this.sessions.get(name)!;
      if (profile.engine === "mysql") session.format = "sql";
      session.test = undefined;
      session.testing = false;
      this.profileLoading = false;
      this.onChange();
      await this.loadDatabases();
    } catch (error) {
      if (generation === this.selectionGeneration) {
        this.profileError = message(error);
        this.profile = null;
      }
    } finally {
      if (generation === this.selectionGeneration) { this.profileLoading = false; this.onChange(); }
    }
  }

  async loadDatabases(): Promise<void> {
    const profile = this.profile;
    const session = this.session;
    if (!profile || !session) return;
    const generation = ++this.databaseGeneration;
    const selected = this.selectionGeneration;
    session.databases = { data: [], loading: true, error: "" };
    this.onChange();
    try {
      const data = await this.api.listDatabases(profile.engine, { ...profile.connection, database: "" });
      if (generation === this.databaseGeneration && selected === this.selectionGeneration) session.databases = { data, loading: false, error: "" };
    } catch (error) {
      if (generation === this.databaseGeneration && selected === this.selectionGeneration) session.databases = { data: [], loading: false, error: message(error, profile.connection.password) };
    } finally { if (generation === this.databaseGeneration && selected === this.selectionGeneration) this.onChange(); }
  }

  async testProfile(): Promise<void> {
    const profile = this.profile;
    const session = this.session;
    if (!profile || !session || session.testing) return;
    const generation = this.selectionGeneration;
    session.testing = true;
    session.test = { text: "Testing connection...", kind: "info" };
    this.onChange();
    try {
      await this.api.testConnection(profile.engine, { ...profile.connection });
      if (generation !== this.selectionGeneration) return;
      session.test = { text: `Last tested successfully at ${new Date().toLocaleTimeString()}.`, kind: "success" };
      if (this.profile === profile) void this.loadDatabases();
    } catch (error) { if (generation === this.selectionGeneration) session.test = { text: message(error, profile.connection.password), kind: "error" }; }
    finally { if (generation === this.selectionGeneration) { session.testing = false; this.onChange(); } }
  }

  setDatabase(database: string): void {
    const session = this.session;
    if (session && session.database !== database) {
      session.database = database;
      ++session.tablesRequest;
      session.tables = { data: [], loading: false, error: "" };
      session.tablesFor = "";
      session.tableParts = new Map();
      session.tableFilter = "";
    }
    this.invalidateReview();
  }

  async loadTables(): Promise<void> {
    const profile = this.profile;
    const session = this.session;
    const database = session?.database.trim();
    if (!profile || !session || !database) return;
    const request = ++session.tablesRequest;
    const refresh = session.tablesFor === database;
    session.tables = { data: refresh ? session.tables.data : [], loading: true, error: "" };
    this.onChange();
    try {
      const data = await this.api.listTables(profile.engine, { ...profile.connection, database });
      if (request !== session.tablesRequest) return;
      // A first load applies the Include choice to every table. A refresh keeps
      // earlier choices and leaves new tables out.
      const parts = new Map<string, Parts>();
      for (const table of data) parts.set(table.name, refresh ? session.tableParts.get(table.name) ?? { schema: false, data: false } : { schema: session.schema, data: session.data && !table.view });
      session.tableParts = parts;
      session.tables = { data, loading: false, error: "" };
      session.tablesFor = database;
    } catch (error) {
      if (request === session.tablesRequest) session.tables = { data: refresh ? session.tables.data : [], loading: false, error: message(error, profile.connection.password) };
    } finally { if (request === session.tablesRequest) this.onChange(); }
  }

  setTableMode(mode: Session["tableMode"]): void {
    const session = this.session;
    if (!session) return;
    session.tableMode = mode;
    if (mode === "selected" && !session.tables.loading && session.tablesFor !== session.database.trim()) void this.loadTables();
  }

  setTablePart(names: string[], part: keyof Parts, value: boolean): void {
    const session = this.session;
    if (!session) return;
    const views = new Set(session.tables.data.filter(table => table.view).map(table => table.name));
    for (const name of names) {
      const parts = session.tableParts.get(name);
      if (parts && !(part === "data" && views.has(name))) parts[part] = value;
    }
  }

  get restoreDatabase(): string {
    return (this.createDatabase ? this.newDatabase : this.session?.database || "").trim();
  }

  setCreateDatabase(create: boolean): void {
    this.createDatabase = create;
    this.invalidateReview();
  }

  setNewDatabase(database: string): void {
    this.newDatabase = database;
    this.invalidateReview();
  }

  setSource(source: Source | null): void {
    this.source = source;
    this.invalidateReview();
    this.restoreStep = 1;
  }

  resetRestore(): void {
    this.source = null;
    this.sourceMode = "file";
    this.createDatabase = false;
    this.newDatabase = "";
    this.dropExisting = false;
    this.disableForeignKeys = false;
    this.invalidateReview();
    this.restoreStep = 1;
  }

  invalidateReview(): void {
    this.review = null;
    this.acknowledged = false;
    this.confirmation = "";
    this.restoreNotice = undefined;
    if (this.restoreStep === 3) this.restoreStep = 2;
  }

  prepareReview(): RestoreReview {
    const profile = this.profile;
    const database = this.restoreDatabase;
    if (!profile || this.profileLoading || !database) throw new Error("Choose a target profile and database.");
    if (!this.source) throw new Error("Choose a source file.");
    const format = fileFormat(this.source.name);
    if (!format) throw new Error(dumpFileError);
    if (profile.engine === "mysql" && format === "custom") throw new Error("MySQL / MariaDB requires a SQL dump. Custom archives are for PostgreSQL.");
    const toolError = requiredTool(this.engines.data, profile.engine, "restore", format);
    if (toolError) throw new Error(toolError);
    if (this.createDatabase) {
      if (this.session?.databases.data.includes(database)) throw new Error("A database with this name already exists. Choose another name or use an existing database.");
      if (database.includes("\0")) throw new Error("Database names cannot contain null characters.");
      if (profile.engine === "postgres" && new TextEncoder().encode(database).length > 63) throw new Error("PostgreSQL database names must be at most 63 bytes.");
      const clientError = requiredTool(this.engines.data, profile.engine, "client");
      if (clientError) throw new Error(clientError);
    }
    this.restoreNotice = undefined;
    this.review = Object.freeze({ profileName: profile.name, engine: profile.engine, connection: Object.freeze({ ...profile.connection, database }), format, source: Object.freeze({ ...this.source }), createDatabase: this.createDatabase, dropExisting: !this.createDatabase && this.dropExisting, disableForeignKeys: this.disableForeignKeys });
    this.restoreStep = 3;
    this.acknowledged = false;
    this.confirmation = "";
    return this.review;
  }

  canRestore(): boolean {
    return Boolean(this.review && (this.review.format === "custom" || this.acknowledged) && (!this.review.dropExisting || this.confirmation === this.review.connection.database));
  }
}
