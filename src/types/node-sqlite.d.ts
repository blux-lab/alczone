declare module 'node:sqlite' {
  export interface StatementResult {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  }

  export class StatementSync {
    run(...params: Array<string | number | bigint | Uint8Array | null>): StatementResult;
    get(...params: Array<string | number | bigint | Uint8Array | null>): Record<string, unknown> | undefined;
    all(...params: Array<string | number | bigint | Uint8Array | null>): Array<Record<string, unknown>>;
  }

  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
