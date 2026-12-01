import type { QueryResult, QueryResultRow } from "pg";

export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(queryText: string, values?: unknown[]): Promise<QueryResult<T>>;
}
