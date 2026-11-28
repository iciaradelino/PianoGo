/**
 * Runs against a real SQL Server. TEST_DATABASE_URL is a connection string for
 * a login that may create databases (sa in the local or CI container); each
 * run creates its own throwaway database and drops it afterwards. Without
 * TEST_DATABASE_URL these tests are skipped, so CI must always set it.
 */
import path from "node:path";
import { randomBytes } from "node:crypto";
import sql from "mssql";
import { checkDatabase, connectDatabase } from "../src/db";
import { checksumOf, migrate, readMigrations, type Migration } from "../src/migrate";

const serverUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = serverUrl ? describe : describe.skip;

describeWithDatabase("with SQL Server", () => {
  const databaseName = `pianogo_test_processing_${randomBytes(4).toString("hex")}`;
  let admin: sql.ConnectionPool;
  let pool: sql.ConnectionPool;
  const silent = () => {};

  beforeAll(async () => {
    admin = await connectDatabase(serverUrl!, { attempts: 3, log: silent });
    await admin.request().batch(`CREATE DATABASE [${databaseName}]`);
    const config = sql.ConnectionPool.parseConnectionString(serverUrl!);
    pool = await new sql.ConnectionPool({ ...config, database: databaseName }).connect();
  }, 60000);

  afterAll(async () => {
    await pool?.close();
    await admin
      ?.request()
      .batch(
        `ALTER DATABASE [${databaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
         DROP DATABASE [${databaseName}];`,
      );
    await admin?.close();
  });

  const migrations = readMigrations(path.join(__dirname, "..", "migrations"));

  it("applies every migration on an empty database, then nothing", async () => {
    const lines: string[] = [];
    expect(await migrate(pool, migrations, (line) => lines.push(line))).toEqual(
      migrations.map((m) => m.name),
    );
    expect(lines[0]).toBe("migration applied: 001_init.sql");

    expect(await migrate(pool, migrations, silent)).toEqual([]);
    const rows = await pool.request().query(`SELECT version FROM schema_migrations`);
    expect(rows.recordset).toHaveLength(migrations.length);
  });

  it("002 keeps the annotations that 001's tables already hold", async () => {
    // A database of its own, migrated only to 001 and filled, as the deployed
    // database was before 002 shipped.
    const name = `${databaseName}_002`;
    await admin.request().batch(`CREATE DATABASE [${name}]`);
    const config = sql.ConnectionPool.parseConnectionString(serverUrl!);
    const old = await new sql.ConnectionPool({ ...config, database: name }).connect();
    try {
      await migrate(old, migrations.slice(0, 1), silent);
      await old.request().batch(
        `INSERT INTO annotations (sheet_id, status, style, created_at)
         VALUES (1, N'ready', N'{"naming":"letters"}', '2026-10-01T09:30:00'),
                (2, N'processing', N'{}', '2026-10-02T18:00:00'),
                (3, N'failed', N'{}', '2026-10-03T08:15:00');
         INSERT INTO pdf_notes (annotation_id, page, x, y, width, height, staff_space,
                                staff_bottom, step, alteration, octave, measure, piano_key_index)
         SELECT id, 1, 60.25, 100.125, 8, 6, 6, 124, N'C', 0, 4, 1, 39
         FROM annotations WHERE sheet_id = 1;`,
      );
      const columns = `id, sheet_id, status, style, created_at`;
      const before = (await old.request().query(`SELECT ${columns} FROM annotations ORDER BY id`))
        .recordset;
      const notesBefore = (await old.request().query(`SELECT * FROM pdf_notes ORDER BY id`))
        .recordset;

      const lines: string[] = [];
      await migrate(old, migrations.slice(0, 2), (line) => lines.push(line));
      expect(lines).toEqual(["migration applied: 002_add_scan_attempts.sql"]);

      const after = await old
        .request()
        .query(`SELECT ${columns}, scan_attempts FROM annotations ORDER BY id`);
      // Every column 001 made is unchanged, and no row has been scanned yet.
      for (const [i, row] of after.recordset.entries()) {
        const { scan_attempts: attempts, ...rest } = row;
        expect(rest).toEqual(before[i]);
        expect(attempts).toBe(0);
      }
      expect(after.recordset).toHaveLength(before.length);
      expect((await old.request().query(`SELECT * FROM pdf_notes ORDER BY id`)).recordset).toEqual(
        notesBefore,
      );

      // A new row gets the default, and a negative count is refused.
      await old.request().query(`INSERT INTO annotations (sheet_id, status) VALUES (4, N'ready')`);
      const added = await old
        .request()
        .query(`SELECT scan_attempts AS n FROM annotations WHERE sheet_id = 4`);
      expect(added.recordset[0].n).toBe(0);
      await expect(
        old.request().query(`UPDATE annotations SET scan_attempts = -1 WHERE sheet_id = 4`),
      ).rejects.toThrow();
    } finally {
      await old.close();
      await admin
        .request()
        .batch(
          `ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
           DROP DATABASE [${name}];`,
        );
    }
  }, 60000);

  it("reports a healthy database once migrated", async () => {
    await expect(checkDatabase(pool)).resolves.toBe(true);
  });

  it("rolls back a failing migration completely", async () => {
    const broken: Migration = {
      version: "999",
      name: "999_broken.sql",
      sql: "CREATE TABLE half_done (id INT);\nGO\nSELECT * FROM no_such_table;",
      checksum: checksumOf("broken"),
    };
    await expect(migrate(pool, [...migrations, broken], silent)).rejects.toThrow();

    const table = await pool.request().query(`SELECT OBJECT_ID(N'half_done') AS id`);
    expect(table.recordset[0].id).toBeNull();
    const row = await pool
      .request()
      .query(`SELECT COUNT(*) AS n FROM schema_migrations WHERE version = '999'`);
    expect(row.recordset[0].n).toBe(0);
  });
});
